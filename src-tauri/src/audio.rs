//! Native Windows Audio Output Device Switcher & Per-App Volume Mixer.
//! Uses official Win32 Core Audio (`IMMDeviceEnumerator`, `IAudioSessionManager2`,
//! `ISimpleAudioVolume`) + `IPolicyConfig` COM — zero external binaries, 100% Anti-Cheat Safe.

use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioDeviceInfo {
    pub id: String,
    pub name: String,
    pub is_default: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioSessionInfo {
    pub pid: u32,
    pub name: String,
    pub volume_percent: u32,
    pub muted: bool,
}

#[cfg(windows)]
mod win_audio {
    use super::{AudioDeviceInfo, AudioSessionInfo};
    use std::collections::HashMap;
    use std::ffi::c_void;
    use windows::core::{GUID, HRESULT, Interface, PCWSTR};
    use windows::Win32::Devices::FunctionDiscovery::PKEY_Device_FriendlyName;
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::Media::Audio::{
        eCommunications, eConsole, eMultimedia, eRender, IAudioSessionControl2,
        IAudioSessionManager2, IMMDeviceEnumerator, ISimpleAudioVolume, MMDeviceEnumerator,
        DEVICE_STATE_ACTIVE, ERole,
    };
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_ALL,
        COINIT_MULTITHREADED, STGM_READ,
    };
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
        TH32CS_SNAPPROCESS,
    };

    const CLSID_POLICY_CONFIG_CLIENT: GUID = GUID::from_u128(0x870af99c_171d_4f9e_af0d_e63df40c2bc9);
    const IID_IPOLICY_CONFIG: GUID = GUID::from_u128(0xf8679f50_850a_41cf_9c72_430f290290c8);

    #[repr(C)]
    struct IPolicyConfigVtbl {
        query_interface: *const c_void,
        add_ref: *const c_void,
        release: unsafe extern "system" fn(*mut c_void) -> u32,
        _get_mix_format: *const c_void,
        _get_device_format: *const c_void,
        _reset_device_format: *const c_void,
        _set_device_format: *const c_void,
        _get_processing_period: *const c_void,
        _set_processing_period: *const c_void,
        _get_share_mode: *const c_void,
        _set_share_mode: *const c_void,
        _get_property_value: *const c_void,
        _set_property_value: *const c_void,
        set_default_endpoint: unsafe extern "system" fn(*mut c_void, PCWSTR, ERole) -> HRESULT,
    }

    #[repr(C)]
    struct RawPolicyConfig {
        vtbl: *const IPolicyConfigVtbl,
    }

    struct ComGuard(bool);
    impl ComGuard {
        fn init() -> Self {
            let hr = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
            Self(hr.is_ok())
        }
    }
    impl Drop for ComGuard {
        fn drop(&mut self) {
            if self.0 {
                unsafe { CoUninitialize() };
            }
        }
    }

    fn snapshot_pid_names() -> HashMap<u32, String> {
        let mut map = HashMap::new();
        unsafe {
            let Ok(snap) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
                return map;
            };
            let mut entry = PROCESSENTRY32W {
                dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
                ..Default::default()
            };
            if Process32FirstW(snap, &mut entry).is_ok() {
                loop {
                    let nul = entry
                        .szExeFile
                        .iter()
                        .position(|&c| c == 0)
                        .unwrap_or(entry.szExeFile.len());
                    let raw = String::from_utf16_lossy(&entry.szExeFile[..nul]);
                    let clean = raw
                        .trim_end_matches(".exe")
                        .trim_end_matches(".EXE")
                        .to_string();
                    if !clean.is_empty() {
                        map.insert(entry.th32ProcessID, clean);
                    }
                    if Process32NextW(snap, &mut entry).is_err() {
                        break;
                    }
                }
            }
            let _ = CloseHandle(snap);
        }
        map
    }

    pub fn list_audio_devices() -> Result<Vec<AudioDeviceInfo>, String> {
        let _com = ComGuard::init();
        unsafe {
            let enumerator: IMMDeviceEnumerator =
                CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
                    .map_err(|e| format!("Failed to initialize Windows Core Audio: {e}"))?;

            let default_id = enumerator
                .GetDefaultAudioEndpoint(eRender, eConsole)
                .ok()
                .and_then(|dev| {
                    let pwstr = dev.GetId().ok()?;
                    let s = pwstr.to_string().ok();
                    CoTaskMemFree(Some(pwstr.0 as *const c_void));
                    s
                });

            let collection = enumerator
                .EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE)
                .map_err(|e| format!("Failed to enumerate audio outputs: {e}"))?;

            let count = collection
                .GetCount()
                .map_err(|e| format!("Failed to count audio outputs: {e}"))?;

            let mut out = Vec::with_capacity(count as usize);
            for i in 0..count {
                let Ok(device) = collection.Item(i) else {
                    continue;
                };
                let Ok(pwstr) = device.GetId() else {
                    continue;
                };
                let id = pwstr.to_string().unwrap_or_default();
                CoTaskMemFree(Some(pwstr.0 as *const c_void));
                if id.is_empty() {
                    continue;
                }

                let name = device
                    .OpenPropertyStore(STGM_READ)
                    .ok()
                    .and_then(|store| store.GetValue(&PKEY_Device_FriendlyName).ok())
                    .map(|prop| prop.to_string())
                    .filter(|s| !s.trim().is_empty())
                    .unwrap_or_else(|| "Audio Output Device".to_string());

                let is_default = default_id.as_deref() == Some(id.as_str());
                out.push(AudioDeviceInfo {
                    id,
                    name,
                    is_default,
                });
            }

            out.sort_by(|a, b| b.is_default.cmp(&a.is_default).then(a.name.cmp(&b.name)));
            Ok(out)
        }
    }

    pub fn set_default_audio_device(device_id: &str) -> Result<Vec<AudioDeviceInfo>, String> {
        let _com = ComGuard::init();
        let wide: Vec<u16> = device_id.encode_utf16().chain(std::iter::once(0)).collect();

        unsafe {
            let mut raw_ptr: *mut c_void = std::ptr::null_mut();
            let hr = CoCreateInstance::<_, windows::core::IUnknown>(
                &CLSID_POLICY_CONFIG_CLIENT,
                None,
                CLSCTX_ALL,
            );
            let unk = hr.map_err(|e| format!("Audio PolicyConfig unavailable: {e}"))?;
            let qi_hr = Interface::query(&unk, &IID_IPOLICY_CONFIG, &mut raw_ptr);
            if qi_hr.is_err() || raw_ptr.is_null() {
                return Err("Could not bind Windows IPolicyConfig interface.".to_string());
            }

            let policy = raw_ptr as *mut RawPolicyConfig;
            let set_fn = (*(*policy).vtbl).set_default_endpoint;
            let r1 = set_fn(raw_ptr, PCWSTR(wide.as_ptr()), eConsole);
            let r2 = set_fn(raw_ptr, PCWSTR(wide.as_ptr()), eMultimedia);
            let _ = set_fn(raw_ptr, PCWSTR(wide.as_ptr()), eCommunications);
            let release_fn = (*(*policy).vtbl).release;
            release_fn(raw_ptr);

            if r1.is_err() && r2.is_err() {
                return Err(format!(
                    "Failed to switch audio output device (0x{:08X}).",
                    r1.0 as u32
                ));
            }
        }

        list_audio_devices()
    }

    pub fn list_audio_sessions() -> Result<Vec<AudioSessionInfo>, String> {
        let _com = ComGuard::init();
        let pid_names = snapshot_pid_names();

        unsafe {
            let enumerator: IMMDeviceEnumerator =
                CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
                    .map_err(|e| format!("Core Audio unavailable: {e}"))?;
            let device = enumerator
                .GetDefaultAudioEndpoint(eRender, eMultimedia)
                .or_else(|_| enumerator.GetDefaultAudioEndpoint(eRender, eConsole))
                .map_err(|e| format!("No active audio endpoint: {e}"))?;

            let mgr: IAudioSessionManager2 = device
                .Activate(CLSCTX_ALL, None)
                .map_err(|e| format!("Audio session manager unavailable: {e}"))?;
            let session_enum = mgr
                .GetSessionEnumerator()
                .map_err(|e| format!("Failed to enumerate audio sessions: {e}"))?;
            let count = session_enum.GetCount().unwrap_or(0);

            let mut by_pid: HashMap<u32, AudioSessionInfo> = HashMap::new();
            for i in 0..count {
                let Ok(ctrl) = session_enum.GetSession(i) else {
                    continue;
                };
                let Ok(ctrl2) = ctrl.cast::<IAudioSessionControl2>() else {
                    continue;
                };
                let pid = ctrl2.GetProcessId().unwrap_or(0);
                if pid == 0 {
                    continue;
                }
                let Ok(vol_iface) = ctrl.cast::<ISimpleAudioVolume>() else {
                    continue;
                };
                let vol = vol_iface.GetMasterVolume().unwrap_or(1.0);
                let muted = vol_iface.GetMute().map(|b| b.as_bool()).unwrap_or(false);

                let name = pid_names
                    .get(&pid)
                    .cloned()
                    .unwrap_or_else(|| format!("App #{pid}"));

                by_pid.entry(pid).or_insert(AudioSessionInfo {
                    pid,
                    name,
                    volume_percent: (vol.clamp(0.0, 1.0) * 100.0).round() as u32,
                    muted,
                });
            }

            let mut list: Vec<AudioSessionInfo> = by_pid.into_values().collect();
            list.sort_by(|a, b| a.name.to_ascii_lowercase().cmp(&b.name.to_ascii_lowercase()));
            Ok(list)
        }
    }

    pub fn update_audio_session(
        target_pid: u32,
        volume_percent: Option<u32>,
        muted: Option<bool>,
    ) -> Result<Vec<AudioSessionInfo>, String> {
        let _com = ComGuard::init();
        unsafe {
            let enumerator: IMMDeviceEnumerator =
                CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
                    .map_err(|e| format!("Core Audio unavailable: {e}"))?;
            let device = enumerator
                .GetDefaultAudioEndpoint(eRender, eMultimedia)
                .or_else(|_| enumerator.GetDefaultAudioEndpoint(eRender, eConsole))
                .map_err(|e| format!("No active audio endpoint: {e}"))?;

            let mgr: IAudioSessionManager2 = device
                .Activate(CLSCTX_ALL, None)
                .map_err(|e| format!("Audio session manager unavailable: {e}"))?;
            let session_enum = mgr
                .GetSessionEnumerator()
                .map_err(|e| format!("Failed to enumerate audio sessions: {e}"))?;
            let count = session_enum.GetCount().unwrap_or(0);

            for i in 0..count {
                let Ok(ctrl) = session_enum.GetSession(i) else {
                    continue;
                };
                let Ok(ctrl2) = ctrl.cast::<IAudioSessionControl2>() else {
                    continue;
                };
                if ctrl2.GetProcessId().unwrap_or(0) != target_pid {
                    continue;
                }
                if let Ok(vol_iface) = ctrl.cast::<ISimpleAudioVolume>() {
                    if let Some(pct) = volume_percent {
                        let f = (pct.min(100) as f32) / 100.0;
                        let _ = vol_iface.SetMasterVolume(f, std::ptr::null());
                    }
                    if let Some(m) = muted {
                        let _ = vol_iface.SetMute(m, std::ptr::null());
                    }
                }
            }
        }
        list_audio_sessions()
    }
}

#[cfg(not(windows))]
mod win_audio {
    use super::{AudioDeviceInfo, AudioSessionInfo};

    pub fn list_audio_devices() -> Result<Vec<AudioDeviceInfo>, String> {
        Ok(Vec::new())
    }

    pub fn set_default_audio_device(_device_id: &str) -> Result<Vec<AudioDeviceInfo>, String> {
        Err("Audio switching is only available on Windows.".to_string())
    }

    pub fn list_audio_sessions() -> Result<Vec<AudioSessionInfo>, String> {
        Ok(Vec::new())
    }

    pub fn update_audio_session(
        _target_pid: u32,
        _volume_percent: Option<u32>,
        _muted: Option<bool>,
    ) -> Result<Vec<AudioSessionInfo>, String> {
        Err("Audio mixer is only available on Windows.".to_string())
    }
}

pub use win_audio::{
    list_audio_devices, list_audio_sessions, set_default_audio_device, update_audio_session,
};

const DUCKABLE_MEDIA_APPS: &[&str] = &[
    "spotify", "chrome", "msedge", "firefox", "brave", "opera", "vlc", "tidal", "applemusic",
    "itunes", "foobar2000", "winamp",
];

static SAVED_DUCKED_SESSIONS: std::sync::OnceLock<std::sync::Mutex<Vec<(u32, u32, bool)>>> =
    std::sync::OnceLock::new();

fn duck_slot() -> &'static std::sync::Mutex<Vec<(u32, u32, bool)>> {
    SAVED_DUCKED_SESSIONS.get_or_init(|| std::sync::Mutex::new(Vec::new()))
}

/// Ducks background music/browser audio sessions to `duck_percent` (0 = mute) when
/// Focus Mode / a game starts, remembering their exact original volumes for restore.
pub fn apply_focus_audio_ducking(duck_percent: u8) -> usize {
    let Ok(sessions) = list_audio_sessions() else {
        return 0;
    };
    let mut saved = duck_slot().lock().unwrap_or_else(|e| e.into_inner());
    if !saved.is_empty() {
        return saved.len();
    }
    let target_pct = duck_percent.min(100) as u32;
    for s in sessions {
        let lower = s.name.to_ascii_lowercase();
        let is_media = DUCKABLE_MEDIA_APPS.iter().any(|k| lower.contains(k));
        if is_media && (s.volume_percent > target_pct || (target_pct == 0 && !s.muted)) {
            saved.push((s.pid, s.volume_percent, s.muted));
            let _ = if target_pct == 0 {
                update_audio_session(s.pid, None, Some(true))
            } else {
                update_audio_session(s.pid, Some(target_pct), Some(false))
            };
        }
    }
    saved.len()
}

/// Restores all background audio sessions previously ducked during Focus Mode.
pub fn restore_focus_audio_ducking() {
    let items = {
        let mut saved = duck_slot().lock().unwrap_or_else(|e| e.into_inner());
        std::mem::take(&mut *saved)
    };
    for (pid, orig_vol, orig_muted) in items {
        let _ = update_audio_session(pid, Some(orig_vol), Some(orig_muted));
    }
}
