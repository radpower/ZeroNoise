//! ZeroNoise v1.4.0 Pro Suite Backend:
//! - NIC Gaming Tweaks (EEE, Interrupt Moderation, Power Saving — 100% reversible)
//! - Hop-a-Hop Route Diagnostics / MTR-lite (Router -> ISP -> Game Server)
//! - USB Selective Suspend Inspector & 1-Click Fix
//! - Windows Focus Assist / Do Not Disturb (Toasts mute during Focus Mode)
//! - Read-Only Game Config Auditor (CS2, VALORANT, Fortnite, Apex)
//! - Clips & Big Files Cleaner (ShadowPlay, ReLive, Game Bar, Steam, >250MB)
//! - GPU Driver Freshness Checker (NVIDIA / AMD / Intel)

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NicTweakItem {
    pub adapter_name: String,
    pub registry_keyword: String,
    pub display_name: String,
    pub current_value: String,
    pub is_optimized: bool,
    pub description: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RouteHopItem {
    pub hop: u32,
    pub address: String,
    pub avg_ms: Option<f64>,
    pub loss_percent: u8,
    pub zone: String, // "Router / LAN" | "ISP" | "Backbone / Server"
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RouteTraceReport {
    pub target_host: String,
    pub target_label: String,
    pub hops: Vec<RouteHopItem>,
    pub diagnosis: String,
    pub bottleneck_zone: String, // "Clean" | "Router / Wi-Fi" | "ISP" | "Game Server"
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UsbPowerStatus {
    pub selective_suspend_enabled_ac: bool,
    pub selective_suspend_enabled_dc: bool,
    pub status_label: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameConfigFinding {
    pub game: String,
    pub file_path: String,
    pub setting: String,
    pub current_value: String,
    pub recommendation: String,
    pub severity: String, // "ok" | "warn" | "tip"
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaBigFileItem {
    pub file_name: String,
    pub full_path: String,
    pub source: String, // "ShadowPlay / Videos" | "Xbox Game Bar" | "Downloads" | "Steam Clips"
    pub size_mb: f64,
    pub modified_epoch: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GpuDriverStatus {
    pub gpu_name: String,
    pub vendor: String, // "NVIDIA" | "AMD" | "Intel" | "Unknown"
    pub driver_version: String,
    pub driver_date: String,
    pub age_days: Option<i64>,
    pub needs_attention: bool,
    pub download_url: String,
    pub note: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaptopPowerInfo {
    pub has_battery: bool,
    pub on_ac_power: bool,
    pub battery_percent: Option<u8>,
}

#[cfg(windows)]
fn run_ps(script: &str) -> Result<String, String> {
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let out = Command::new("powershell.exe")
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
        .map_err(|e| format!("PowerShell execution failed: {e}"))?;

    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            "Command returned non-zero status.".into()
        } else {
            stderr
        });
    }
    Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
}

// ---------------------------------------------------------------------------
// 1. NIC Gaming Tweaks (Read / Apply / Revert)
// ---------------------------------------------------------------------------

#[cfg(windows)]
pub fn list_nic_gaming_tweaks() -> Vec<NicTweakItem> {
    #[derive(Deserialize)]
    struct RawProp {
        #[serde(rename = "Name")]
        name: Option<String>,
        #[serde(rename = "RegistryKeyword")]
        keyword: Option<String>,
        #[serde(rename = "DisplayName")]
        display_name: Option<String>,
        #[serde(rename = "DisplayValue")]
        display_value: Option<String>,
        #[serde(rename = "RegistryValue")]
        reg_value: Option<serde_json::Value>,
    }

    let script = r#"
$adapter = Get-NetAdapter | Where-Object { $_.Status -eq 'Up' -and $_.HardwareInterface -eq $true } | Select-Object -First 1
if (-not $adapter) { '[]'; exit 0 }
$props = Get-NetAdapterAdvancedProperty -Name $adapter.Name -ErrorAction SilentlyContinue | Where-Object {
    $_.RegistryKeyword -match 'EEE|EnergyEfficient|InterruptModeration|PowerSaving|GreenEthernet|WakeOn|FlowControl|PowerDown' -or
    $_.DisplayName -match 'Energy-Efficient|Interrupt Moderation|Power Saving|Green Ethernet|Ultra Low Power|Flow Control'
} | Select-Object Name, RegistryKeyword, DisplayName, DisplayValue, RegistryValue
if (-not $props) { '[]'; exit 0 }
$props | ConvertTo-Json -Compress
"#;

    let Ok(raw) = run_ps(script) else {
        return Vec::new();
    };
    if raw.is_empty() || raw == "[]" {
        return Vec::new();
    }

    let parsed: Vec<RawProp> = if raw.starts_with('[') {
        serde_json::from_str(&raw).unwrap_or_default()
    } else {
        serde_json::from_str::<RawProp>(&raw)
            .map(|v| vec![v])
            .unwrap_or_default()
    };

    parsed
        .into_iter()
        .filter_map(|p| {
            let adapter_name = p.name?;
            let registry_keyword = p.keyword?;
            let display_name = p.display_name.unwrap_or_else(|| registry_keyword.clone());
            let current_value = p.display_value.unwrap_or_else(|| {
                p.reg_value
                    .as_ref()
                    .map(|v| v.to_string())
                    .unwrap_or_else(|| "Unknown".into())
            });
            let val_lower = current_value.to_ascii_lowercase();
            let is_optimized = val_lower.contains("disabled")
                || val_lower.contains("desativ")
                || val_lower == "off"
                || val_lower == "0";

            let kw_lower = format!("{} {}", registry_keyword, display_name).to_ascii_lowercase();
            let description = if kw_lower.contains("eee") || kw_lower.contains("energy") || kw_lower.contains("green") {
                "Disabling Energy-Efficient Ethernet prevents micro-sleeps that cause ping spikes."
            } else if kw_lower.contains("interrupt") {
                "Disabling Interrupt Moderation reduces packet batching latency for competitive FPS."
            } else if kw_lower.contains("flow") {
                "Disabling Flow Control avoids pause-frame stalls on gaming packets."
            } else {
                "Disabling NIC power saving prevents random wireless/Ethernet latency spikes."
            };

            Some(NicTweakItem {
                adapter_name,
                registry_keyword,
                display_name,
                current_value,
                is_optimized,
                description: description.to_string(),
            })
        })
        .take(10)
        .collect()
}

#[cfg(windows)]
pub fn set_nic_gaming_tweak(
    adapter_name: &str,
    registry_keyword: &str,
    optimize: bool,
) -> Result<Vec<NicTweakItem>, String> {
    let safe_adapter = adapter_name.replace('\'', "''");
    let safe_kw = registry_keyword.replace('\'', "''");
    let target_reg = if optimize { "0" } else { "1" };
    let target_disp = if optimize { "Disabled" } else { "Enabled" };

    // Try RegistryValue first; fall back to DisplayValue for Realtek/Killer/Qualcomm drivers
    let script = format!(
        "$ErrorActionPreference='Stop'; \
         try {{ Set-NetAdapterAdvancedProperty -Name '{safe_adapter}' -RegistryKeyword '{safe_kw}' -RegistryValue '{target_reg}' -NoRestart:$false }} \
         catch {{ Set-NetAdapterAdvancedProperty -Name '{safe_adapter}' -RegistryKeyword '{safe_kw}' -DisplayValue '{target_disp}' -NoRestart:$false }}"
    );
    run_ps(&script)?;
    Ok(list_nic_gaming_tweaks())
}

// ---------------------------------------------------------------------------
// 2. Hop-a-Hop Route Diagnostics (MTR-lite)
// ---------------------------------------------------------------------------

pub fn parse_tracert_output(raw: &str) -> Vec<RouteHopItem> {
    let mut hops = Vec::new();
    for line in raw.lines() {
        let trimmed = line.trim();
        let mut parts = trimmed.split_whitespace();
        let Some(first) = parts.next() else { continue };
        let Ok(hop_num) = first.parse::<u32>() else {
            continue;
        };
        if hop_num == 0 || hop_num > 30 {
            continue;
        }

        let rest: Vec<&str> = parts.collect();
        if rest.is_empty() {
            continue;
        }

        let mut samples: Vec<f64> = Vec::new();
        let mut timeouts = 0u8;
        let mut i = 0;
        while i < rest.len() {
            let tok = rest[i];
            if tok == "*" {
                timeouts += 1;
            } else if tok == "<1" {
                samples.push(0.5);
            } else if let Ok(v) = tok.parse::<f64>() {
                if i + 1 < rest.len() && rest[i + 1].eq_ignore_ascii_case("ms") {
                    samples.push(v);
                    i += 1;
                }
            }
            i += 1;
        }

        let address = rest
            .last()
            .copied()
            .filter(|s| s.contains('.') || s.contains(':'))
            .unwrap_or("Request timed out")
            .to_string();

        let avg_ms = if !samples.is_empty() {
            let sum: f64 = samples.iter().sum();
            Some(((sum / samples.len() as f64) * 10.0).round() / 10.0)
        } else {
            None
        };
        let loss_percent = ((timeouts as u16 * 100) / 3).min(100) as u8;
        let zone = if hop_num == 1
            || address.starts_with("192.168.")
            || address.starts_with("10.")
            || address.starts_with("172.16.")
        {
            "Router / LAN"
        } else if hop_num <= 4 {
            "ISP"
        } else {
            "Backbone / Server"
        };

        hops.push(RouteHopItem {
            hop: hop_num,
            address,
            avg_ms,
            loss_percent,
            zone: zone.to_string(),
        });
    }
    hops
}

#[cfg(windows)]
pub fn run_route_trace(host: &str, label: &str) -> Result<RouteTraceReport, String> {
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let clean_host = host.trim();
    if clean_host.is_empty()
        || !clean_host
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == ':')
    {
        return Err("Invalid target host.".into());
    }

    let out = Command::new("tracert.exe")
        .args(["-d", "-h", "10", "-w", "750", clean_host])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("Failed to run tracert: {e}"))?;

    let stdout = String::from_utf8_lossy(&out.stdout).to_string();
    let hops = parse_tracert_output(&stdout);

    let (bottleneck_zone, diagnosis) = diagnose_route(&hops);

    Ok(RouteTraceReport {
        target_host: clean_host.to_string(),
        target_label: label.to_string(),
        hops,
        diagnosis,
        bottleneck_zone,
    })
}

fn diagnose_route(hops: &[RouteHopItem]) -> (String, String) {
    if hops.is_empty() {
        return (
            "Router / Wi-Fi".into(),
            "No hops responded. Check firewall or ICMP blocking on your router.".into(),
        );
    }

    if let Some(h1) = hops.first() {
        if h1.avg_ms.unwrap_or(0.0) > 15.0 || h1.loss_percent >= 33 {
            return (
                "Router / Wi-Fi".into(),
                format!(
                    "High latency or loss on Hop 1 ({} — {:.1}ms). Issue is on your local Wi-Fi/router.",
                    h1.address,
                    h1.avg_ms.unwrap_or(0.0)
                ),
            );
        }
    }

    if let Some(isp_bad) = hops
        .iter()
        .find(|h| h.zone == "ISP" && h.avg_ms.unwrap_or(0.0) > 55.0)
    {
        return (
            "ISP".into(),
            format!(
                "Latency jump detected at ISP Hop {} ({} — {:.1}ms).",
                isp_bad.hop,
                isp_bad.address,
                isp_bad.avg_ms.unwrap_or(0.0)
            ),
        );
    }

    if let Some(last_ok) = hops.iter().rev().find(|h| h.avg_ms.is_some()) {
        let ms = last_ok.avg_ms.unwrap_or(0.0);
        if ms > 90.0 {
            return (
                "Game Server".into(),
                format!("Local & ISP hops look clean; high latency ({ms:.1}ms) is on the remote backbone/server."),
            );
        }
        return (
            "Clean".into(),
            format!("Route looks healthy across {} hops (final {:.1}ms).", hops.len(), ms),
        );
    }

    ("Clean".into(), "Route completed.".into())
}

// ---------------------------------------------------------------------------
// 3. USB Selective Suspend Inspector & Fixer
// ---------------------------------------------------------------------------

#[cfg(windows)]
pub fn get_usb_power_status() -> UsbPowerStatus {
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    // Subgroup USB: 2a737441-1930-4402-8d77-b2bebba308a3
    // Setting USB Selective Suspend: 48e6b7a6-50f5-4782-a5d4-53bb8f07e226
    let out = Command::new("powercfg.exe")
        .args([
            "/q",
            "SCHEME_CURRENT",
            "2a737441-1930-4402-8d77-b2bebba308a3",
            "48e6b7a6-50f5-4782-a5d4-53bb8f07e226",
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output();

    let mut ac_enabled = true;
    let mut dc_enabled = true;

    if let Ok(o) = out {
        let text = String::from_utf8_lossy(&o.stdout).to_ascii_lowercase();
        for line in text.lines() {
            if line.contains("ac power setting index") || line.contains("corrente alternada") {
                if line.contains("0x00000000") {
                    ac_enabled = false;
                }
            } else if line.contains("dc power setting index") || line.contains("bateria") {
                if line.contains("0x00000000") {
                    dc_enabled = false;
                }
            }
        }
    }

    let status_label = if !ac_enabled && !dc_enabled {
        "Disabled (Optimal for Wireless Mice & Headsets)".into()
    } else if !ac_enabled {
        "Disabled on AC, Enabled on Battery".into()
    } else {
        "Enabled (May cause random USB peripheral disconnects)".into()
    };

    UsbPowerStatus {
        selective_suspend_enabled_ac: ac_enabled,
        selective_suspend_enabled_dc: dc_enabled,
        status_label,
    }
}

#[cfg(windows)]
pub fn set_usb_selective_suspend(disable_suspend: bool) -> Result<UsbPowerStatus, String> {
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let val = if disable_suspend { "0" } else { "1" };
    for flag in ["/setacvalueindex", "/setdcvalueindex"] {
        let out = Command::new("powercfg.exe")
            .args([
                flag,
                "SCHEME_CURRENT",
                "2a737441-1930-4402-8d77-b2bebba308a3",
                "48e6b7a6-50f5-4782-a5d4-53bb8f07e226",
                val,
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| format!("Failed to run powercfg: {e}"))?;
        if !out.status.success() {
            return Err(format!(
                "powercfg failed: {}",
                String::from_utf8_lossy(&out.stderr).trim()
            ));
        }
    }
    let _ = Command::new("powercfg.exe")
        .args(["/setactive", "SCHEME_CURRENT"])
        .creation_flags(CREATE_NO_WINDOW)
        .output();

    Ok(get_usb_power_status())
}

// ---------------------------------------------------------------------------
// 4. Windows Focus Assist / Do Not Disturb (Toasts mute during Focus Mode)
// ---------------------------------------------------------------------------

static SAVED_DND_TOASTS: std::sync::OnceLock<std::sync::Mutex<Option<u32>>> =
    std::sync::OnceLock::new();

fn dnd_slot() -> &'static std::sync::Mutex<Option<u32>> {
    SAVED_DND_TOASTS.get_or_init(|| std::sync::Mutex::new(None))
}

#[cfg(windows)]
pub fn restore_windows_dnd_raw(val: u32) -> Result<(), String> {
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;

    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let (key, _) = hkcu
        .create_subkey(r"SOFTWARE\Microsoft\Windows\CurrentVersion\Notifications\Settings")
        .map_err(|e| format!("Could not open Notification Settings key: {e}"))?;
    key.set_value("NOC_GLOBAL_SETTING_TOASTS_ENABLED", &val)
        .map_err(|e| format!("Could not update Focus Assist toast setting: {e}"))?;
    Ok(())
}

/// Enables/restores Windows toast silencing while preserving the user's original setting.
/// Returns `Some(previous_val)` when DND was newly engaged (for crash recovery).
#[cfg(windows)]
pub fn set_windows_dnd(enable_dnd: bool) -> Result<Option<u32>, String> {
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;

    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let (key, _) = hkcu
        .create_subkey(r"SOFTWARE\Microsoft\Windows\CurrentVersion\Notifications\Settings")
        .map_err(|e| format!("Could not open Notification Settings key: {e}"))?;

    if enable_dnd {
        let mut slot = dnd_slot().lock().unwrap_or_else(|e| e.into_inner());
        let prev = if let Some(existing) = *slot {
            existing
        } else {
            let current: u32 = key
                .get_value("NOC_GLOBAL_SETTING_TOASTS_ENABLED")
                .unwrap_or(1);
            *slot = Some(current);
            current
        };
        let zero: u32 = 0;
        key.set_value("NOC_GLOBAL_SETTING_TOASTS_ENABLED", &zero)
            .map_err(|e| format!("Could not enable Focus Assist toast mute: {e}"))?;
        Ok(Some(prev))
    } else {
        let prev = {
            let mut slot = dnd_slot().lock().unwrap_or_else(|e| e.into_inner());
            slot.take()
        };
        if let Some(orig_val) = prev {
            let _ = key.set_value("NOC_GLOBAL_SETTING_TOASTS_ENABLED", &orig_val);
        }
        Ok(None)
    }
}

// ---------------------------------------------------------------------------
// 5. Read-Only Game Config Auditor (CS2, VALORANT, Fortnite, Apex)
// ---------------------------------------------------------------------------

pub fn audit_game_configs() -> Vec<GameConfigFinding> {
    let mut findings = Vec::new();
    let local_app = std::env::var("LOCALAPPDATA").map(PathBuf::from).unwrap_or_default();
    let user_profile = std::env::var("USERPROFILE").map(PathBuf::from).unwrap_or_default();

    // 1. CS2 video config in Steam userdata
    let steam_userdata = PathBuf::from(r"C:\Program Files (x86)\Steam\userdata");
    if let Ok(entries) = fs::read_dir(&steam_userdata) {
        for entry in entries.flatten() {
            let video_path = entry.path().join("730").join("local").join("cfg").join("cs2_video.txt");
            if let Ok(raw) = fs::read_to_string(&video_path) {
                let lower = raw.to_ascii_lowercase();
                if lower.contains("\"setting.mat_vsync\"\t\t\"1\"") || lower.contains("\"setting.mat_vsync\" \"1\"") {
                    findings.push(GameConfigFinding {
                        game: "Counter-Strike 2".into(),
                        file_path: video_path.to_string_lossy().to_string(),
                        setting: "V-Sync".into(),
                        current_value: "Enabled".into(),
                        recommendation: "Disable V-Sync in CS2 Video settings to cut input lag.".into(),
                        severity: "warn".into(),
                    });
                } else {
                    findings.push(GameConfigFinding {
                        game: "Counter-Strike 2".into(),
                        file_path: video_path.to_string_lossy().to_string(),
                        setting: "V-Sync".into(),
                        current_value: "Disabled".into(),
                        recommendation: "Optimal for lowest input latency.".into(),
                        severity: "ok".into(),
                    });
                }
                if lower.contains("\"setting.r_low_latency\"\t\t\"0\"") {
                    findings.push(GameConfigFinding {
                        game: "Counter-Strike 2".into(),
                        file_path: video_path.to_string_lossy().to_string(),
                        setting: "NVIDIA Reflex Low Latency".into(),
                        current_value: "Disabled".into(),
                        recommendation: "Enable NVIDIA Reflex (On or On + Boost) for sharper response.".into(),
                        severity: "tip".into(),
                    });
                }
                break;
            }
        }
    }

    // 2. Fortnite GameUserSettings.ini
    let fn_cfg = local_app
        .join("FortniteGame")
        .join("Saved")
        .join("Config")
        .join("WindowsClient")
        .join("GameUserSettings.ini");
    if let Ok(raw) = fs::read_to_string(&fn_cfg) {
        let lower = raw.to_ascii_lowercase();
        let vsync_on = lower.contains("busevsync=true");
        findings.push(GameConfigFinding {
            game: "Fortnite".into(),
            file_path: fn_cfg.to_string_lossy().to_string(),
            setting: "V-Sync (bUseVSync)".into(),
            current_value: if vsync_on { "True".into() } else { "False".into() },
            recommendation: if vsync_on {
                "Disable V-Sync in Fortnite to reduce render queue latency.".into()
            } else {
                "Optimal (V-Sync off).".into()
            },
            severity: if vsync_on { "warn".into() } else { "ok".into() },
        });
    }

    // 3. VALORANT GameUserSettings.ini (latest account subdir)
    let val_dir = local_app.join("VALORANT").join("Saved").join("Config");
    if let Ok(entries) = fs::read_dir(&val_dir) {
        for entry in entries.flatten() {
            let ini = entry.path().join("Windows").join("GameUserSettings.ini");
            if let Ok(raw) = fs::read_to_string(&ini) {
                let lower = raw.to_ascii_lowercase();
                let vsync_on = lower.contains("busevsync=true");
                findings.push(GameConfigFinding {
                    game: "VALORANT".into(),
                    file_path: ini.to_string_lossy().to_string(),
                    setting: "V-Sync (bUseVSync)".into(),
                    current_value: if vsync_on { "True".into() } else { "False".into() },
                    recommendation: if vsync_on {
                        "Disable V-Sync in VALORANT for competitive 1:1 input feel.".into()
                    } else {
                        "Optimal (V-Sync off).".into()
                    },
                    severity: if vsync_on { "warn".into() } else { "ok".into() },
                });
                break;
            }
        }
    }

    // 4. Apex Legends videoconfig.txt
    let apex_cfg = user_profile
        .join("Saved Games")
        .join("Respawn")
        .join("Apex")
        .join("local")
        .join("videoconfig.txt");
    if let Ok(raw) = fs::read_to_string(&apex_cfg) {
        let lower = raw.to_ascii_lowercase();
        let vsync_on = lower.contains("\"setting.mat_vsync_mode\"\t\t\"1\"")
            || lower.contains("\"setting.mat_vsync_mode\"\t\t\"2\"");
        findings.push(GameConfigFinding {
            game: "Apex Legends".into(),
            file_path: apex_cfg.to_string_lossy().to_string(),
            setting: "V-Sync Mode".into(),
            current_value: if vsync_on { "Enabled".into() } else { "Disabled".into() },
            recommendation: if vsync_on {
                "Turn off V-Sync in Apex video settings to improve frame pacing.".into()
            } else {
                "Optimal (V-Sync off).".into()
            },
            severity: if vsync_on { "warn".into() } else { "ok".into() },
        });
    }

    findings
}

// ---------------------------------------------------------------------------
// 6. Clips & Big Files Scanner / Cleaner
// ---------------------------------------------------------------------------

pub(crate) fn is_allowed_media_extension(path: &Path) -> bool {
    let Some(ext) = path.extension().and_then(|e| e.to_str()) else {
        return false;
    };
    matches!(
        ext.to_ascii_lowercase().as_str(),
        "mp4" | "mkv" | "mov" | "avi" | "webm" | "flv" | "ts" | "dmp" | "zip" | "iso"
    )
}

fn scan_dir_for_big_files(
    dir: &Path,
    source: &str,
    min_bytes: u64,
    max_depth: usize,
    out: &mut Vec<MediaBigFileItem>,
) {
    if max_depth == 0 || !dir.exists() {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten().take(400) {
        let path = entry.path();
        if path.is_dir() {
            scan_dir_for_big_files(&path, source, min_bytes, max_depth - 1, out);
            continue;
        }
        let Ok(meta) = entry.metadata() else { continue };
        let len = meta.len();
        if len < min_bytes || !is_allowed_media_extension(&path) {
            continue;
        }
        let file_name = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("clip")
            .to_string();
        let modified_epoch = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_secs())
            .unwrap_or(0);
        out.push(MediaBigFileItem {
            file_name,
            full_path: path.to_string_lossy().to_string(),
            source: source.to_string(),
            size_mb: ((len as f64 / (1024.0 * 1024.0)) * 10.0).round() / 10.0,
            modified_epoch,
        });
    }
}

pub fn scan_big_files_and_clips() -> Vec<MediaBigFileItem> {
    let user_profile = std::env::var("USERPROFILE").map(PathBuf::from).unwrap_or_default();
    let mut items = Vec::new();

    // Game clips (>= 25 MB in Videos / Captures)
    scan_dir_for_big_files(
        &user_profile.join("Videos").join("Captures"),
        "Xbox Game Bar",
        25 * 1024 * 1024,
        2,
        &mut items,
    );
    scan_dir_for_big_files(
        &user_profile.join("Videos"),
        "ShadowPlay / Videos",
        40 * 1024 * 1024,
        2,
        &mut items,
    );
    // Large archives/ISOs/videos in Downloads (>= 250 MB)
    scan_dir_for_big_files(
        &user_profile.join("Downloads"),
        "Downloads (>250 MB)",
        250 * 1024 * 1024,
        1,
        &mut items,
    );

    // Deduplicate by full_path (Videos\Captures is under Videos)
    items.sort_by(|a, b| {
        b.size_mb
            .partial_cmp(&a.size_mb)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    let mut seen = std::collections::HashSet::new();
    items.retain(|it| seen.insert(it.full_path.to_ascii_lowercase()));
    items.truncate(30);
    items
}

pub fn delete_media_file(full_path: &str) -> Result<Vec<MediaBigFileItem>, String> {
    let path = Path::new(full_path);
    if !path.is_file() || !is_allowed_media_extension(path) {
        return Err("Refused to delete: only recognized video/media/archive files are allowed.".into());
    }
    // Canonicalize both paths to prevent any `..` directory traversal outside USERPROFILE
    let user_profile = std::env::var("USERPROFILE").unwrap_or_default();
    let canon_user = fs::canonicalize(&user_profile)
        .map_err(|_| "Could not resolve user profile directory.".to_string())?;
    let canon_target = fs::canonicalize(path)
        .map_err(|e| format!("Could not resolve target file path: {e}"))?;
    if !canon_target.starts_with(&canon_user) {
        return Err("Refused to delete files outside your user folder.".into());
    }
    fs::remove_file(&canon_target).map_err(|e| format!("Failed to delete file: {e}"))?;
    Ok(scan_big_files_and_clips())
}

// ---------------------------------------------------------------------------
// 7. GPU Driver Freshness Checker (NVIDIA / AMD / Intel)
// ---------------------------------------------------------------------------

#[cfg(windows)]
pub fn check_gpu_driver_status() -> GpuDriverStatus {
    use winreg::enums::HKEY_LOCAL_MACHINE;
    use winreg::RegKey;

    let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
    let base = r"SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}";

    let mut chosen: Option<(String, String, String)> = None;
    if let Ok(class_key) = hklm.open_subkey(base) {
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
            if desc.to_ascii_lowercase().contains("basic display") {
                continue;
            }
            let ver = sub.get_value::<String, _>("DriverVersion").unwrap_or_default();
            let date = sub.get_value::<String, _>("DriverDate").unwrap_or_default();
            let lower = desc.to_ascii_lowercase();
            let is_discrete =
                lower.contains("nvidia") || lower.contains("radeon rx") || lower.contains("arc");
            if is_discrete {
                chosen = Some((desc, ver, date));
                break;
            }
            if chosen.is_none() {
                chosen = Some((desc, ver, date));
            }
        }
    }

    let (gpu_name, driver_version, driver_date) = chosen.unwrap_or_else(|| {
        ("Unknown GPU".into(), "Unknown".into(), "Unknown".into())
    });

    let lower = gpu_name.to_ascii_lowercase();
    let (vendor, download_url) = if lower.contains("nvidia") {
        ("NVIDIA", "https://www.nvidia.com/en-us/drivers/")
    } else if lower.contains("amd") || lower.contains("radeon") {
        ("AMD", "https://www.amd.com/en/support/download/drivers.html")
    } else if lower.contains("intel") {
        ("Intel", "https://www.intel.com/content/www/us/en/download-center/home.html")
    } else {
        ("Unknown", "https://www.nvidia.com/en-us/drivers/")
    };

    // Parse MM-DD-YYYY from Registry DriverDate
    let age_days = parse_driver_date_age_days(&driver_date);
    let needs_attention = age_days.map(|d| d > 90).unwrap_or(false);
    let note = match age_days {
        Some(d) if d > 180 => format!("Driver is ~{d} days old. Updating may boost new game FPS & fix crashes."),
        Some(d) if d > 90 => format!("Driver is ~{d} days old. Check for newer Game Ready / Adrenalin release."),
        Some(d) => format!("Driver is recent (~{d} days old)."),
        None => "Check the official vendor portal for the latest clean driver.".into(),
    };

    GpuDriverStatus {
        gpu_name,
        vendor: vendor.to_string(),
        driver_version,
        driver_date,
        age_days,
        needs_attention,
        download_url: download_url.to_string(),
        note,
    }
}

fn parse_driver_date_age_days(date_str: &str) -> Option<i64> {
    // Registry DriverDate format is typically "MM-DD-YYYY"
    let parts: Vec<&str> = date_str.split('-').collect();
    if parts.len() != 3 {
        return None;
    }
    let m: i64 = parts[0].parse().ok()?;
    let d: i64 = parts[1].parse().ok()?;
    let y: i64 = parts[2].parse().ok()?;
    if !(2015..=2035).contains(&y) || !(1..=12).contains(&m) || !(1..=31).contains(&d) {
        return None;
    }
    // Approximate days since Unix epoch (sufficient for age-in-days warning)
    let driver_days = (y - 1970) * 365 + (y - 1969) / 4 + (m - 1) * 30 + d;
    let now_secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .ok()?
        .as_secs() as i64;
    let now_days = now_secs / 86_400;
    Some((now_days - driver_days).max(0))
}

// ---------------------------------------------------------------------------
// 8. Laptop AC / Battery Status (`GetSystemPowerStatus`)
// ---------------------------------------------------------------------------

#[cfg(windows)]
pub fn get_laptop_power_info() -> LaptopPowerInfo {
    #[repr(C)]
    struct SystemPowerStatus {
        ac_line_status: u8,
        battery_flag: u8,
        battery_life_percent: u8,
        system_status_flag: u8,
        battery_life_time: u32,
        battery_full_life_time: u32,
    }

    extern "system" {
        fn GetSystemPowerStatus(lpSystemPowerStatus: *mut SystemPowerStatus) -> i32;
    }

    let mut sps = SystemPowerStatus {
        ac_line_status: 1,
        battery_flag: 128,
        battery_life_percent: 255,
        system_status_flag: 0,
        battery_life_time: u32::MAX,
        battery_full_life_time: u32::MAX,
    };

    let ok = unsafe { GetSystemPowerStatus(&mut sps) != 0 };
    if !ok {
        return LaptopPowerInfo {
            has_battery: false,
            on_ac_power: true,
            battery_percent: None,
        };
    }

    let has_battery = (sps.battery_flag & 128) == 0 && sps.battery_flag != 255;
    let on_ac_power = sps.ac_line_status != 0;
    let battery_percent = if has_battery && sps.battery_life_percent <= 100 {
        Some(sps.battery_life_percent)
    } else {
        None
    };

    LaptopPowerInfo {
        has_battery,
        on_ac_power,
        battery_percent,
    }
}

#[cfg(not(windows))]
pub fn list_nic_gaming_tweaks() -> Vec<NicTweakItem> {
    Vec::new()
}
#[cfg(not(windows))]
pub fn set_nic_gaming_tweak(_a: &str, _k: &str, _o: bool) -> Result<Vec<NicTweakItem>, String> {
    Err("Windows only.".into())
}
#[cfg(not(windows))]
pub fn run_route_trace(_h: &str, _l: &str) -> Result<RouteTraceReport, String> {
    Err("Windows only.".into())
}
#[cfg(not(windows))]
pub fn get_usb_power_status() -> UsbPowerStatus {
    UsbPowerStatus {
        selective_suspend_enabled_ac: false,
        selective_suspend_enabled_dc: false,
        status_label: "Windows only".into(),
    }
}
#[cfg(not(windows))]
pub fn set_usb_selective_suspend(_d: bool) -> Result<UsbPowerStatus, String> {
    Err("Windows only.".into())
}
#[cfg(not(windows))]
pub fn set_windows_dnd(_e: bool) -> Result<Option<u32>, String> {
    Ok(None)
}
#[cfg(not(windows))]
pub fn restore_windows_dnd_raw(_v: u32) -> Result<(), String> {
    Ok(())
}
#[cfg(not(windows))]
pub fn check_gpu_driver_status() -> GpuDriverStatus {
    GpuDriverStatus {
        gpu_name: "Unknown".into(),
        vendor: "Unknown".into(),
        driver_version: "Unknown".into(),
        driver_date: "Unknown".into(),
        age_days: None,
        needs_attention: false,
        download_url: String::new(),
        note: "Windows only.".into(),
    }
}
#[cfg(not(windows))]
pub fn get_laptop_power_info() -> LaptopPowerInfo {
    LaptopPowerInfo {
        has_battery: false,
        on_ac_power: true,
        battery_percent: None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_tracert_hops_and_diagnoses_clean_route() {
        let sample = "  1    <1 ms    <1 ms    <1 ms  192.168.1.1\n  2     9 ms    10 ms     8 ms  10.20.30.1\n  3    18 ms    19 ms    17 ms  1.1.1.1\n";
        let hops = parse_tracert_output(sample);
        assert_eq!(hops.len(), 3);
        assert_eq!(hops[0].zone, "Router / LAN");
        assert_eq!(hops[0].address, "192.168.1.1");
        assert_eq!(hops[2].address, "1.1.1.1");
        let (zone, _) = diagnose_route(&hops);
        assert_eq!(zone, "Clean");
    }

    #[test]
    fn media_extension_filter_blocks_executables() {
        assert!(is_allowed_media_extension(Path::new("clip.mp4")));
        assert!(is_allowed_media_extension(Path::new("capture.mkv")));
        assert!(!is_allowed_media_extension(Path::new("game.exe")));
        assert!(!is_allowed_media_extension(Path::new("config.dll")));
    }
}
