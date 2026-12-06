//! Native Windows Display Refresh Rate (Hz) Detector, Switcher & Per-Game Auto-Resolution Guard.
//! Detects all active monitors, current resolution/Hz, max supported Hz, supported resolution presets,
//! applies temporary per-game resolutions via Win32 GDI, and automatically restores native resolution on exit.

use serde::Serialize;
use std::sync::{Mutex, OnceLock};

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

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DisplayModePreset {
    pub width: u32,
    pub height: u32,
    pub max_hz: u32,
    pub aspect: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectedDeviceInfo {
    pub name: String,
    pub category: String, // "Monitor" | "Mouse" | "Keyboard" | "Audio" | "Controller" | "Camera" | "USB"
    pub detail: String,
}

#[derive(Debug, Clone)]
struct SavedDisplayMode {
    device_name: String,
    width: u32,
    height: u32,
    hz: u32,
}

static SAVED_GAME_DISPLAY: OnceLock<Mutex<Option<SavedDisplayMode>>> = OnceLock::new();

fn saved_display_slot() -> &'static Mutex<Option<SavedDisplayMode>> {
    SAVED_GAME_DISPLAY.get_or_init(|| Mutex::new(None))
}

fn gcd(mut a: u32, mut b: u32) -> u32 {
    while b != 0 {
        let t = b;
        b = a % b;
        a = t;
    }
    a.max(1)
}

fn aspect_label(w: u32, h: u32) -> String {
    let g = gcd(w, h);
    let rw = w / g;
    let rh = h / g;
    match (rw, rh) {
        (16, 9) | (683, 384) => "16:9".into(),
        (16, 10) | (8, 5) => "16:10".into(),
        (4, 3) => "4:3".into(),
        (5, 4) => "5:4".into(),
        (21, 9) | (64, 27) | (43, 18) => "21:9".into(),
        (32, 9) => "32:9".into(),
        _ => format!("{rw}:{rh}"),
    }
}

#[cfg(windows)]
mod win_display {
    use super::{
        aspect_label, saved_display_slot, ConnectedDeviceInfo, DisplayModePreset,
        DisplayMonitorInfo, SavedDisplayMode,
    };
    use serde::Deserialize;
    use std::collections::{BTreeMap, BTreeSet};
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    use windows::core::PCWSTR;

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    fn query_edid_monitor_names() -> Vec<(String, String)> {
        #[derive(Deserialize)]
        struct RawMon {
            #[serde(rename = "Instance")]
            instance: Option<String>,
            #[serde(rename = "Model")]
            model: Option<String>,
            #[serde(rename = "Mfg")]
            mfg: Option<String>,
        }
        let script = r#"
$ErrorActionPreference = 'SilentlyContinue'
$list = @(Get-CimInstance -Namespace root\wmi -ClassName WmiMonitorID | ForEach-Object {
    $mfg = ($_.ManufacturerName | Where-Object { $_ -ne 0 } | ForEach-Object { [char]$_ }) -join ''
    $name = ($_.UserFriendlyName | Where-Object { $_ -ne 0 } | ForEach-Object { [char]$_ }) -join ''
    [PSCustomObject]@{
        Instance = ([string]$_.InstanceName).Trim()
        Mfg      = $mfg.Trim()
        Model    = $name.Trim()
    }
})
if ($list.Count -eq 0) { '[]' } else { ConvertTo-Json -InputObject @($list) -Compress }
"#;
        let Ok(out) = Command::new("powershell.exe")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-Command",
                script,
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
        else {
            return Vec::new();
        };
        if !out.status.success() {
            return Vec::new();
        }
        let raw: Vec<RawMon> = serde_json::from_slice(&out.stdout).unwrap_or_default();
        raw.into_iter()
            .filter_map(|m| {
                let model = m.model.unwrap_or_default().trim().to_string();
                let mfg = m.mfg.unwrap_or_default().trim().to_string();
                let inst = m.instance.unwrap_or_default().to_ascii_uppercase();
                let label = if !model.is_empty() {
                    if !mfg.is_empty() && !model.to_ascii_uppercase().starts_with(&mfg.to_ascii_uppercase()) {
                        format!("{model} ({mfg})")
                    } else {
                        model
                    }
                } else {
                    return None;
                };
                Some((inst, label))
            })
            .collect()
    }

    /// Lists real connected hardware monitors & peripherals (Mice, Keyboards, Headsets, Controllers, Cameras)
    /// using WmiMonitorID + USB firmware BusReportedDeviceDesc + Windows PnP audio endpoints.
    pub fn list_connected_devices() -> Vec<ConnectedDeviceInfo> {
        #[derive(Deserialize)]
        struct RawDev {
            #[serde(rename = "Name")]
            name: Option<String>,
            #[serde(rename = "Category")]
            category: Option<String>,
            #[serde(rename = "Detail")]
            detail: Option<String>,
        }

        let script = r#"
$ErrorActionPreference = 'SilentlyContinue'
$items = @()
$seen = New-Object 'System.Collections.Generic.HashSet[string]'

function Add-Dev($name, $cat, $detail) {
    $clean = ([string]$name).Trim()
    if ([string]::IsNullOrWhiteSpace($clean) -or $clean.Length -lt 3) { return }
    $key = ($cat + '|' + $clean.ToLowerInvariant())
    if ($seen.Add($key)) {
        $script:items += [PSCustomObject]@{ Name = $clean; Category = $cat; Detail = $detail }
    }
}

# 1. Real EDID Monitors
foreach ($m in @(Get-CimInstance -Namespace root\wmi -ClassName WmiMonitorID)) {
    $mfg = (($m.ManufacturerName | Where-Object { $_ -ne 0 } | ForEach-Object { [char]$_ }) -join '').Trim()
    $model = (($m.UserFriendlyName | Where-Object { $_ -ne 0 } | ForEach-Object { [char]$_ }) -join '').Trim()
    if ($model) {
        $det = if ($mfg) { "Display ($mfg EDID)" } else { 'Active Monitor' }
        Add-Dev $model 'Monitor' $det
    }
}

# 2. USB & HID Firmware Hardware Names (captures real Mouse/Keyboard/Headset/Controller names!)
$pnpDevs = @(Get-PnpDevice -Class USB,HIDClass,MEDIA,Camera,Image,Bluetooth,XboxComposite -Status OK -PresentOnly)
foreach ($d in $pnpDevs) {
    $busName = (Get-PnpDeviceProperty -InstanceId $d.InstanceId -KeyName 'DEVPKEY_Device_BusReportedDeviceDesc' -ErrorAction SilentlyContinue).Data
    $cand = if ($busName) { ([string]$busName).Trim() } else { ([string]$d.FriendlyName).Trim() }
    if (-not $cand) { continue }
    if ($cand -match 'Root Hub|Host Controller|Generic USB|Composite Device|PCI Device|Universal Serial Bus|High Definition Audio Device|High Definition Audio Bus|Virtual Audio|LGVirHid|HID-compliant|HID Keyboard Device|USB Input Device|System Control|Consumer Control|Vendor-defined|Bluetooth Enumerator|RFCOMM|Microsoft Bluetooth|Avrcp|A2dp') { continue }

    $low = $cand.ToLowerInvariant()
    $cat = if ($low -match 'mouse|g502|g pro|superlight|deathadder|viper|basilisk|aerox|model o|pulsar|lamzu|zowie|finalmouse|scimitar|naga|harpoon|katar|cobra|rival|sensei') {
        'Mouse'
    } elseif ($low -match 'keyboard|keychron|wooting|huntsman|blackwidow|apex pro|gk30|gk50|g915|g pro x tkl|alloy|ducky|anne pro|k70|k65|k100|razer ornata|hyperx') {
        'Keyboard'
    } elseif ($d.Class -eq 'MEDIA' -or $low -match 'headset|headphone|earphone|earbud|mic|microphone|yeti|quadcast|shure|focusrite|scarlett|dac|amp|pro x|cloud|arctis|kraken|blackshark|virtuoso|barracuda|astro|speaker|soundbar|airpods') {
        'Audio'
    } elseif ($d.Class -eq 'Camera' -or $d.Class -eq 'Image' -or $low -match 'webcam|cam|brio|c920|c922|elgato|facecam|streamcam') {
        'Camera'
    } elseif ($d.Class -eq 'XboxComposite' -or $low -match 'xbox|controller|gamepad|dualsense|dualshock|joystick|wheel|hotas|flight') {
        'Controller'
    } else {
        'USB'
    }
    Add-Dev $cand $cat ("Connected via " + $d.Class)
}

# 3. Real Named Audio Endpoints (catches headsets like 'Logitech PRO X Gaming Headset' even if USB name is shorter)
foreach ($ep in @(Get-PnpDevice -Class MEDIA -Status OK -PresentOnly)) {
    $fn = ([string]$ep.FriendlyName).Trim()
    if ($fn -and $fn -notmatch 'High Definition Audio|Virtual Audio|Streaming|NVIDIA|AMD|Realtek\(R\) Audio') {
        Add-Dev $fn 'Audio' 'Audio Device'
    }
}

if ($items.Count -eq 0) { '[]' } else { ConvertTo-Json -InputObject @($items) -Compress }
"#;

        let Ok(out) = Command::new("powershell.exe")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-Command",
                script,
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
        else {
            return Vec::new();
        };
        if !out.status.success() {
            return Vec::new();
        }
        let raw: Vec<RawDev> = serde_json::from_slice(&out.stdout).unwrap_or_default();
        let mut devices: Vec<ConnectedDeviceInfo> = raw
            .into_iter()
            .filter_map(|d| {
                let name = d.name?.trim().to_string();
                if name.is_empty() {
                    return None;
                }
                Some(ConnectedDeviceInfo {
                    name,
                    category: d.category.unwrap_or_else(|| "USB".into()),
                    detail: d.detail.unwrap_or_default(),
                })
            })
            .collect();

        // Remove shorter duplicate substring entries within same category (e.g., "PRO X" when "Logitech PRO X Gaming Headset" exists)
        let snapshot = devices.clone();
        devices.retain(|item| {
            let low = item.name.to_ascii_lowercase();
            !snapshot.iter().any(|other| {
                other.category == item.category
                    && other.name.len() > item.name.len()
                    && other.name.to_ascii_lowercase().contains(&low)
            })
        });

        let rank = |cat: &str| match cat {
            "Monitor" => 0,
            "Mouse" => 1,
            "Keyboard" => 2,
            "Audio" => 3,
            "Controller" => 4,
            "Camera" => 5,
            _ => 6,
        };
        devices.sort_by(|a, b| rank(&a.category).cmp(&rank(&b.category)).then(a.name.cmp(&b.name)));
        devices
    }
    use windows::Win32::Graphics::Gdi::{
        ChangeDisplaySettingsExW, EnumDisplayDevicesW, EnumDisplaySettingsW, CDS_TYPE,
        CDS_UPDATEREGISTRY, DEVMODEW, DISPLAY_DEVICEW, DISP_CHANGE_SUCCESSFUL,
        DM_DISPLAYFREQUENCY, DM_PELSHEIGHT, DM_PELSWIDTH, ENUM_CURRENT_SETTINGS,
        ENUM_DISPLAY_SETTINGS_MODE,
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
        let edid_names = query_edid_monitor_names();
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

                let mut mon_dev = DISPLAY_DEVICEW {
                    cb: std::mem::size_of::<DISPLAY_DEVICEW>() as u32,
                    ..Default::default()
                };
                let mut friendly_name =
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

                // Replace generic Windows monitor labels with real EDID model name (e.g. OZDSP25FHD)
                let mon_id_upper = utf16_slice_to_string(&mon_dev.DeviceID).to_ascii_uppercase();
                let matched_edid = edid_names
                    .iter()
                    .find(|(inst, _)| {
                        !mon_id_upper.is_empty()
                            && mon_id_upper
                                .split('\\')
                                .nth(1)
                                .map(|code| inst.contains(code))
                                .unwrap_or(false)
                    })
                    .or_else(|| edid_names.get(monitors.len()))
                    .map(|(_, label)| label.clone());

                if let Some(real_name) = matched_edid {
                    if friendly_name.to_ascii_lowercase().contains("generic")
                        || friendly_name.is_empty()
                    {
                        friendly_name = real_name;
                    }
                }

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

    pub fn list_primary_display_modes() -> Vec<DisplayModePreset> {
        let displays = list_displays();
        let Some(primary) = displays.into_iter().next() else {
            return Vec::new();
        };
        let wide_dev = to_wide(&primary.device_name);
        let mut best_hz_by_res: BTreeMap<(u32, u32), u32> = BTreeMap::new();

        unsafe {
            let mut cur_mode = DEVMODEW {
                dmSize: std::mem::size_of::<DEVMODEW>() as u16,
                ..Default::default()
            };
            let target_bpp = if EnumDisplaySettingsW(
                PCWSTR(wide_dev.as_ptr()),
                ENUM_CURRENT_SETTINGS,
                &mut cur_mode,
            )
            .as_bool()
            {
                cur_mode.dmBitsPerPel
            } else {
                32
            };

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

                if mode.dmBitsPerPel == target_bpp
                    && mode.dmPelsWidth >= 1024
                    && mode.dmPelsHeight >= 720
                    && mode.dmDisplayFrequency >= 50
                {
                    let entry = best_hz_by_res
                        .entry((mode.dmPelsWidth, mode.dmPelsHeight))
                        .or_insert(0);
                    if mode.dmDisplayFrequency > *entry {
                        *entry = mode.dmDisplayFrequency;
                    }
                }
            }
        }

        let mut presets: Vec<DisplayModePreset> = best_hz_by_res
            .into_iter()
            .map(|((w, h), max_hz)| DisplayModePreset {
                width: w,
                height: h,
                max_hz,
                aspect: aspect_label(w, h),
            })
            .collect();

        // Highest resolutions first
        presets.sort_by(|a, b| (b.width * b.height).cmp(&(a.width * a.height)));
        presets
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

    /// Temporarily applies a per-game display resolution & max Hz on the primary monitor
    /// (flags = 0 so it never persists across reboots) and stores the original mode for auto-restore.
    pub fn apply_game_display_override(
        target_width: u32,
        target_height: u32,
        target_hz: Option<u32>,
    ) -> Result<String, String> {
        let displays = list_displays();
        let primary = displays
            .into_iter()
            .next()
            .ok_or_else(|| "No active primary display found.".to_string())?;

        // Find highest supported Hz for requested resolution if target_hz not provided
        let resolved_hz = target_hz.unwrap_or_else(|| {
            list_primary_display_modes()
                .into_iter()
                .find(|m| m.width == target_width && m.height == target_height)
                .map(|m| m.max_hz)
                .unwrap_or(primary.max_hz)
        });

        if primary.width == target_width
            && primary.height == target_height
            && primary.current_hz == resolved_hz
        {
            return Ok(format!("{target_width}x{target_height} @ {resolved_hz}Hz"));
        }

        // Save original mode only if not already overridden
        {
            let mut slot = saved_display_slot().lock().unwrap_or_else(|e| e.into_inner());
            if slot.is_none() {
                *slot = Some(SavedDisplayMode {
                    device_name: primary.device_name.clone(),
                    width: primary.width,
                    height: primary.height,
                    hz: primary.current_hz,
                });
            }
        }

        let wide_dev = to_wide(&primary.device_name);
        unsafe {
            let mut mode = DEVMODEW {
                dmSize: std::mem::size_of::<DEVMODEW>() as u16,
                ..Default::default()
            };
            if !EnumDisplaySettingsW(PCWSTR(wide_dev.as_ptr()), ENUM_CURRENT_SETTINGS, &mut mode)
                .as_bool()
            {
                return Err("Could not read primary monitor mode.".to_string());
            }

            mode.dmPelsWidth = target_width;
            mode.dmPelsHeight = target_height;
            mode.dmDisplayFrequency = resolved_hz;
            mode.dmFields = DM_PELSWIDTH | DM_PELSHEIGHT | DM_DISPLAYFREQUENCY;

            let res = ChangeDisplaySettingsExW(
                PCWSTR(wide_dev.as_ptr()),
                Some(&mode),
                None,
                CDS_TYPE(0),
                None,
            );

            if res == DISP_CHANGE_SUCCESSFUL {
                Ok(format!("{target_width}x{target_height} @ {resolved_hz}Hz"))
            } else {
                // Roll back saved slot on failure
                let mut slot = saved_display_slot().lock().unwrap_or_else(|e| e.into_inner());
                *slot = None;
                Err(format!(
                    "Windows rejected {target_width}x{target_height} @ {resolved_hz}Hz (code {}).",
                    res.0
                ))
            }
        }
    }

    /// Restores the previously saved primary display resolution & Hz if an override is active.
    pub fn restore_game_display_override() -> Option<String> {
        let saved = {
            let mut slot = saved_display_slot().lock().unwrap_or_else(|e| e.into_inner());
            slot.take()
        }?;

        let wide_dev = to_wide(&saved.device_name);
        unsafe {
            let mut mode = DEVMODEW {
                dmSize: std::mem::size_of::<DEVMODEW>() as u16,
                ..Default::default()
            };
            if EnumDisplaySettingsW(PCWSTR(wide_dev.as_ptr()), ENUM_CURRENT_SETTINGS, &mut mode)
                .as_bool()
            {
                mode.dmPelsWidth = saved.width;
                mode.dmPelsHeight = saved.height;
                mode.dmDisplayFrequency = saved.hz;
                mode.dmFields = DM_PELSWIDTH | DM_PELSHEIGHT | DM_DISPLAYFREQUENCY;

                let res = ChangeDisplaySettingsExW(
                    PCWSTR(wide_dev.as_ptr()),
                    Some(&mode),
                    None,
                    CDS_TYPE(0),
                    None,
                );
                if res == DISP_CHANGE_SUCCESSFUL {
                    return Some(format!("{}x{} @ {}Hz", saved.width, saved.height, saved.hz));
                }
            }
        }
        None
    }

    pub fn apply_exact_display_mode(
        device_name: &str,
        width: u32,
        height: u32,
        hz: u32,
    ) -> Result<(), String> {
        let wide_dev = to_wide(device_name);
        unsafe {
            let mut mode = DEVMODEW {
                dmSize: std::mem::size_of::<DEVMODEW>() as u16,
                ..Default::default()
            };
            if EnumDisplaySettingsW(PCWSTR(wide_dev.as_ptr()), ENUM_CURRENT_SETTINGS, &mut mode)
                .as_bool()
            {
                mode.dmPelsWidth = width;
                mode.dmPelsHeight = height;
                mode.dmDisplayFrequency = hz;
                mode.dmFields = DM_PELSWIDTH | DM_PELSHEIGHT | DM_DISPLAYFREQUENCY;

                let res = ChangeDisplaySettingsExW(
                    PCWSTR(wide_dev.as_ptr()),
                    Some(&mode),
                    None,
                    CDS_TYPE(0),
                    None,
                );
                if res == DISP_CHANGE_SUCCESSFUL {
                    return Ok(());
                }
                return Err(format!("ChangeDisplaySettingsExW returned {}", res.0));
            }
        }
        Err("Could not read current display mode.".to_string())
    }
}

#[cfg(not(windows))]
mod win_display {
    use super::{ConnectedDeviceInfo, DisplayModePreset, DisplayMonitorInfo};

    pub fn list_displays() -> Vec<DisplayMonitorInfo> {
        Vec::new()
    }

    pub fn list_connected_devices() -> Vec<ConnectedDeviceInfo> {
        Vec::new()
    }

    pub fn list_primary_display_modes() -> Vec<DisplayModePreset> {
        Vec::new()
    }

    pub fn set_display_refresh_rate(
        _device_name: &str,
        _target_hz: u32,
    ) -> Result<Vec<DisplayMonitorInfo>, String> {
        Err("Display management is only available on Windows.".to_string())
    }

    pub fn apply_game_display_override(
        _target_width: u32,
        _target_height: u32,
        _target_hz: Option<u32>,
    ) -> Result<String, String> {
        Err("Windows only.".to_string())
    }

    pub fn restore_game_display_override() -> Option<String> {
        None
    }

    pub fn apply_exact_display_mode(
        _device_name: &str,
        _width: u32,
        _height: u32,
        _hz: u32,
    ) -> Result<(), String> {
        Err("Windows only.".to_string())
    }
}

pub fn current_saved_display_recovery() -> Option<crate::recovery::RecoveredDisplayMode> {
    let slot = saved_display_slot().lock().unwrap_or_else(|e| e.into_inner());
    slot.as_ref().map(|s| crate::recovery::RecoveredDisplayMode {
        device_name: s.device_name.clone(),
        width: s.width,
        height: s.height,
        hz: s.hz,
    })
}

#[cfg(windows)]
mod win_vibrance {
    use std::sync::{Mutex, OnceLock};

    #[repr(C)]
    #[derive(Clone)]
    struct GammaRamp {
        red: [u16; 256],
        green: [u16; 256],
        blue: [u16; 256],
    }

    extern "system" {
        fn GetDC(hwnd: isize) -> isize;
        fn ReleaseDC(hwnd: isize, hdc: isize) -> i32;
        fn GetDeviceGammaRamp(hdc: isize, lp_ramp: *mut GammaRamp) -> i32;
        fn SetDeviceGammaRamp(hdc: isize, lp_ramp: *const GammaRamp) -> i32;
    }

    static SAVED_RAMP: OnceLock<Mutex<Option<GammaRamp>>> = OnceLock::new();

    fn ramp_slot() -> &'static Mutex<Option<GammaRamp>> {
        SAVED_RAMP.get_or_init(|| Mutex::new(None))
    }

    pub fn apply_game_vibrance_boost(level: u8) -> Result<(), String> {
        let clamped = level.min(100);
        if clamped == 0 {
            restore_game_vibrance_boost();
            return Ok(());
        }
        unsafe {
            let hdc = GetDC(0);
            if hdc == 0 {
                return Err("Could not acquire screen DC for gamma boost.".into());
            }

            let base_ramp = {
                let mut slot = ramp_slot().lock().unwrap_or_else(|e| e.into_inner());
                if let Some(existing) = slot.as_ref() {
                    existing.clone()
                } else {
                    let mut orig = GammaRamp {
                        red: [0; 256],
                        green: [0; 256],
                        blue: [0; 256],
                    };
                    if GetDeviceGammaRamp(hdc, &mut orig) == 0 {
                        let _ = ReleaseDC(0, hdc);
                        return Err("Display driver does not expose GDI gamma ramp.".into());
                    }
                    *slot = Some(orig.clone());
                    orig
                }
            };

            let strength = (clamped as f64 / 100.0) * 0.28;
            let mut next = base_ramp.clone();
            for i in 0..256 {
                let norm = i as f64 / 255.0;
                let lifted = norm.powf(1.0 - strength * 0.65);
                let s_curve = lifted
                    + strength * 0.35 * (lifted - 0.5) * (1.0 - (2.0 * lifted - 1.0).powi(2));
                let val = (s_curve.clamp(0.0, 1.0) * 65535.0).round() as u16;
                next.red[i] = val;
                next.green[i] = val;
                next.blue[i] = val;
            }

            let ok = SetDeviceGammaRamp(hdc, &next) != 0;
            let _ = ReleaseDC(0, hdc);
            if ok {
                Ok(())
            } else {
                Err("Windows rejected gamma boost ramp.".into())
            }
        }
    }

    pub fn restore_game_vibrance_boost() {
        let saved = {
            let mut slot = ramp_slot().lock().unwrap_or_else(|e| e.into_inner());
            slot.take()
        };
        if let Some(orig) = saved {
            unsafe {
                let hdc = GetDC(0);
                if hdc != 0 {
                    let _ = SetDeviceGammaRamp(hdc, &orig);
                    let _ = ReleaseDC(0, hdc);
                }
            }
        }
    }
}

#[cfg(not(windows))]
mod win_vibrance {
    pub fn apply_game_vibrance_boost(_level: u8) -> Result<(), String> {
        Ok(())
    }
    pub fn restore_game_vibrance_boost() {}
}

pub use win_display::{
    apply_exact_display_mode, apply_game_display_override, list_connected_devices, list_displays,
    list_primary_display_modes, restore_game_display_override, set_display_refresh_rate,
};
pub use win_vibrance::{apply_game_vibrance_boost, restore_game_vibrance_boost};
