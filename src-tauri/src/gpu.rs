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
    pub hotspot_temp_celsius: Option<u32>,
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
    // NVIDIA NVAPI (official user-mode nvapi64.dll) for GPU Hotspot sensor
    // -----------------------------------------------------------------------

    const NVAPI_ID_INITIALIZE: u32 = 0x0150_E828;
    const NVAPI_ID_ENUM_PHYSICAL_GPUS: u32 = 0xE5AC_921F;
    const NVAPI_ID_THERMAL_GET_SENSORS: u32 = 0x65FE_3AAD;

    #[repr(C)]
    struct NvThermalSensorsV2 {
        version: u32,
        mask: u32,
        reserved: [u32; 8],
        temperatures: [i32; 32],
    }

    type NvApiQueryInterfaceFn = unsafe extern "C" fn(u32) -> *const c_void;
    type NvApiInitFn = unsafe extern "C" fn() -> i32;
    type NvApiEnumPhysicalGpusFn =
        unsafe extern "C" fn(*mut [*mut c_void; 64], *mut u32) -> i32;
    type NvApiThermalGetSensorsFn =
        unsafe extern "C" fn(*mut c_void, *mut NvThermalSensorsV2) -> i32;

    struct NvApiHotspotRuntime {
        _lib: libloading::Library,
        gpu_handle: *mut c_void,
        get_sensors: NvApiThermalGetSensorsFn,
        sensor_mask: u32,
    }

    unsafe impl Send for NvApiHotspotRuntime {}
    unsafe impl Sync for NvApiHotspotRuntime {}

    fn sanitize_temp_c(temp_c: i32) -> Option<u32> {
        // Filter out sentinel values (e.g. 0, negative, or RTX 50-series 255°C disabled sensor)
        if (10..=150).contains(&temp_c) {
            Some(temp_c as u32)
        } else {
            None
        }
    }

    const LOAD_LIBRARY_SEARCH_SYSTEM32: u32 = 0x0000_0800;

    unsafe fn load_system_dll(name: &str) -> Result<libloading::Library, libloading::Error> {
        libloading::os::windows::Library::load_with_flags(name, LOAD_LIBRARY_SEARCH_SYSTEM32)
            .map(Into::into)
    }

    fn init_nvapi_hotspot() -> Option<NvApiHotspotRuntime> {
        unsafe {
            let lib = load_system_dll("nvapi64.dll").ok()?;
            let query_iface = *lib
                .get::<NvApiQueryInterfaceFn>(b"nvapi_QueryInterface\0")
                .ok()?;

            let init_ptr = query_iface(NVAPI_ID_INITIALIZE);
            let enum_ptr = query_iface(NVAPI_ID_ENUM_PHYSICAL_GPUS);
            let therm_ptr = query_iface(NVAPI_ID_THERMAL_GET_SENSORS);
            if init_ptr.is_null() || enum_ptr.is_null() || therm_ptr.is_null() {
                return None;
            }

            let nv_init: NvApiInitFn = std::mem::transmute(init_ptr);
            let nv_enum: NvApiEnumPhysicalGpusFn = std::mem::transmute(enum_ptr);
            let get_sensors: NvApiThermalGetSensorsFn = std::mem::transmute(therm_ptr);

            if nv_init() != 0 {
                return None;
            }

            let mut handles: [*mut c_void; 64] = [std::ptr::null_mut(); 64];
            let mut count: u32 = 0;
            if nv_enum(&mut handles, &mut count) != 0 || count == 0 || handles[0].is_null() {
                return None;
            }
            let gpu_handle = handles[0];
            let version = (2u32 << 16) | (std::mem::size_of::<NvThermalSensorsV2>() as u32);

            // Probe bitmask to find the exact supported thermal sensor mask (LibreHardwareMonitor method)
            let mut valid_mask: u32 = 0;
            for bit in 0..32u32 {
                let mut s = NvThermalSensorsV2 {
                    version,
                    mask: 1u32 << bit,
                    reserved: [0u32; 8],
                    temperatures: [0i32; 32],
                };
                if get_sensors(gpu_handle, &mut s) == 0 {
                    valid_mask |= 1u32 << bit;
                }
            }
            if valid_mask == 0 {
                return None;
            }

            // Verify bit 1 (Hotspot) returns a realistic temperature
            let mut probe = NvThermalSensorsV2 {
                version,
                mask: valid_mask,
                reserved: [0u32; 8],
                temperatures: [0i32; 32],
            };
            if get_sensors(gpu_handle, &mut probe) != 0 {
                return None;
            }
            let hotspot_c = ((probe.temperatures[1] as f32) / 256.0).round() as i32;
            sanitize_temp_c(hotspot_c)?;

            Some(NvApiHotspotRuntime {
                _lib: lib,
                gpu_handle,
                get_sensors,
                sensor_mask: valid_mask,
            })
        }
    }

    fn sample_nvapi_hotspot() -> Option<u32> {
        let rt = NVAPI_HOTSPOT.get_or_init(init_nvapi_hotspot).as_ref()?;
        let version = (2u32 << 16) | (std::mem::size_of::<NvThermalSensorsV2>() as u32);
        let mut s = NvThermalSensorsV2 {
            version,
            mask: rt.sensor_mask,
            reserved: [0u32; 8],
            temperatures: [0i32; 32],
        };
        unsafe {
            if (rt.get_sensors)(rt.gpu_handle, &mut s) != 0 {
                return None;
            }
        }
        let hotspot_c = ((s.temperatures[1] as f32) / 256.0).round() as i32;
        sanitize_temp_c(hotspot_c)
    }

    // -----------------------------------------------------------------------
    // AMD ADL (official user-mode atiadlxx.dll) for Radeon Core & Hotspot
    // -----------------------------------------------------------------------

    const ADL_ODN_TEMPERATURE_EDGE: i32 = 1;
    const ADL_ODN_TEMPERATURE_HOTSPOT: i32 = 2;

    type AdlMainMallocCallback = unsafe extern "C" fn(i32) -> *mut c_void;
    type Adl2MainControlCreateFn =
        unsafe extern "C" fn(AdlMainMallocCallback, i32, *mut *mut c_void) -> i32;
    type Adl2MainControlDestroyFn = unsafe extern "C" fn(*mut c_void) -> i32;
    type Adl2AdapterCountFn = unsafe extern "C" fn(*mut c_void, *mut i32) -> i32;
    type Adl2OdnTempGetFn =
        unsafe extern "C" fn(*mut c_void, i32, i32, *mut i32) -> i32;

    unsafe extern "C" fn adl_malloc_cb(size: i32) -> *mut c_void {
        if size <= 0 {
            return std::ptr::null_mut();
        }
        let Ok(layout) = std::alloc::Layout::from_size_align(size as usize, 8) else {
            return std::ptr::null_mut();
        };
        std::alloc::alloc(layout) as *mut c_void
    }

    struct AdlTempRuntime {
        _lib: libloading::Library,
        context: *mut c_void,
        adapter_index: i32,
        get_odn_temp: Adl2OdnTempGetFn,
    }

    unsafe impl Send for AdlTempRuntime {}
    unsafe impl Sync for AdlTempRuntime {}

    fn init_adl_temp() -> Option<AdlTempRuntime> {
        unsafe {
            let lib = load_system_dll("atiadlxx.dll")
                .or_else(|_| load_system_dll("atiadlxy.dll"))
                .ok()?;

            let create = *lib
                .get::<Adl2MainControlCreateFn>(b"ADL2_Main_Control_Create\0")
                .ok()?;
            let destroy = lib
                .get::<Adl2MainControlDestroyFn>(b"ADL2_Main_Control_Destroy\0")
                .ok()
                .map(|s| *s);
            let get_count = *lib
                .get::<Adl2AdapterCountFn>(b"ADL2_Adapter_NumberOfAdapters_Get\0")
                .ok()?;
            let get_odn_temp = *lib
                .get::<Adl2OdnTempGetFn>(b"ADL2_OverdriveN_Temperature_Get\0")
                .ok()?;

            let mut context: *mut c_void = std::ptr::null_mut();
            if create(adl_malloc_cb, 1, &mut context) != 0 || context.is_null() {
                return None;
            }

            let mut count: i32 = 0;
            if get_count(context, &mut count) != 0 || count <= 0 {
                if let Some(destroy_fn) = destroy {
                    let _ = destroy_fn(context);
                }
                return None;
            }

            for idx in 0..count.min(32) {
                let mut raw: i32 = 0;
                if get_odn_temp(context, idx, ADL_ODN_TEMPERATURE_EDGE, &mut raw) == 0
                    && sanitize_temp_c(raw / 1000).is_some()
                {
                    return Some(AdlTempRuntime {
                        _lib: lib,
                        context,
                        adapter_index: idx,
                        get_odn_temp,
                    });
                }
            }
            if let Some(destroy_fn) = destroy {
                let _ = destroy_fn(context);
            }
            None
        }
    }

    fn sample_adl_temps() -> (Option<u32>, Option<u32>) {
        let Some(rt) = ADL_TEMP.get_or_init(init_adl_temp).as_ref() else {
            return (None, None);
        };
        let mut edge_raw: i32 = 0;
        let mut hotspot_raw: i32 = 0;
        let edge = unsafe {
            if (rt.get_odn_temp)(rt.context, rt.adapter_index, ADL_ODN_TEMPERATURE_EDGE, &mut edge_raw) == 0 {
                sanitize_temp_c(edge_raw / 1000)
            } else {
                None
            }
        };
        let hotspot = unsafe {
            if (rt.get_odn_temp)(rt.context, rt.adapter_index, ADL_ODN_TEMPERATURE_HOTSPOT, &mut hotspot_raw) == 0 {
                sanitize_temp_c(hotspot_raw / 1000)
            } else {
                None
            }
        };
        (edge, hotspot)
    }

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
            let lib = load_system_dll("pdh.dll").ok()?;
            let open_query = *lib.get::<PdhOpenQueryWFn>(b"PdhOpenQueryW\0").ok()?;
            let close_query = lib
                .get::<unsafe extern "system" fn(*mut c_void) -> i32>(b"PdhCloseQuery\0")
                .ok()
                .map(|s| *s);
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
                if let Some(close_fn) = close_query {
                    let _ = close_fn(query);
                }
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

            // 8-byte aligned backing buffer for PdhFmtCounterValueItemW (contains *mut u16 & f64)
            let mut raw = vec![0u64; (buf_size as usize).div_ceil(8)];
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
    static NVAPI_HOTSPOT: OnceLock<Option<NvApiHotspotRuntime>> = OnceLock::new();
    static ADL_TEMP: OnceLock<Option<AdlTempRuntime>> = OnceLock::new();
    static PDH_GPU: OnceLock<Mutex<Option<PdhGpuRuntime>>> = OnceLock::new();
    static FALLBACK_GPU_INFO: OnceLock<Option<(String, Option<f64>)>> = OnceLock::new();

    fn init_nvml() -> Option<NvmlRuntime> {
        unsafe {
            let lib = load_system_dll("nvml.dll")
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

            let hotspot_temp_celsius = sample_nvapi_hotspot();

            return Some(GpuSnapshot {
                name: nvml.name.clone(),
                usage_percent,
                temp_celsius,
                hotspot_temp_celsius,
                vram_used_gb,
                vram_total_gb,
            });
        }

        // AMD Radeon / Intel Arc / Generic WDDM GPU fallback with live Windows PDH + AMD ADL metrics
        FALLBACK_GPU_INFO
            .get_or_init(read_registry_gpu_info)
            .as_ref()
            .map(|(name, vram_total_gb)| {
                let (usage_percent, vram_used_gb) = sample_pdh_gpu();
                let (temp_celsius, hotspot_temp_celsius) = sample_adl_temps();
                GpuSnapshot {
                    name: name.clone(),
                    usage_percent,
                    temp_celsius,
                    hotspot_temp_celsius,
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gpu_snapshot_samples_cleanly_without_panicking() {
        if let Some(snap) = sample_gpu() {
            assert!(!snap.name.is_empty());
            if let Some(hs) = snap.hotspot_temp_celsius {
                assert!((10..=150).contains(&hs), "unexpected hotspot temp: {hs}");
            }
            println!(
                "[GPU Test] {} | core={:?}°C | hotspot={:?}°C | util={:?}%",
                snap.name, snap.temp_celsius, snap.hotspot_temp_celsius, snap.usage_percent
            );
        }
    }
}
