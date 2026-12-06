//! Lightweight GPU Telemetry:
//! - NVIDIA: NVML via dynamic `nvml.dll` (Usage %, Temp °C, VRAM Used/Total GB).
//! - AMD Radeon / Intel Arc / Generic WDDM: Windows PDH Performance Counters via
//!   dynamic `pdh.dll` (`\GPU Engine(*engtype_3D)\Utilization Percentage` &
//!   `\GPU Adapter Memory(*)\Dedicated Usage`) + Registry GPU name/VRAM total.
//! Only sampled while ZeroNoise window or Mini Overlay is visible (~0% CPU in Tray).

use serde::Serialize;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GpuSnapshot {
    pub name: String,
    pub usage_percent: Option<u32>,
    pub temp_celsius: Option<u32>,
    pub vram_used_gb: Option<f64>,
    pub vram_total_gb: Option<f64>,
}

#[cfg(windows)]
mod win_gpu {
    use super::GpuSnapshot;
    use std::ffi::{c_char, c_void, CStr, OsStr};
    use std::os::windows::ffi::OsStrExt;
    use std::sync::{Mutex, OnceLock};
    use winreg::enums::HKEY_LOCAL_MACHINE;
    use winreg::RegKey;

    const NVML_TEMPERATURE_GPU: u32 = 0;

    #[repr(C)]
    struct NvmlUtilization {
        gpu: u32,
        memory: u32,
    }

    #[repr(C)]
    struct NvmlMemory {
        total: u64,
        free: u64,
        used: u64,
    }

    type NvmlInitFn = unsafe extern "C" fn() -> i32;
    type NvmlGetHandleFn = unsafe extern "C" fn(u32, *mut *mut c_void) -> i32;
    type NvmlGetNameFn = unsafe extern "C" fn(*mut c_void, *mut c_char, u32) -> i32;
    type NvmlGetUtilFn = unsafe extern "C" fn(*mut c_void, *mut NvmlUtilization) -> i32;
    type NvmlGetTempFn = unsafe extern "C" fn(*mut c_void, u32, *mut u32) -> i32;
    type NvmlGetMemFn = unsafe extern "C" fn(*mut c_void, *mut NvmlMemory) -> i32;

    struct NvmlRuntime {
        _lib: libloading::Library,
        device: *mut c_void,
        name: String,
        get_util: NvmlGetUtilFn,
        get_temp: NvmlGetTempFn,
        get_mem: NvmlGetMemFn,
    }

    unsafe impl Send for NvmlRuntime {}
    unsafe impl Sync for NvmlRuntime {}

    // -----------------------------------------------------------------------
    // Windows PDH (Performance Data Helper) for AMD Radeon / Intel Arc GPUs
    // -----------------------------------------------------------------------

    const PDH_FMT_DOUBLE: u32 = 0x0000_0200;
    const PDH_MORE_DATA: u32 = 0x8000_07D2;

    #[repr(C)]
    struct PdhFmtCounterValue {
        c_status: u32,
        _pad: u32,
        double_value: f64,
    }

    #[repr(C)]
    struct PdhFmtCounterValueItemW {
        sz_name: *mut u16,
        fmt_value: PdhFmtCounterValue,
    }

    type PdhOpenQueryWFn =
        unsafe extern "system" fn(*const u16, usize, *mut *mut c_void) -> u32;
    type PdhAddEnglishCounterWFn =
        unsafe extern "system" fn(*mut c_void, *const u16, usize, *mut *mut c_void) -> u32;
    type PdhCollectQueryDataFn = unsafe extern "system" fn(*mut c_void) -> u32;
    type PdhGetFormattedCounterArrayWFn = unsafe extern "system" fn(
        *mut c_void,
        u32,
        *mut u32,
        *mut u32,
        *mut PdhFmtCounterValueItemW,
    ) -> u32;

    struct PdhGpuRuntime {
        _lib: libloading::Library,
        query: *mut c_void,
        util_counter: *mut c_void,
        vram_counter: *mut c_void,
        collect: PdhCollectQueryDataFn,
        get_array: PdhGetFormattedCounterArrayWFn,
        primed: bool,
    }

    unsafe impl Send for PdhGpuRuntime {}

    fn to_wide(s: &str) -> Vec<u16> {
        OsStr::new(s).encode_wide().chain(Some(0)).collect()
    }

    fn init_pdh_gpu() -> Option<PdhGpuRuntime> {
        unsafe {
            let lib = libloading::Library::new("pdh.dll").ok()?;
            let open_query = *lib.get::<PdhOpenQueryWFn>(b"PdhOpenQueryW\0").ok()?;
            let add_counter = *lib
                .get::<PdhAddEnglishCounterWFn>(b"PdhAddEnglishCounterW\0")
                .ok()?;
            let collect = *lib
                .get::<PdhCollectQueryDataFn>(b"PdhCollectQueryData\0")
                .ok()?;
            let get_array = *lib
                .get::<PdhGetFormattedCounterArrayWFn>(b"PdhGetFormattedCounterArrayW\0")
                .ok()?;

            let mut query: *mut c_void = std::ptr::null_mut();
            if open_query(std::ptr::null(), 0, &mut query) != 0 || query.is_null() {
                return None;
            }

            let util_path = to_wide(r"\GPU Engine(*engtype_3D)\Utilization Percentage");
            let mut util_counter: *mut c_void = std::ptr::null_mut();
            let _ = add_counter(query, util_path.as_ptr(), 0, &mut util_counter);

            let vram_path = to_wide(r"\GPU Adapter Memory(*)\Dedicated Usage");
            let mut vram_counter: *mut c_void = std::ptr::null_mut();
            let _ = add_counter(query, vram_path.as_ptr(), 0, &mut vram_counter);

            if util_counter.is_null() && vram_counter.is_null() {
                return None;
            }

            let _ = collect(query);

            Some(PdhGpuRuntime {
                _lib: lib,
                query,
                util_counter,
                vram_counter,
                collect,
                get_array,
                primed: true,
            })
        }
    }

    fn sum_pdh_counter_array(
        get_array: PdhGetFormattedCounterArrayWFn,
        counter: *mut c_void,
    ) -> Option<f64> {
        if counter.is_null() {
            return None;
        }
        unsafe {
            let mut buf_size: u32 = 0;
            let mut item_count: u32 = 0;
            let status = get_array(
                counter,
                PDH_FMT_DOUBLE,
                &mut buf_size,
                &mut item_count,
                std::ptr::null_mut(),
            );
            if status != PDH_MORE_DATA || buf_size == 0 {
                return None;
            }

            let mut raw = vec![0u8; buf_size as usize];
            let status2 = get_array(
                counter,
                PDH_FMT_DOUBLE,
                &mut buf_size,
                &mut item_count,
                raw.as_mut_ptr() as *mut PdhFmtCounterValueItemW,
            );
            if status2 != 0 || item_count == 0 {
                return None;
            }

            let items = std::slice::from_raw_parts(
                raw.as_ptr() as *const PdhFmtCounterValueItemW,
                item_count as usize,
            );
            let mut total = 0.0_f64;
            let mut any_valid = false;
            for item in items {
                // PDH_CSTATUS_VALID_DATA (0) or PDH_CSTATUS_NEW_DATA (1)
                if item.fmt_value.c_status <= 1 && item.fmt_value.double_value.is_finite() {
                    total += item.fmt_value.double_value.max(0.0);
                    any_valid = true;
                }
            }
            any_valid.then_some(total)
        }
    }

    fn sample_pdh_gpu() -> (Option<u32>, Option<f64>) {
        let cell = PDH_GPU.get_or_init(|| Mutex::new(init_pdh_gpu()));
        let Ok(mut guard) = cell.lock() else {
            return (None, None);
        };
        let Some(rt) = guard.as_mut() else {
            return (None, None);
        };
        unsafe {
            if (rt.collect)(rt.query) != 0 {
                return (None, None);
            }
        }
        if !rt.primed {
            rt.primed = true;
            return (None, None);
        }

        let usage = sum_pdh_counter_array(rt.get_array, rt.util_counter)
            .map(|v| (v.round() as u32).min(100));
        let vram_used_gb = sum_pdh_counter_array(rt.get_array, rt.vram_counter)
            .filter(|&bytes| bytes > 0.0)
            .map(|bytes| ((bytes / (1024.0 * 1024.0 * 1024.0)) * 100.0).round() / 100.0);

        (usage, vram_used_gb)
    }

    static NVML: OnceLock<Option<NvmlRuntime>> = OnceLock::new();
    static PDH_GPU: OnceLock<Mutex<Option<PdhGpuRuntime>>> = OnceLock::new();
    static FALLBACK_GPU_INFO: OnceLock<Option<(String, Option<f64>)>> = OnceLock::new();

    fn init_nvml() -> Option<NvmlRuntime> {
        unsafe {
            let lib = libloading::Library::new("nvml.dll")
                .or_else(|_| {
                    libloading::Library::new(
                        r"C:\Program Files\NVIDIA Corporation\NVSMI\nvml.dll",
                    )
                })
                .ok()?;

            let init_fn = *lib
                .get::<NvmlInitFn>(b"nvmlInit_v2\0")
                .or_else(|_| lib.get::<NvmlInitFn>(b"nvmlInit\0"))
                .ok()?;
            if init_fn() != 0 {
                return None;
            }

            let get_handle = *lib
                .get::<NvmlGetHandleFn>(b"nvmlDeviceGetHandleByIndex_v2\0")
                .or_else(|_| lib.get::<NvmlGetHandleFn>(b"nvmlDeviceGetHandleByIndex\0"))
                .ok()?;

            let mut device: *mut c_void = std::ptr::null_mut();
            if get_handle(0, &mut device) != 0 || device.is_null() {
                return None;
            }

            let get_name = *lib.get::<NvmlGetNameFn>(b"nvmlDeviceGetName\0").ok()?;
            let get_util = *lib
                .get::<NvmlGetUtilFn>(b"nvmlDeviceGetUtilizationRates\0")
                .ok()?;
            let get_temp = *lib
                .get::<NvmlGetTempFn>(b"nvmlDeviceGetTemperature\0")
                .ok()?;
            let get_mem = *lib
                .get::<NvmlGetMemFn>(b"nvmlDeviceGetMemoryInfo\0")
                .ok()?;

            let mut buf = [0i8; 96];
            let name = if get_name(device, buf.as_mut_ptr(), buf.len() as u32) == 0 {
                CStr::from_ptr(buf.as_ptr())
                    .to_string_lossy()
                    .trim()
                    .to_string()
            } else {
                "NVIDIA GPU".to_string()
            };

            Some(NvmlRuntime {
                _lib: lib,
                device,
                name,
                get_util,
                get_temp,
                get_mem,
            })
        }
    }

    fn read_registry_gpu_info() -> Option<(String, Option<f64>)> {
        let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
        let base = r"SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}";
        let class_key = hklm.open_subkey(base).ok()?;

        let mut best: Option<(String, Option<f64>)> = None;

        for sub_name in class_key.enum_keys().flatten() {
            if sub_name.len() != 4 || !sub_name.chars().all(|c| c.is_ascii_digit()) {
                continue;
            }
            let Ok(sub) = class_key.open_subkey(&sub_name) else {
                continue;
            };
            let Ok(desc) = sub.get_value::<String, _>("DriverDesc") else {
                continue;
            };
            if desc.trim().is_empty() || desc.to_ascii_lowercase().contains("basic display") {
                continue;
            }

            let vram_bytes = sub
                .get_value::<u64, _>("HardwareInformation.qwMemorySize")
                .ok()
                .or_else(|| {
                    sub.get_value::<u32, _>("HardwareInformation.MemorySize")
                        .ok()
                        .map(|v| v as u64)
                });
            let vram_gb = vram_bytes
                .map(|b| ((b as f64 / (1024.0 * 1024.0 * 1024.0)) * 10.0).round() / 10.0);

            // Prefer discrete NVIDIA/AMD/Arc GPUs over integrated graphics
            let lower = desc.to_ascii_lowercase();
            let is_discrete =
                lower.contains("nvidia") || lower.contains("radeon rx") || lower.contains("arc");
            if is_discrete {
                return Some((desc, vram_gb));
            }
            if best.is_none() {
                best = Some((desc, vram_gb));
            }
        }

        best
    }

    pub fn sample_gpu() -> Option<GpuSnapshot> {
        if let Some(nvml) = NVML.get_or_init(init_nvml) {
            let mut util = NvmlUtilization { gpu: 0, memory: 0 };
            let mut temp: u32 = 0;
            let mut mem = NvmlMemory {
                total: 0,
                free: 0,
                used: 0,
            };

            let usage_percent = unsafe {
                if (nvml.get_util)(nvml.device, &mut util) == 0 {
                    Some(util.gpu.min(100))
                } else {
                    None
                }
            };

            let temp_celsius = unsafe {
                if (nvml.get_temp)(nvml.device, NVML_TEMPERATURE_GPU, &mut temp) == 0 {
                    Some(temp)
                } else {
                    None
                }
            };

            let (vram_used_gb, vram_total_gb) = unsafe {
                if (nvml.get_mem)(nvml.device, &mut mem) == 0 && mem.total > 0 {
                    let used =
                        ((mem.used as f64 / (1024.0 * 1024.0 * 1024.0)) * 100.0).round() / 100.0;
                    let total =
                        ((mem.total as f64 / (1024.0 * 1024.0 * 1024.0)) * 100.0).round() / 100.0;
                    (Some(used), Some(total))
                } else {
                    (None, None)
                }
            };

            return Some(GpuSnapshot {
                name: nvml.name.clone(),
                usage_percent,
                temp_celsius,
                vram_used_gb,
                vram_total_gb,
            });
        }

        // AMD Radeon / Intel Arc / Generic WDDM GPU fallback with live Windows PDH metrics
        FALLBACK_GPU_INFO
            .get_or_init(read_registry_gpu_info)
            .as_ref()
            .map(|(name, vram_total_gb)| {
                let (usage_percent, vram_used_gb) = sample_pdh_gpu();
                GpuSnapshot {
                    name: name.clone(),
                    usage_percent,
                    temp_celsius: None,
                    vram_used_gb,
                    vram_total_gb: *vram_total_gb,
                }
            })
    }
}

#[cfg(not(windows))]
mod win_gpu {
    use super::GpuSnapshot;
    pub fn sample_gpu() -> Option<GpuSnapshot> {
        None
    }
}

pub use win_gpu::sample_gpu;
