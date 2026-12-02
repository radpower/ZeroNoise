//! Native Windows Display Refresh Rate (Hz) Detector & Switcher.
//! Detects all active monitors, current resolution/Hz, max supported Hz at current resolution,
//! warns if a high-refresh monitor is stuck at 60Hz, and switches Hz safely via Win32 GDI.

use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DisplayMonitorInfo {
    pub device_name: String,
    pub friendly_name: String,
    pub is_primary: bool,
    pub width: u32,
    pub height: u32,
    pub current_hz: u32,
    pub max_hz: u32,
    pub available_hz: Vec<u32>,
    pub suboptimal_hz: bool,
}

#[cfg(windows)]
mod win_display {
    use super::DisplayMonitorInfo;
    use std::collections::BTreeSet;
    use windows::core::PCWSTR;
    use windows::Win32::Graphics::Gdi::{
        ChangeDisplaySettingsExW, EnumDisplayDevicesW, EnumDisplaySettingsW, CDS_UPDATEREGISTRY,
        DEVMODEW, DISPLAY_DEVICEW, DISP_CHANGE_SUCCESSFUL, DM_DISPLAYFREQUENCY,
        ENUM_CURRENT_SETTINGS, ENUM_DISPLAY_SETTINGS_MODE,
    };

    const DISPLAY_DEVICE_ACTIVE: u32 = 0x0000_0001;
    const DISPLAY_DEVICE_PRIMARY_DEVICE: u32 = 0x0000_0004;

    fn utf16_slice_to_string(slice: &[u16]) -> String {
        let len = slice.iter().position(|&c| c == 0).unwrap_or(slice.len());
        String::from_utf16_lossy(&slice[..len]).trim().to_string()
    }

    fn to_wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    pub fn list_displays() -> Vec<DisplayMonitorInfo> {
        let mut monitors = Vec::new();
        let mut dev_idx: u32 = 0;

        unsafe {
            loop {
                let mut adapter = DISPLAY_DEVICEW {
                    cb: std::mem::size_of::<DISPLAY_DEVICEW>() as u32,
                    ..Default::default()
                };
                if !EnumDisplayDevicesW(PCWSTR::null(), dev_idx, &mut adapter, 0).as_bool() {
                    break;
                }
                dev_idx += 1;

                if (adapter.StateFlags & DISPLAY_DEVICE_ACTIVE) == 0 {
                    continue;
                }

                let device_name = utf16_slice_to_string(&adapter.DeviceName);
                let is_primary = (adapter.StateFlags & DISPLAY_DEVICE_PRIMARY_DEVICE) != 0;
                let wide_dev = to_wide(&device_name);

                // Query friendly monitor name
                let mut mon_dev = DISPLAY_DEVICEW {
                    cb: std::mem::size_of::<DISPLAY_DEVICEW>() as u32,
                    ..Default::default()
                };
                let friendly_name =
                    if EnumDisplayDevicesW(PCWSTR(wide_dev.as_ptr()), 0, &mut mon_dev, 0).as_bool()
                    {
                        let s = utf16_slice_to_string(&mon_dev.DeviceString);
                        if s.is_empty() {
                            utf16_slice_to_string(&adapter.DeviceString)
                        } else {
                            s
                        }
                    } else {
                        utf16_slice_to_string(&adapter.DeviceString)
                    };

                // Query current active display settings
                let mut cur_mode = DEVMODEW {
                    dmSize: std::mem::size_of::<DEVMODEW>() as u16,
                    ..Default::default()
                };
                if !EnumDisplaySettingsW(
                    PCWSTR(wide_dev.as_ptr()),
                    ENUM_CURRENT_SETTINGS,
                    &mut cur_mode,
                )
                .as_bool()
                {
                    continue;
                }

                let width = cur_mode.dmPelsWidth;
                let height = cur_mode.dmPelsHeight;
                let current_hz = cur_mode.dmDisplayFrequency;

                // Enumerate all supported refresh rates at this resolution
                let mut hz_set = BTreeSet::new();
                hz_set.insert(current_hz);
                let mut mode_idx: u32 = 0;
                loop {
                    let mut mode = DEVMODEW {
                        dmSize: std::mem::size_of::<DEVMODEW>() as u16,
                        ..Default::default()
                    };
                    if !EnumDisplaySettingsW(
                        PCWSTR(wide_dev.as_ptr()),
                        ENUM_DISPLAY_SETTINGS_MODE(mode_idx),
                        &mut mode,
                    )
                    .as_bool()
                    {
                        break;
                    }
                    mode_idx += 1;

                    if mode.dmPelsWidth == width
                        && mode.dmPelsHeight == height
                        && mode.dmBitsPerPel == cur_mode.dmBitsPerPel
                        && mode.dmDisplayFrequency >= 30
                    {
                        hz_set.insert(mode.dmDisplayFrequency);
                    }
                }

                let available_hz: Vec<u32> = hz_set.into_iter().collect();
                let max_hz = available_hz.iter().copied().max().unwrap_or(current_hz);
                let suboptimal_hz = max_hz >= 75 && current_hz + 5 < max_hz;

                monitors.push(DisplayMonitorInfo {
                    device_name,
                    friendly_name,
                    is_primary,
                    width,
                    height,
                    current_hz,
                    max_hz,
                    available_hz,
                    suboptimal_hz,
                });
            }
        }

        monitors.sort_by(|a, b| b.is_primary.cmp(&a.is_primary));
        monitors
    }

    pub fn set_display_refresh_rate(
        device_name: &str,
        target_hz: u32,
    ) -> Result<Vec<DisplayMonitorInfo>, String> {
        let wide_dev = to_wide(device_name);
        unsafe {
            let mut mode = DEVMODEW {
                dmSize: std::mem::size_of::<DEVMODEW>() as u16,
                ..Default::default()
            };
            if !EnumDisplaySettingsW(PCWSTR(wide_dev.as_ptr()), ENUM_CURRENT_SETTINGS, &mut mode)
                .as_bool()
            {
                return Err(format!("Could not read current settings for {device_name}."));
            }

            mode.dmDisplayFrequency = target_hz;
            mode.dmFields = DM_DISPLAYFREQUENCY;

            let res = ChangeDisplaySettingsExW(
                PCWSTR(wide_dev.as_ptr()),
                Some(&mode),
                None,
                CDS_UPDATEREGISTRY,
                None,
            );

            if res == DISP_CHANGE_SUCCESSFUL {
                Ok(list_displays())
            } else {
                Err(format!(
                    "Windows rejected {target_hz} Hz for this monitor (code {}).",
                    res.0
                ))
            }
        }
    }
}

#[cfg(not(windows))]
mod win_display {
    use super::DisplayMonitorInfo;

    pub fn list_displays() -> Vec<DisplayMonitorInfo> {
        Vec::new()
    }

    pub fn set_display_refresh_rate(
        _device_name: &str,
        _target_hz: u32,
    ) -> Result<Vec<DisplayMonitorInfo>, String> {
        Err("Display management is only available on Windows.".to_string())
    }
}

pub use win_display::{list_displays, set_display_refresh_rate};
