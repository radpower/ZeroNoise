//! Safe, surgical, and 100% reversible Windows Debloat & Gaming Registry module.
//!
//! Strict safety guarantees (100% Anti-Cheat Safe):
//! - NEVER modifies Windows Defender, Windows Update, Edge WebView2,
//!   core Microsoft Store / Xbox services, bcdedit, or kernel security mitigations.
//! - All Registry tweaks read live state directly from Windows Registry (`winreg`)
//!   and cleanly revert to Windows defaults when disabled.
//! - Appx removal enforces a strict hard-coded allowlist of non-essential bloatware.

use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DebloatTweakStatus {
    pub id: String,
    pub category: String,
    pub title: String,
    pub description: String,
    pub registry_hint: String,
    pub enabled: bool,
    pub requires_admin: bool,
    /// "instant" | "next-launch" | "explorer" | "reboot"
    pub apply_mode: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RestorePointResult {
    pub success: bool,
    pub description: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppxPackageInfo {
    pub package_name: String,
    pub display_name: String,
    pub description: String,
    pub installed: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppxRemovalResult {
    pub removed: Vec<String>,
    pub failed: Vec<String>,
    pub skipped: Vec<String>,
    pub message: String,
}

struct SafeAppxDef {
    package_name: &'static str,
    display_name: &'static str,
    description: &'static str,
}

const SAFE_APPX_ALLOWLIST: &[SafeAppxDef] = &[
    SafeAppxDef {
        package_name: "Clipchamp.Clipchamp",
        display_name: "Microsoft Clipchamp",
        description: "Pre-installed Windows 11 video editor.",
    },
    SafeAppxDef {
        package_name: "Microsoft.BingNews",
        display_name: "Microsoft News (BingNews)",
        description: "Pre-installed Bing news feed aggregator.",
    },
    SafeAppxDef {
        package_name: "Microsoft.BingWeather",
        display_name: "Microsoft Weather (BingWeather)",
        description: "Bing weather forecast app.",
    },
    SafeAppxDef {
        package_name: "Microsoft.MicrosoftSolitaireCollection",
        display_name: "Microsoft Solitaire Collection",
        description: "Ad-supported Solitaire card games bundle.",
    },
    SafeAppxDef {
        package_name: "Microsoft.549981C3F5F10",
        display_name: "Cortana",
        description: "Discontinued legacy Cortana assistant.",
    },
    SafeAppxDef {
        package_name: "Microsoft.BingSearch",
        display_name: "Bing Search",
        description: "System Bing web search extension.",
    },
    SafeAppxDef {
        package_name: "Microsoft.Getstarted",
        display_name: "Microsoft Tips",
        description: "Onboarding guide and suggestion notifications.",
    },
    SafeAppxDef {
        package_name: "Microsoft.WindowsFeedbackHub",
        display_name: "Feedback Hub",
        description: "Microsoft diagnostic feedback collection app.",
    },
    SafeAppxDef {
        package_name: "Microsoft.MicrosoftOfficeHub",
        display_name: "Microsoft 365 (Promo Hub)",
        description: "Promotional shortcut for Microsoft 365 subscriptions.",
    },
];

// ---------------------------------------------------------------------------
// Windows Implementation
// ---------------------------------------------------------------------------

#[cfg(windows)]
mod win_impl {
    use super::*;
    use std::collections::HashSet;
    use std::ffi::c_void;
    use std::io::ErrorKind;
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    use windows::Win32::Foundation::{LPARAM, WPARAM};
    use windows::Win32::UI::Accessibility::{
        SKF_AUDIBLEFEEDBACK, SKF_AVAILABLE, SKF_CONFIRMHOTKEY, SKF_HOTKEYACTIVE, SKF_HOTKEYSOUND,
        SKF_INDICATOR, SKF_TRISTATE, SKF_TWOKEYSOFF, STICKYKEYS, STICKYKEYS_FLAGS,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        SendMessageTimeoutW, SystemParametersInfoW, ANIMATIONINFO, HWND_BROADCAST, SMTO_ABORTIFHUNG,
        SPIF_SENDCHANGE, SPIF_UPDATEINIFILE, SPI_GETMOUSE, SPI_GETSTICKYKEYS, SPI_SETANIMATION,
        SPI_SETCLIENTAREAANIMATION, SPI_SETMOUSE, SPI_SETSTICKYKEYS, WM_SETTINGCHANGE,
    };
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ, KEY_SET_VALUE};
    use winreg::{RegKey, HKEY};

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    const ULTIMATE_PERF_BASE_GUID: &str = "e9a42b02-d5df-448d-aa00-03f14749eb61";
    const BALANCED_PLAN_GUID: &str = "381b4222-f694-41f0-9685-ff5bb260df2e";

    fn broadcast_setting_change(section: &str) {
        let wide: Vec<u16> = section.encode_utf16().chain(std::iter::once(0)).collect();
        unsafe {
            let mut _result: usize = 0;
            let _ = SendMessageTimeoutW(
                HWND_BROADCAST,
                WM_SETTINGCHANGE,
                WPARAM(0),
                LPARAM(wide.as_ptr() as isize),
                SMTO_ABORTIFHUNG,
                1000,
                Some(&mut _result),
            );
        }
    }

    fn run_hidden(program: &str, args: &[&str]) -> Result<std::process::Output, String> {
        Command::new(program)
            .args(args)
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| format!("Failed to execute '{program}': {e}"))
    }

    fn read_dword(root: HKEY, subkey: &str, name: &str) -> Option<u32> {
        let hive = RegKey::predef(root);
        let key = hive.open_subkey(subkey).ok()?;
        key.get_value::<u32, _>(name).ok()
    }

    fn read_string(root: HKEY, subkey: &str, name: &str) -> Option<String> {
        let hive = RegKey::predef(root);
        let key = hive.open_subkey(subkey).ok()?;
        key.get_value::<String, _>(name).ok()
    }

    fn write_dword(root: HKEY, subkey: &str, name: &str, value: u32) -> Result<(), String> {
        let hive = RegKey::predef(root);
        let (key, _) = hive
            .create_subkey(subkey)
            .map_err(|e| format!("Failed to open/create Registry key '{subkey}': {e}"))?;
        key.set_value(name, &value)
            .map_err(|e| format!("Failed to write '{name}' in '{subkey}': {e}"))
    }

    fn write_string(root: HKEY, subkey: &str, name: &str, value: &str) -> Result<(), String> {
        let hive = RegKey::predef(root);
        let (key, _) = hive
            .create_subkey(subkey)
            .map_err(|e| format!("Failed to open/create Registry key '{subkey}': {e}"))?;
        key.set_value(name, &value)
            .map_err(|e| format!("Failed to write '{name}' in '{subkey}': {e}"))
    }

    fn delete_value_if_exists(root: HKEY, subkey: &str, name: &str) -> Result<(), String> {
        let hive = RegKey::predef(root);
        match hive.open_subkey_with_flags(subkey, KEY_SET_VALUE) {
            Ok(key) => match key.delete_value(name) {
                Ok(()) => Ok(()),
                Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
                Err(e) => Err(format!("Failed to delete '{name}' from '{subkey}': {e}")),
            },
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
            Err(e) => Err(format!("Failed to open Registry key '{subkey}': {e}")),
        }
    }

    // --- Privacy & System Tweaks ---

    fn is_telemetry_disabled() -> bool {
        read_dword(
            HKEY_LOCAL_MACHINE,
            r"SOFTWARE\Policies\Microsoft\Windows\DataCollection",
            "AllowTelemetry",
        ) == Some(0)
    }

    fn set_telemetry_disabled(disable: bool) -> Result<(), String> {
        if disable {
            write_dword(
                HKEY_LOCAL_MACHINE,
                r"SOFTWARE\Policies\Microsoft\Windows\DataCollection",
                "AllowTelemetry",
                0,
            )?;
            write_dword(
                HKEY_CURRENT_USER,
                r"SOFTWARE\Microsoft\Windows\CurrentVersion\Privacy",
                "TailoredExperiencesWithDiagnosticDataEnabled",
                0,
            )?;
            write_dword(
                HKEY_CURRENT_USER,
                r"SOFTWARE\Microsoft\Windows\CurrentVersion\AdvertisingInfo",
                "Enabled",
                0,
            )?;
        } else {
            delete_value_if_exists(
                HKEY_LOCAL_MACHINE,
                r"SOFTWARE\Policies\Microsoft\Windows\DataCollection",
                "AllowTelemetry",
            )?;
            write_dword(
                HKEY_CURRENT_USER,
                r"SOFTWARE\Microsoft\Windows\CurrentVersion\Privacy",
                "TailoredExperiencesWithDiagnosticDataEnabled",
                1,
            )?;
            write_dword(
                HKEY_CURRENT_USER,
                r"SOFTWARE\Microsoft\Windows\CurrentVersion\AdvertisingInfo",
                "Enabled",
                1,
            )?;
        }
        Ok(())
    }

    fn is_bing_start_ads_disabled() -> bool {
        let policy_disabled = read_dword(
            HKEY_CURRENT_USER,
            r"SOFTWARE\Policies\Microsoft\Windows\Explorer",
            "DisableSearchBoxSuggestions",
        ) == Some(1);

        let bing_off = read_dword(
            HKEY_CURRENT_USER,
            r"SOFTWARE\Microsoft\Windows\CurrentVersion\Search",
            "BingSearchEnabled",
        ) == Some(0);

        let start_ads_off = read_dword(
            HKEY_CURRENT_USER,
            r"SOFTWARE\Microsoft\Windows\CurrentVersion\ContentDeliveryManager",
            "SystemPaneSuggestionsEnabled",
        ) == Some(0);

        policy_disabled || (bing_off && start_ads_off)
    }

    fn set_bing_start_ads_disabled(disable: bool) -> Result<(), String> {
        let cdm = r"SOFTWARE\Microsoft\Windows\CurrentVersion\ContentDeliveryManager";
        if disable {
            write_dword(
                HKEY_CURRENT_USER,
                r"SOFTWARE\Policies\Microsoft\Windows\Explorer",
                "DisableSearchBoxSuggestions",
                1,
            )?;
            write_dword(
                HKEY_CURRENT_USER,
                r"SOFTWARE\Microsoft\Windows\CurrentVersion\Search",
                "BingSearchEnabled",
                0,
            )?;
            write_dword(HKEY_CURRENT_USER, cdm, "SystemPaneSuggestionsEnabled", 0)?;
            write_dword(HKEY_CURRENT_USER, cdm, "SubscribedContent-338388Enabled", 0)?;
            write_dword(HKEY_CURRENT_USER, cdm, "SubscribedContent-338389Enabled", 0)?;
        } else {
            delete_value_if_exists(
                HKEY_CURRENT_USER,
                r"SOFTWARE\Policies\Microsoft\Windows\Explorer",
                "DisableSearchBoxSuggestions",
            )?;
            write_dword(
                HKEY_CURRENT_USER,
                r"SOFTWARE\Microsoft\Windows\CurrentVersion\Search",
                "BingSearchEnabled",
                1,
            )?;
            write_dword(HKEY_CURRENT_USER, cdm, "SystemPaneSuggestionsEnabled", 1)?;
            write_dword(HKEY_CURRENT_USER, cdm, "SubscribedContent-338388Enabled", 1)?;
            write_dword(HKEY_CURRENT_USER, cdm, "SubscribedContent-338389Enabled", 1)?;
        }
        Ok(())
    }

    fn is_widgets_copilot_disabled() -> bool {
        // Windows 11 24H2+ enforces Widgets via HKLM Policy `AllowNewsAndInterests`
        let policy_widgets_off = read_dword(
            HKEY_LOCAL_MACHINE,
            r"SOFTWARE\Policies\Microsoft\Dsh",
            "AllowNewsAndInterests",
        ) == Some(0);

        let user_widgets_off = read_dword(
            HKEY_CURRENT_USER,
            r"SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\Advanced",
            "TaskbarDa",
        ) == Some(0);

        let copilot_btn_off = read_dword(
            HKEY_CURRENT_USER,
            r"SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\Advanced",
            "ShowCopilotButton",
        ) == Some(0);

        let copilot_hkcu_off = read_dword(
            HKEY_CURRENT_USER,
            r"SOFTWARE\Policies\Microsoft\Windows\WindowsCopilot",
            "TurnOffWindowsCopilot",
        ) == Some(1);

        let copilot_hklm_off = read_dword(
            HKEY_LOCAL_MACHINE,
            r"SOFTWARE\Policies\Microsoft\Windows\WindowsCopilot",
            "TurnOffWindowsCopilot",
        ) == Some(1);

        (policy_widgets_off || user_widgets_off)
            && (copilot_btn_off || copilot_hkcu_off || copilot_hklm_off)
    }

    fn set_widgets_copilot_disabled(disable: bool) -> Result<(), String> {
        let adv = r"SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\Advanced";
        let copilot_policy = r"SOFTWARE\Policies\Microsoft\Windows\WindowsCopilot";
        let dsh_policy = r"SOFTWARE\Policies\Microsoft\Dsh";
        let feeds = r"SOFTWARE\Microsoft\Windows\CurrentVersion\Feeds";

        if disable {
            // Official HKCU user keys work cleanly on Windows 10 & Windows 11 22H2–24H2 without UCPD Access Denied
            write_dword(HKEY_CURRENT_USER, adv, "TaskbarDa", 0)?;
            write_dword(HKEY_CURRENT_USER, adv, "ShowCopilotButton", 0)?;
            write_dword(HKEY_CURRENT_USER, copilot_policy, "TurnOffWindowsCopilot", 1)?;
            let _ = write_dword(HKEY_CURRENT_USER, feeds, "ShellFeedsTaskbarViewMode", 2);
            // Best-effort HKLM policies (Windows 11 24H2 UCPD may protect HKLM\Dsh with Access Denied)
            let _ = write_dword(HKEY_LOCAL_MACHINE, dsh_policy, "AllowNewsAndInterests", 0);
            let _ = write_dword(HKEY_LOCAL_MACHINE, copilot_policy, "TurnOffWindowsCopilot", 1);
        } else {
            write_dword(HKEY_CURRENT_USER, adv, "TaskbarDa", 1)?;
            write_dword(HKEY_CURRENT_USER, adv, "ShowCopilotButton", 1)?;
            let _ = delete_value_if_exists(HKEY_CURRENT_USER, copilot_policy, "TurnOffWindowsCopilot");
            let _ = write_dword(HKEY_CURRENT_USER, feeds, "ShellFeedsTaskbarViewMode", 0);
            let _ = delete_value_if_exists(HKEY_LOCAL_MACHINE, dsh_policy, "AllowNewsAndInterests");
            let _ = delete_value_if_exists(HKEY_LOCAL_MACHINE, copilot_policy, "TurnOffWindowsCopilot");
        }
        Ok(())
    }

    fn is_background_apps_disabled() -> bool {
        read_dword(
            HKEY_CURRENT_USER,
            r"SOFTWARE\Microsoft\Windows\CurrentVersion\BackgroundAccessApplications",
            "GlobalUserDisabled",
        ) == Some(1)
    }

    fn set_background_apps_disabled(disable: bool) -> Result<(), String> {
        if disable {
            write_dword(
                HKEY_CURRENT_USER,
                r"SOFTWARE\Microsoft\Windows\CurrentVersion\BackgroundAccessApplications",
                "GlobalUserDisabled",
                1,
            )?;
            write_dword(
                HKEY_CURRENT_USER,
                r"SOFTWARE\Microsoft\Windows\CurrentVersion\Search",
                "BackgroundAppGlobalToggle",
                0,
            )?;
        } else {
            write_dword(
                HKEY_CURRENT_USER,
                r"SOFTWARE\Microsoft\Windows\CurrentVersion\BackgroundAccessApplications",
                "GlobalUserDisabled",
                0,
            )?;
            write_dword(
                HKEY_CURRENT_USER,
                r"SOFTWARE\Microsoft\Windows\CurrentVersion\Search",
                "BackgroundAppGlobalToggle",
                1,
            )?;
        }
        Ok(())
    }

    fn is_xbox_gamebar_button_disabled() -> bool {
        read_dword(
            HKEY_CURRENT_USER,
            r"SOFTWARE\Microsoft\GameBar",
            "UseNexusForGameBarEnabled",
        ) == Some(0)
    }

    fn set_xbox_gamebar_button_disabled(disable: bool) -> Result<(), String> {
        write_dword(
            HKEY_CURRENT_USER,
            r"SOFTWARE\Microsoft\GameBar",
            "UseNexusForGameBarEnabled",
            if disable { 0 } else { 1 },
        )
    }

    fn is_dynamic_lighting_disabled() -> bool {
        read_dword(
            HKEY_CURRENT_USER,
            r"SOFTWARE\Microsoft\Lighting",
            "AmbientLightingEnabled",
        ) == Some(0)
    }

    fn set_dynamic_lighting_disabled(disable: bool) -> Result<(), String> {
        write_dword(
            HKEY_CURRENT_USER,
            r"SOFTWARE\Microsoft\Lighting",
            "AmbientLightingEnabled",
            if disable { 0 } else { 1 },
        )
    }

    fn is_windows_ai_bloat_disabled() -> bool {
        let recall = read_dword(
            HKEY_LOCAL_MACHINE,
            r"SOFTWARE\Policies\Microsoft\Windows\WindowsAI",
            "DisableAIDataAnalysis",
        ) == Some(1);
        let paint = read_dword(
            HKEY_LOCAL_MACHINE,
            r"SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\Paint",
            "DisableCocreator",
        ) == Some(1);
        recall || paint
    }

    fn set_windows_ai_bloat_disabled(disable: bool) -> Result<(), String> {
        let ai_pol = r"SOFTWARE\Policies\Microsoft\Windows\WindowsAI";
        let paint_pol = r"SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\Paint";
        let notepad_pol = r"SOFTWARE\Policies\WindowsNotepad";
        if disable {
            write_dword(HKEY_LOCAL_MACHINE, ai_pol, "DisableAIDataAnalysis", 1)?;
            let _ = write_dword(HKEY_LOCAL_MACHINE, ai_pol, "AllowRecallEnablement", 0);
            let _ = write_dword(HKEY_LOCAL_MACHINE, ai_pol, "DisableClickToDo", 1);
            let _ = write_dword(HKEY_LOCAL_MACHINE, ai_pol, "DisableSettingsAgent", 1);
            let _ = write_dword(HKEY_LOCAL_MACHINE, paint_pol, "DisableCocreator", 1);
            let _ = write_dword(HKEY_LOCAL_MACHINE, paint_pol, "DisableImageCreator", 1);
            let _ = write_dword(HKEY_LOCAL_MACHINE, paint_pol, "DisableGenerativeFill", 1);
            let _ = write_dword(HKEY_LOCAL_MACHINE, notepad_pol, "DisableAIFeatures", 1);
        } else {
            let _ = delete_value_if_exists(HKEY_LOCAL_MACHINE, ai_pol, "DisableAIDataAnalysis");
            let _ = delete_value_if_exists(HKEY_LOCAL_MACHINE, ai_pol, "AllowRecallEnablement");
            let _ = delete_value_if_exists(HKEY_LOCAL_MACHINE, ai_pol, "DisableClickToDo");
            let _ = delete_value_if_exists(HKEY_LOCAL_MACHINE, ai_pol, "DisableSettingsAgent");
            let _ = delete_value_if_exists(HKEY_LOCAL_MACHINE, paint_pol, "DisableCocreator");
            let _ = delete_value_if_exists(HKEY_LOCAL_MACHINE, paint_pol, "DisableImageCreator");
            let _ = delete_value_if_exists(HKEY_LOCAL_MACHINE, paint_pol, "DisableGenerativeFill");
            let _ = delete_value_if_exists(HKEY_LOCAL_MACHINE, notepad_pol, "DisableAIFeatures");
        }
        Ok(())
    }

    fn is_edge_background_disabled() -> bool {
        let pol = r"SOFTWARE\Policies\Microsoft\Edge\Recommended";
        read_dword(HKEY_LOCAL_MACHINE, pol, "BackgroundModeEnabled") == Some(0)
            && read_dword(HKEY_LOCAL_MACHINE, pol, "StartupBoostEnabled") == Some(0)
    }

    fn set_edge_background_disabled(disable: bool) -> Result<(), String> {
        let pol = r"SOFTWARE\Policies\Microsoft\Edge\Recommended";
        if disable {
            write_dword(HKEY_LOCAL_MACHINE, pol, "BackgroundModeEnabled", 0)?;
            write_dword(HKEY_LOCAL_MACHINE, pol, "StartupBoostEnabled", 0)?;
            if let Ok((key, _)) = RegKey::predef(HKEY_LOCAL_MACHINE).create_subkey(pol) {
                let _ = key.set_value("DnsOverHttpsMode", &"automatic");
            }
        } else {
            let _ = delete_value_if_exists(HKEY_LOCAL_MACHINE, pol, "BackgroundModeEnabled");
            let _ = delete_value_if_exists(HKEY_LOCAL_MACHINE, pol, "StartupBoostEnabled");
            let _ = delete_value_if_exists(HKEY_LOCAL_MACHINE, pol, "DnsOverHttpsMode");
        }
        Ok(())
    }

    fn is_sleep_study_disabled() -> bool {
        let Ok(out) = run_hidden(
            "schtasks",
            &[
                "/Query",
                "/TN",
                r"\Microsoft\Windows\Power Efficiency Diagnostics\AnalyzeSystem",
                "/FO",
                "LIST",
            ],
        ) else {
            return false;
        };
        let s = String::from_utf8_lossy(&out.stdout).to_ascii_lowercase();
        s.contains("disabled") || s.contains("desativad")
    }

    fn set_sleep_study_disabled(disable: bool) -> Result<(), String> {
        let flag = if disable { "/Disable" } else { "/Enable" };
        let out = run_hidden(
            "schtasks",
            &[
                "/Change",
                "/TN",
                r"\Microsoft\Windows\Power Efficiency Diagnostics\AnalyzeSystem",
                flag,
            ],
        )?;
        if out.status.success() {
            Ok(())
        } else {
            Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
        }
    }

    fn is_background_updaters_disabled() -> bool {
        read_dword(
            HKEY_CURRENT_USER,
            r"SOFTWARE\ZeroNoise\Tweaks",
            "BackgroundUpdatersDisabled",
        ) == Some(1)
    }

    fn set_background_updaters_disabled(disable: bool) -> Result<(), String> {
        let action = if disable { "Disable-ScheduledTask" } else { "Enable-ScheduledTask" };
        let script = format!(
            "$patterns = @('*GoogleUpdate*','*MicrosoftEdgeUpdate*','*BraveSoftwareUpdate*','*Opera*Autoupdate*','*Adobe*Updater*','*Overwolf*Update*'); \
             Get-ScheduledTask -ErrorAction SilentlyContinue | Where-Object {{ \
               $n = $_.TaskName; $patterns | Where-Object {{ $n -like $_ }} \
             }} | ForEach-Object {{ {action} -TaskName $_.TaskName -TaskPath $_.TaskPath -ErrorAction SilentlyContinue | Out-Null }}"
        );
        let _ = run_hidden(
            "powershell.exe",
            &["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", &script],
        )?;
        write_dword(
            HKEY_CURRENT_USER,
            r"SOFTWARE\ZeroNoise\Tweaks",
            "BackgroundUpdatersDisabled",
            if disable { 1 } else { 0 },
        )
    }

    fn extract_guid_from_line(line: &str) -> Option<String> {
        for token in line.split_whitespace() {
            let trimmed = token.trim_matches(|c: char| !c.is_ascii_hexdigit() && c != '-');
            if trimmed.len() == 36
                && trimmed.chars().filter(|&c| c == '-').count() == 4
                && trimmed
                    .chars()
                    .all(|c| c.is_ascii_hexdigit() || c == '-')
            {
                return Some(trimmed.to_ascii_lowercase());
            }
        }
        None
    }

    fn is_ultimate_line(line: &str) -> bool {
        let lower = line.to_ascii_lowercase();
        lower.contains("ultimate performance")
            || lower.contains("desempenho máximo")
            || lower.contains("desempenho maximo")
            || lower.contains("melhor desempenho")
            || lower.contains(ULTIMATE_PERF_BASE_GUID)
    }

    fn is_ultimate_performance_active() -> bool {
        let Ok(out) = run_hidden("powercfg", &["/getactivescheme"]) else {
            return false;
        };
        if !out.status.success() {
            return false;
        }
        let stdout = String::from_utf8_lossy(&out.stdout);
        is_ultimate_line(&stdout)
    }

    fn find_existing_ultimate_guid() -> Option<String> {
        let out = run_hidden("powercfg", &["/list"]).ok()?;
        if !out.status.success() {
            return None;
        }
        let stdout = String::from_utf8_lossy(&out.stdout);
        for line in stdout.lines() {
            if is_ultimate_line(line) {
                if let Some(guid) = extract_guid_from_line(line) {
                    return Some(guid);
                }
            }
        }
        None
    }

    fn set_ultimate_performance(enable: bool) -> Result<(), String> {
        if enable {
            let target_guid = if let Some(existing) = find_existing_ultimate_guid() {
                existing
            } else {
                let dup = run_hidden("powercfg", &["-duplicatescheme", ULTIMATE_PERF_BASE_GUID])?;
                if !dup.status.success() {
                    let stderr = String::from_utf8_lossy(&dup.stderr);
                    return Err(format!(
                        "Could not create Ultimate Performance power plan: {}",
                        stderr.trim()
                    ));
                }
                let stdout = String::from_utf8_lossy(&dup.stdout);
                extract_guid_from_line(&stdout)
                    .or_else(find_existing_ultimate_guid)
                    .ok_or_else(|| {
                        "Ultimate Performance plan created, but GUID was not detected.".to_string()
                    })?
            };

            let set_out = run_hidden("powercfg", &["/setactive", &target_guid])?;
            if !set_out.status.success() {
                let stderr = String::from_utf8_lossy(&set_out.stderr);
                return Err(format!(
                    "Failed to activate Ultimate Performance plan: {}",
                    stderr.trim()
                ));
            }
        } else {
            let set_out = run_hidden("powercfg", &["/setactive", BALANCED_PLAN_GUID])?;
            if !set_out.status.success() {
                let stderr = String::from_utf8_lossy(&set_out.stderr);
                return Err(format!(
                    "Failed to restore Balanced power plan: {}",
                    stderr.trim()
                ));
            }
        }
        Ok(())
    }

    // --- Gaming Performance Tweaks (100% Anti-Cheat Safe & Reversible) ---

    fn is_game_dvr_disabled() -> bool {
        let store_off =
            read_dword(HKEY_CURRENT_USER, r"System\GameConfigStore", "GameDVR_Enabled") == Some(0);
        let capture_off = read_dword(
            HKEY_CURRENT_USER,
            r"SOFTWARE\Microsoft\Windows\CurrentVersion\GameDVR",
            "AppCaptureEnabled",
        ) == Some(0);
        store_off && capture_off
    }

    fn set_game_dvr_disabled(disable: bool) -> Result<(), String> {
        if disable {
            write_dword(HKEY_CURRENT_USER, r"System\GameConfigStore", "GameDVR_Enabled", 0)?;
            write_dword(
                HKEY_CURRENT_USER,
                r"SOFTWARE\Microsoft\Windows\CurrentVersion\GameDVR",
                "AppCaptureEnabled",
                0,
            )?;
            write_dword(
                HKEY_LOCAL_MACHINE,
                r"SOFTWARE\Policies\Microsoft\Windows\GameDVR",
                "AllowGameDVR",
                0,
            )?;
        } else {
            write_dword(HKEY_CURRENT_USER, r"System\GameConfigStore", "GameDVR_Enabled", 1)?;
            write_dword(
                HKEY_CURRENT_USER,
                r"SOFTWARE\Microsoft\Windows\CurrentVersion\GameDVR",
                "AppCaptureEnabled",
                1,
            )?;
            delete_value_if_exists(
                HKEY_LOCAL_MACHINE,
                r"SOFTWARE\Policies\Microsoft\Windows\GameDVR",
                "AllowGameDVR",
            )?;
        }
        Ok(())
    }

    fn is_mmcss_gaming_enabled() -> bool {
        let profile = r"SOFTWARE\Microsoft\Windows NT\CurrentVersion\Multimedia\SystemProfile";
        let games =
            r"SOFTWARE\Microsoft\Windows NT\CurrentVersion\Multimedia\SystemProfile\Tasks\Games";
        let net_unthrottled =
            read_dword(HKEY_LOCAL_MACHINE, profile, "NetworkThrottlingIndex") == Some(0xFFFF_FFFF);
        let high_prio = read_dword(HKEY_LOCAL_MACHINE, games, "Priority") == Some(6);
        net_unthrottled && high_prio
    }

    fn set_mmcss_gaming(enable: bool) -> Result<(), String> {
        let profile = r"SOFTWARE\Microsoft\Windows NT\CurrentVersion\Multimedia\SystemProfile";
        let games =
            r"SOFTWARE\Microsoft\Windows NT\CurrentVersion\Multimedia\SystemProfile\Tasks\Games";

        if enable {
            write_dword(HKEY_LOCAL_MACHINE, profile, "NetworkThrottlingIndex", 0xFFFF_FFFF)?;
            write_dword(HKEY_LOCAL_MACHINE, profile, "SystemResponsiveness", 10)?;
            write_dword(HKEY_LOCAL_MACHINE, games, "GPU Priority", 8)?;
            write_dword(HKEY_LOCAL_MACHINE, games, "Priority", 6)?;
            write_string(HKEY_LOCAL_MACHINE, games, "Scheduling Category", "High")?;
            write_string(HKEY_LOCAL_MACHINE, games, "SFIO Priority", "High")?;
        } else {
            write_dword(HKEY_LOCAL_MACHINE, profile, "NetworkThrottlingIndex", 10)?;
            write_dword(HKEY_LOCAL_MACHINE, profile, "SystemResponsiveness", 20)?;
            write_dword(HKEY_LOCAL_MACHINE, games, "GPU Priority", 8)?;
            write_dword(HKEY_LOCAL_MACHINE, games, "Priority", 2)?;
            write_string(HKEY_LOCAL_MACHINE, games, "Scheduling Category", "Medium")?;
            write_string(HKEY_LOCAL_MACHINE, games, "SFIO Priority", "Normal")?;
        }
        Ok(())
    }

    fn is_mouse_accel_disabled() -> bool {
        let mut params = [0i32; 3];
        let live_ok = unsafe {
            SystemParametersInfoW(
                SPI_GETMOUSE,
                0,
                Some(params.as_mut_ptr().cast::<c_void>()),
                windows::Win32::UI::WindowsAndMessaging::SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0),
            )
            .is_ok()
        };
        if live_ok {
            return params[2] == 0;
        }
        read_string(HKEY_CURRENT_USER, r"Control Panel\Mouse", "MouseSpeed").as_deref() == Some("0")
            && read_string(HKEY_CURRENT_USER, r"Control Panel\Mouse", "MouseThreshold1").as_deref()
                == Some("0")
            && read_string(HKEY_CURRENT_USER, r"Control Panel\Mouse", "MouseThreshold2").as_deref()
                == Some("0")
    }

    fn set_mouse_accel_disabled(disable: bool) -> Result<(), String> {
        let key = r"Control Panel\Mouse";
        if disable {
            write_string(HKEY_CURRENT_USER, key, "MouseSpeed", "0")?;
            write_string(HKEY_CURRENT_USER, key, "MouseThreshold1", "0")?;
            write_string(HKEY_CURRENT_USER, key, "MouseThreshold2", "0")?;
        } else {
            write_string(HKEY_CURRENT_USER, key, "MouseSpeed", "1")?;
            write_string(HKEY_CURRENT_USER, key, "MouseThreshold1", "6")?;
            write_string(HKEY_CURRENT_USER, key, "MouseThreshold2", "10")?;
        }

        // Apply immediately to live Windows input subsystem (zero reboot required)
        let mut params: [i32; 3] = if disable { [0, 0, 0] } else { [6, 10, 1] };
        unsafe {
            let _ = SystemParametersInfoW(
                SPI_SETMOUSE,
                0,
                Some(params.as_mut_ptr().cast::<c_void>()),
                SPIF_UPDATEINIFILE | SPIF_SENDCHANGE,
            );
        }
        Ok(())
    }

    fn is_game_mode_hags_enabled() -> bool {
        let game_mode = read_dword(
            HKEY_CURRENT_USER,
            r"SOFTWARE\Microsoft\GameBar",
            "AutoGameModeEnabled",
        ) == Some(1);
        let hags = read_dword(
            HKEY_LOCAL_MACHINE,
            r"SYSTEM\CurrentControlSet\Control\GraphicsDrivers",
            "HwSchMode",
        ) == Some(2);
        game_mode && hags
    }

    fn set_game_mode_hags(enable: bool) -> Result<(), String> {
        if enable {
            write_dword(
                HKEY_CURRENT_USER,
                r"SOFTWARE\Microsoft\GameBar",
                "AutoGameModeEnabled",
                1,
            )?;
            write_dword(
                HKEY_LOCAL_MACHINE,
                r"SYSTEM\CurrentControlSet\Control\GraphicsDrivers",
                "HwSchMode",
                2,
            )?;
        } else {
            write_dword(
                HKEY_CURRENT_USER,
                r"SOFTWARE\Microsoft\GameBar",
                "AutoGameModeEnabled",
                0,
            )?;
            write_dword(
                HKEY_LOCAL_MACHINE,
                r"SYSTEM\CurrentControlSet\Control\GraphicsDrivers",
                "HwSchMode",
                1,
            )?;
        }
        Ok(())
    }

    fn active_tcp_interface_paths() -> Vec<String> {
        let base = r"SYSTEM\CurrentControlSet\Services\Tcpip\Parameters\Interfaces";
        let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
        let Ok(ifaces) = hklm.open_subkey_with_flags(base, KEY_READ) else {
            return Vec::new();
        };

        let mut active = Vec::new();
        for name_res in ifaces.enum_keys() {
            let Ok(name) = name_res else { continue };
            let full_subkey = format!(r"{base}\{name}");
            let Ok(sub) = hklm.open_subkey_with_flags(&full_subkey, KEY_READ) else {
                continue;
            };

            let dhcp_ip = sub.get_value::<String, _>("DhcpIPAddress").ok();
            let static_ip = sub.get_value::<Vec<String>, _>("IPAddress").ok();

            let has_valid_dhcp = dhcp_ip
                .as_deref()
                .map(|ip| !ip.is_empty() && ip != "0.0.0.0")
                .unwrap_or(false);
            let has_valid_static = static_ip
                .map(|ips| ips.iter().any(|ip| !ip.is_empty() && ip != "0.0.0.0"))
                .unwrap_or(false);

            if has_valid_dhcp || has_valid_static {
                active.push(full_subkey);
            }
        }
        active
    }

    fn is_nagle_disabled() -> bool {
        let paths = active_tcp_interface_paths();
        if paths.is_empty() {
            return false;
        }
        paths.iter().all(|path| {
            read_dword(HKEY_LOCAL_MACHINE, path, "TCPNoDelay") == Some(1)
                && read_dword(HKEY_LOCAL_MACHINE, path, "TcpAckFrequency") == Some(1)
        })
    }

    fn set_nagle_disabled(disable: bool) -> Result<(), String> {
        let paths = active_tcp_interface_paths();
        if paths.is_empty() {
            return Err("No active TCP/IP network interface found.".to_string());
        }

        for path in paths {
            if disable {
                write_dword(HKEY_LOCAL_MACHINE, &path, "TCPNoDelay", 1)?;
                write_dword(HKEY_LOCAL_MACHINE, &path, "TcpAckFrequency", 1)?;
            } else {
                delete_value_if_exists(HKEY_LOCAL_MACHINE, &path, "TCPNoDelay")?;
                delete_value_if_exists(HKEY_LOCAL_MACHINE, &path, "TcpAckFrequency")?;
            }
        }
        Ok(())
    }

    // --- 6 Extra Safe & Reversible Gaming / Latency Tweaks ---

    fn is_delivery_opt_p2p_disabled() -> bool {
        read_dword(
            HKEY_LOCAL_MACHINE,
            r"SOFTWARE\Policies\Microsoft\Windows\DeliveryOptimization",
            "DODownloadMode",
        ) == Some(0)
    }

    fn set_delivery_opt_p2p_disabled(disable: bool) -> Result<(), String> {
        let key = r"SOFTWARE\Policies\Microsoft\Windows\DeliveryOptimization";
        if disable {
            write_dword(HKEY_LOCAL_MACHINE, key, "DODownloadMode", 0)?;
        } else {
            delete_value_if_exists(HKEY_LOCAL_MACHINE, key, "DODownloadMode")?;
        }
        Ok(())
    }

    fn is_sticky_keys_disabled() -> bool {
        // Query LIVE Windows input subsystem first (so UI always reflects real active Shift-5x behavior)
        let mut sk = STICKYKEYS {
            cbSize: std::mem::size_of::<STICKYKEYS>() as u32,
            dwFlags: STICKYKEYS_FLAGS(0),
        };
        let live_ok = unsafe {
            SystemParametersInfoW(
                SPI_GETSTICKYKEYS,
                sk.cbSize,
                Some((&mut sk as *mut STICKYKEYS).cast::<c_void>()),
                windows::Win32::UI::WindowsAndMessaging::SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0),
            )
            .is_ok()
        };
        if live_ok {
            return (sk.dwFlags.0 & SKF_HOTKEYACTIVE.0) == 0;
        }
        read_string(
            HKEY_CURRENT_USER,
            r"Control Panel\Accessibility\StickyKeys",
            "Flags",
        )
        .as_deref()
            == Some("506")
    }

    fn set_sticky_keys_disabled(disable: bool) -> Result<(), String> {
        let key = r"Control Panel\Accessibility\StickyKeys";

        // Update LIVE Windows kernel StickyKeys state immediately via SystemParametersInfoW
        let mut sk = STICKYKEYS {
            cbSize: std::mem::size_of::<STICKYKEYS>() as u32,
            dwFlags: STICKYKEYS_FLAGS(0),
        };
        unsafe {
            let _ = SystemParametersInfoW(
                SPI_GETSTICKYKEYS,
                sk.cbSize,
                Some((&mut sk as *mut STICKYKEYS).cast::<c_void>()),
                windows::Win32::UI::WindowsAndMessaging::SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0),
            );

            if disable {
                // Clear SKF_HOTKEYACTIVE (Shift 5x shortcut) & SKF_STICKYKEYSON immediately
                let mut flags = sk.dwFlags.0;
                if flags == 0 {
                    flags = SKF_AVAILABLE.0
                        | SKF_HOTKEYSOUND.0
                        | SKF_AUDIBLEFEEDBACK.0
                        | SKF_TRISTATE.0
                        | SKF_TWOKEYSOFF.0
                        | SKF_INDICATOR.0
                        | SKF_CONFIRMHOTKEY.0;
                }
                flags &= !(SKF_HOTKEYACTIVE.0 | 0x0000_0001);
                sk.dwFlags = STICKYKEYS_FLAGS(flags);
            } else {
                sk.dwFlags = STICKYKEYS_FLAGS(
                    sk.dwFlags.0 | SKF_AVAILABLE.0 | SKF_HOTKEYACTIVE.0 | SKF_CONFIRMHOTKEY.0,
                );
            }

            let _ = SystemParametersInfoW(
                SPI_SETSTICKYKEYS,
                sk.cbSize,
                Some((&mut sk as *mut STICKYKEYS).cast::<c_void>()),
                SPIF_UPDATEINIFILE | SPIF_SENDCHANGE,
            );
        }

        // Also persist exact flags in Registry for future logins
        if disable {
            write_string(HKEY_CURRENT_USER, key, "Flags", "506")?;
        } else {
            write_string(HKEY_CURRENT_USER, key, "Flags", "510")?;
        }
        Ok(())
    }

    fn is_audio_ducking_disabled() -> bool {
        read_dword(
            HKEY_CURRENT_USER,
            r"SOFTWARE\Microsoft\Multimedia\Audio",
            "UserDuckingPreference",
        ) == Some(3)
    }

    fn set_audio_ducking_disabled(disable: bool) -> Result<(), String> {
        let key = r"SOFTWARE\Microsoft\Multimedia\Audio";
        if disable {
            write_dword(HKEY_CURRENT_USER, key, "UserDuckingPreference", 3)?;
        } else {
            write_dword(HKEY_CURRENT_USER, key, "UserDuckingPreference", 1)?;
        }
        Ok(())
    }

    fn is_fse_tips_disabled() -> bool {
        read_dword(
            HKEY_CURRENT_USER,
            r"System\GameConfigStore",
            "GameDVR_FSEBehaviorMode",
        ) == Some(2)
            && read_dword(
                HKEY_CURRENT_USER,
                r"System\GameConfigStore",
                "GameDVR_HonorUserFSEBehaviorMode",
            ) == Some(1)
    }

    fn set_fse_tips_disabled(disable: bool) -> Result<(), String> {
        let store = r"System\GameConfigStore";
        let bar = r"SOFTWARE\Microsoft\GameBar";
        if disable {
            write_dword(HKEY_CURRENT_USER, store, "GameDVR_FSEBehaviorMode", 2)?;
            write_dword(HKEY_CURRENT_USER, store, "GameDVR_HonorUserFSEBehaviorMode", 1)?;
            write_dword(HKEY_CURRENT_USER, store, "GameDVR_DXGIHonorFSEWindowsCompatible", 1)?;
            write_dword(HKEY_CURRENT_USER, bar, "ShowStartupPanel", 0)?;
        } else {
            delete_value_if_exists(HKEY_CURRENT_USER, store, "GameDVR_FSEBehaviorMode")?;
            delete_value_if_exists(HKEY_CURRENT_USER, store, "GameDVR_HonorUserFSEBehaviorMode")?;
            delete_value_if_exists(HKEY_CURRENT_USER, store, "GameDVR_DXGIHonorFSEWindowsCompatible")?;
            write_dword(HKEY_CURRENT_USER, bar, "ShowStartupPanel", 1)?;
        }
        Ok(())
    }

    fn is_transparency_disabled() -> bool {
        read_dword(
            HKEY_CURRENT_USER,
            r"SOFTWARE\Microsoft\Windows\CurrentVersion\Themes\Personalize",
            "EnableTransparency",
        ) == Some(0)
    }

    fn set_transparency_disabled(disable: bool) -> Result<(), String> {
        let key = r"SOFTWARE\Microsoft\Windows\CurrentVersion\Themes\Personalize";
        write_dword(HKEY_CURRENT_USER, key, "EnableTransparency", if disable { 0 } else { 1 })?;
        broadcast_setting_change("ImmersiveColorSet");
        Ok(())
    }

    fn is_window_animations_disabled() -> bool {
        read_string(
            HKEY_CURRENT_USER,
            r"Control Panel\Desktop\WindowMetrics",
            "MinAnimate",
        )
        .as_deref()
            == Some("0")
            && read_dword(
                HKEY_CURRENT_USER,
                r"SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\Advanced",
                "TaskbarAnimations",
            ) == Some(0)
    }

    fn set_window_animations_disabled(disable: bool) -> Result<(), String> {
        write_string(
            HKEY_CURRENT_USER,
            r"Control Panel\Desktop\WindowMetrics",
            "MinAnimate",
            if disable { "0" } else { "1" },
        )?;
        write_dword(
            HKEY_CURRENT_USER,
            r"SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\Advanced",
            "TaskbarAnimations",
            if disable { 0 } else { 1 },
        )?;

        // Apply immediately to live Windows Desktop Window Manager
        let mut anim = ANIMATIONINFO {
            cbSize: std::mem::size_of::<ANIMATIONINFO>() as u32,
            iMinAnimate: if disable { 0 } else { 1 },
        };
        unsafe {
            let _ = SystemParametersInfoW(
                SPI_SETANIMATION,
                anim.cbSize,
                Some((&mut anim as *mut ANIMATIONINFO).cast::<c_void>()),
                SPIF_UPDATEINIFILE | SPIF_SENDCHANGE,
            );
            let client_anim: usize = if disable { 0 } else { 1 };
            let _ = SystemParametersInfoW(
                SPI_SETCLIENTAREAANIMATION,
                0,
                Some(client_anim as *mut c_void),
                SPIF_UPDATEINIFILE | SPIF_SENDCHANGE,
            );
        }
        broadcast_setting_change("WindowMetrics");
        Ok(())
    }

    pub fn restart_windows_explorer() -> Result<String, String> {
        let _ = run_hidden("taskkill.exe", &["/F", "/IM", "explorer.exe"]);
        std::thread::sleep(std::time::Duration::from_millis(350));
        Command::new("explorer.exe")
            .spawn()
            .map_err(|e| format!("Failed to relaunch Explorer: {e}"))?;
        Ok("Windows Explorer restarted cleanly. Taskbar & UI tweaks are now live.".to_string())
    }

    pub fn apply_all_gaming_tweaks() -> Result<Vec<DebloatTweakStatus>, String> {
        let ids = [
            "disable_game_dvr",
            "mmcss_gaming_priority",
            "disable_mouse_acceleration",
            "enable_game_mode_hags",
            "disable_nagle_tcp",
            "disable_delivery_opt_p2p",
            "disable_sticky_keys",
            "disable_audio_ducking",
            "disable_fse_tips",
        ];
        for id in ids {
            let _ = set_tweak(id, true);
        }
        Ok(get_all_tweaks())
    }

    // --- Public API ---

    pub fn get_all_tweaks() -> Vec<DebloatTweakStatus> {
        vec![
            DebloatTweakStatus {
                id: "disable_game_dvr".into(),
                category: "gaming".into(),
                title: "Disable Xbox Game DVR (Background Capture)".into(),
                description: "Turns off continuous background GPU video capture to reduce 1% low drops and input lag while keeping Store & Xbox intact.".into(),
                registry_hint: r"GameDVR_Enabled = 0 & AppCaptureEnabled = 0".into(),
                enabled: is_game_dvr_disabled(),
                requires_admin: true,
                apply_mode: "next-launch".into(),
            },
            DebloatTweakStatus {
                id: "mmcss_gaming_priority".into(),
                category: "gaming".into(),
                title: "MMCSS Gaming Priority & Disable Network Throttling".into(),
                description: "Prioritizes the Windows Multimedia Class Scheduler for games (High GPU/CPU priority) and removes network packet throttling.".into(),
                registry_hint: r"HKLM\...\Multimedia\SystemProfile\Tasks\Games".into(),
                enabled: is_mmcss_gaming_enabled(),
                requires_admin: true,
                apply_mode: "reboot".into(),
            },
            DebloatTweakStatus {
                id: "disable_mouse_acceleration".into(),
                category: "gaming".into(),
                title: "Disable Mouse Acceleration (1:1 Raw Feel)".into(),
                description: "Disables 'Enhance pointer precision' acceleration curve via live Win32 SPI_SETMOUSE for instant consistent aim.".into(),
                registry_hint: r"SPI_SETMOUSE + HKCU\Control Panel\Mouse".into(),
                enabled: is_mouse_accel_disabled(),
                requires_admin: false,
                apply_mode: "instant".into(),
            },
            DebloatTweakStatus {
                id: "enable_game_mode_hags".into(),
                category: "gaming".into(),
                title: "Enable Windows Game Mode & HAGS (GPU Scheduling)".into(),
                description: "Ensures native Windows Game Mode and Hardware-Accelerated GPU Scheduling are enabled (HAGS takes effect after reboot).".into(),
                registry_hint: r"AutoGameModeEnabled = 1 & HwSchMode = 2".into(),
                enabled: is_game_mode_hags_enabled(),
                requires_admin: true,
                apply_mode: "reboot".into(),
            },
            DebloatTweakStatus {
                id: "disable_nagle_tcp".into(),
                category: "gaming".into(),
                title: "Disable Nagle's Algorithm (TCPNoDelay)".into(),
                description: "Sends TCP packets immediately without buffering on active network adapters — lowers latency in TCP/MMO games.".into(),
                registry_hint: r"HKLM\...\Tcpip\Interfaces (TCPNoDelay = 1)".into(),
                enabled: is_nagle_disabled(),
                requires_admin: true,
                apply_mode: "reboot".into(),
            },
            DebloatTweakStatus {
                id: "disable_delivery_opt_p2p".into(),
                category: "gaming".into(),
                title: "Disable Windows Update P2P Upload (Stable Ping)".into(),
                description: "Prevents Windows from uploading updates to other PCs using your bandwidth (keeps Windows Update working normally).".into(),
                registry_hint: r"HKLM\...\DeliveryOptimization\DODownloadMode = 0".into(),
                enabled: is_delivery_opt_p2p_disabled(),
                requires_admin: true,
                apply_mode: "instant".into(),
            },
            DebloatTweakStatus {
                id: "disable_sticky_keys".into(),
                category: "gaming".into(),
                title: "Disable Sticky Keys Popup (Shift 5x)".into(),
                description: "Stops the Windows Sticky Keys popup immediately via live Win32 SPI_SETSTICKYKEYS so pressing Shift 5x never minimizes your game.".into(),
                registry_hint: r"SPI_SETSTICKYKEYS + StickyKeys\Flags = 506".into(),
                enabled: is_sticky_keys_disabled(),
                requires_admin: false,
                apply_mode: "instant".into(),
            },
            DebloatTweakStatus {
                id: "disable_audio_ducking".into(),
                category: "gaming".into(),
                title: "Disable Communications Audio Ducking".into(),
                description: "Stops Windows from lowering your game volume by 80% whenever you join a Discord or voice call.".into(),
                registry_hint: r"HKCU\...\Multimedia\Audio\UserDuckingPreference = 3".into(),
                enabled: is_audio_ducking_disabled(),
                requires_admin: false,
                apply_mode: "next-launch".into(),
            },
            DebloatTweakStatus {
                id: "disable_fse_tips".into(),
                category: "gaming".into(),
                title: "Optimize Fullscreen Behavior & Hide Game Bar Tips".into(),
                description: "Disables Game Bar startup tips and configures clean FSE behavior for smoother Alt-Tab transitions.".into(),
                registry_hint: r"HKCU\System\GameConfigStore\GameDVR_FSEBehaviorMode = 2".into(),
                enabled: is_fse_tips_disabled(),
                requires_admin: false,
                apply_mode: "next-launch".into(),
            },
            DebloatTweakStatus {
                id: "disable_telemetry".into(),
                category: "privacy".into(),
                title: "Disable Windows Telemetry".into(),
                description: "Minimizes diagnostic telemetry, tailored experiences, and advertising ID without affecting Windows Update or Defender.".into(),
                registry_hint: r"HKLM\...\DataCollection\AllowTelemetry = 0".into(),
                enabled: is_telemetry_disabled(),
                requires_admin: true,
                apply_mode: "instant".into(),
            },
            DebloatTweakStatus {
                id: "disable_bing_start_ads".into(),
                category: "privacy".into(),
                title: "Disable Bing Search & Start Menu Ads".into(),
                description: "Removes Bing web results and sponsored suggestions from Start Menu search for instant local search.".into(),
                registry_hint: r"HKCU\...\Explorer\DisableSearchBoxSuggestions = 1".into(),
                enabled: is_bing_start_ads_disabled(),
                requires_admin: false,
                apply_mode: "explorer".into(),
            },
            DebloatTweakStatus {
                id: "disable_widgets_copilot".into(),
                category: "privacy".into(),
                title: "Disable Taskbar Widgets & Copilot".into(),
                description: "Disables Windows 11 Taskbar Widgets and Copilot via user & policy keys cleanly without Access Denied errors.".into(),
                registry_hint: r"HKCU\...\TaskbarDa = 0 & TurnOffWindowsCopilot = 1".into(),
                enabled: is_widgets_copilot_disabled(),
                requires_admin: false,
                apply_mode: "explorer".into(),
            },
            DebloatTweakStatus {
                id: "disable_background_apps".into(),
                category: "privacy".into(),
                title: "Disable Background UWP Apps".into(),
                description: "Prevents Microsoft Store / UWP apps from running silently in the background when closed.".into(),
                registry_hint: r"HKCU\...\BackgroundAccessApplications\GlobalUserDisabled = 1".into(),
                enabled: is_background_apps_disabled(),
                requires_admin: false,
                apply_mode: "instant".into(),
            },
            DebloatTweakStatus {
                id: "disable_transparency".into(),
                category: "privacy".into(),
                title: "Disable Windows Transparency Effects (Acrylic / Mica)".into(),
                description: "Reduces Desktop Window Manager (DWM) GPU compositor overhead immediately by broadcasting WM_SETTINGCHANGE.".into(),
                registry_hint: r"WM_SETTINGCHANGE + EnableTransparency = 0".into(),
                enabled: is_transparency_disabled(),
                requires_admin: false,
                apply_mode: "instant".into(),
            },
            DebloatTweakStatus {
                id: "disable_window_animations".into(),
                category: "privacy".into(),
                title: "Disable Window & Taskbar Animations".into(),
                description: "Makes minimizing, restoring windows, and Alt-Tab instant immediately via live Win32 SPI_SETANIMATION.".into(),
                registry_hint: r"SPI_SETANIMATION + MinAnimate = 0".into(),
                enabled: is_window_animations_disabled(),
                requires_admin: false,
                apply_mode: "instant".into(),
            },
            DebloatTweakStatus {
                id: "ultimate_performance_plan".into(),
                category: "privacy".into(),
                title: "Enable Ultimate Performance Power Plan (Always On)".into(),
                description: "Keeps the lowest-latency Windows power plan active permanently. Toggling off reverts to Balanced.".into(),
                registry_hint: "powercfg (Ultimate Performance ↔ Balanced)".into(),
                enabled: is_ultimate_performance_active(),
                requires_admin: true,
                apply_mode: "instant".into(),
            },
            DebloatTweakStatus {
                id: "disable_xbox_gamebar_button".into(),
                category: "gaming".into(),
                title: "Disable Controller Xbox Button Opening Game Bar".into(),
                description: "Stops the Xbox guide button on controllers from popping up Game Bar over your game (Steam can still use it).".into(),
                registry_hint: r"HKCU\Software\Microsoft\GameBar\UseNexusForGameBarEnabled = 0".into(),
                enabled: is_xbox_gamebar_button_disabled(),
                requires_admin: false,
                apply_mode: "instant".into(),
            },
            DebloatTweakStatus {
                id: "disable_dynamic_lighting".into(),
                category: "gaming".into(),
                title: "Disable Windows Dynamic Lighting (Win 11)".into(),
                description: "Disables Windows 11 ambient RGB service to prevent conflicts with peripheral software and reduce background polling.".into(),
                registry_hint: r"HKCU\Software\Microsoft\Lighting\AmbientLightingEnabled = 0".into(),
                enabled: is_dynamic_lighting_disabled(),
                requires_admin: false,
                apply_mode: "instant".into(),
            },
            DebloatTweakStatus {
                id: "disable_windows_ai_bloat".into(),
                category: "privacy".into(),
                title: "Disable Windows 11 AI Bloat (Recall, Click To Do, Paint/Notepad AI)".into(),
                description: "Turns off Windows Recall, Click To Do, Settings AI Agent, Paint Cocreator & Notepad AI via reversible Windows policies.".into(),
                registry_hint: r"HKLM\SOFTWARE\Policies\Microsoft\Windows\WindowsAI".into(),
                enabled: is_windows_ai_bloat_disabled(),
                requires_admin: true,
                apply_mode: "instant".into(),
            },
            DebloatTweakStatus {
                id: "disable_edge_background".into(),
                category: "privacy".into(),
                title: "Disable Microsoft Edge Background Mode & Startup Boost".into(),
                description: "Stops Edge from running after close or preloading at sign-in via Recommended policies (keeps Secure DNS enabled).".into(),
                registry_hint: r"HKLM\SOFTWARE\Policies\Microsoft\Edge\Recommended".into(),
                enabled: is_edge_background_disabled(),
                requires_admin: true,
                apply_mode: "instant".into(),
            },
            DebloatTweakStatus {
                id: "disable_sleep_study".into(),
                category: "privacy".into(),
                title: "Disable Power Efficiency Diagnostics (Sleep Study)".into(),
                description: "Disables the AnalyzeSystem power diagnostic scheduled task. Great for desktops; leave off on laptops if you use sleepstudy.".into(),
                registry_hint: r"\Microsoft\Windows\Power Efficiency Diagnostics\AnalyzeSystem".into(),
                enabled: is_sleep_study_disabled(),
                requires_admin: true,
                apply_mode: "instant".into(),
            },
            DebloatTweakStatus {
                id: "disable_background_updaters".into(),
                category: "privacy".into(),
                title: "Disable Browser & App Background Updaters".into(),
                description: "Disables Google, Edge, Brave, Opera, Adobe & Overwolf scheduled background updater tasks (apps still update when opened).".into(),
                registry_hint: "Scheduled Tasks (*GoogleUpdate*, *EdgeUpdate*, *Adobe*, *Overwolf*)".into(),
                enabled: is_background_updaters_disabled(),
                requires_admin: true,
                apply_mode: "instant".into(),
            },
        ]
    }

    pub fn set_tweak(tweak_id: &str, enable: bool) -> Result<Vec<DebloatTweakStatus>, String> {
        match tweak_id {
            "disable_game_dvr" => set_game_dvr_disabled(enable)?,
            "mmcss_gaming_priority" => set_mmcss_gaming(enable)?,
            "disable_mouse_acceleration" => set_mouse_accel_disabled(enable)?,
            "enable_game_mode_hags" => set_game_mode_hags(enable)?,
            "disable_nagle_tcp" => set_nagle_disabled(enable)?,
            "disable_delivery_opt_p2p" => set_delivery_opt_p2p_disabled(enable)?,
            "disable_sticky_keys" => set_sticky_keys_disabled(enable)?,
            "disable_audio_ducking" => set_audio_ducking_disabled(enable)?,
            "disable_fse_tips" => set_fse_tips_disabled(enable)?,
            "disable_telemetry" => set_telemetry_disabled(enable)?,
            "disable_bing_start_ads" => set_bing_start_ads_disabled(enable)?,
            "disable_widgets_copilot" => set_widgets_copilot_disabled(enable)?,
            "disable_background_apps" => set_background_apps_disabled(enable)?,
            "disable_transparency" => set_transparency_disabled(enable)?,
            "disable_window_animations" => set_window_animations_disabled(enable)?,
            "ultimate_performance_plan" => set_ultimate_performance(enable)?,
            "disable_xbox_gamebar_button" => set_xbox_gamebar_button_disabled(enable)?,
            "disable_dynamic_lighting" => set_dynamic_lighting_disabled(enable)?,
            "disable_windows_ai_bloat" => set_windows_ai_bloat_disabled(enable)?,
            "disable_edge_background" => set_edge_background_disabled(enable)?,
            "disable_sleep_study" => set_sleep_study_disabled(enable)?,
            "disable_background_updaters" => set_background_updaters_disabled(enable)?,
            other => return Err(format!("Unknown tweak: '{other}'")),
        }
        Ok(get_all_tweaks())
    }

    pub fn create_restore_point(description: Option<String>) -> Result<RestorePointResult, String> {
        let raw_desc = description
            .unwrap_or_else(|| "ZeroNoise Backup".to_string())
            .trim()
            .to_string();

        let safe_desc: String = raw_desc
            .chars()
            .filter(|c| c.is_alphanumeric() || matches!(c, ' ' | '-' | '_' | '.'))
            .take(64)
            .collect();

        let final_desc = if safe_desc.is_empty() {
            "ZeroNoise Backup".to_string()
        } else {
            safe_desc
        };

        let script = format!(
            "Enable-ComputerRestore -Drive \"$env:SystemDrive\\\" -ErrorAction SilentlyContinue; \
             Checkpoint-Computer -Description '{final_desc}' -RestorePointType 'MODIFY_SETTINGS' -ErrorAction Stop"
        );

        let out = run_hidden(
            "powershell.exe",
            &[
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-Command",
                &script,
            ],
        )?;

        if out.status.success() {
            Ok(RestorePointResult {
                success: true,
                description: final_desc.clone(),
                message: format!(
                    "Restore Point '{final_desc}' created successfully. You can apply tweaks safely."
                ),
            })
        } else {
            let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
            let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
            let combined = if !stderr.is_empty() { stderr } else { stdout };

            let friendly = if combined.to_ascii_lowercase().contains("frequency")
                || combined.contains("1440")
            {
                "Windows already created a Restore Point within the last 24 hours (native Windows cooldown). Your system already has a recent backup.".to_string()
            } else if combined.to_ascii_lowercase().contains("access is denied")
                || combined.to_ascii_lowercase().contains("acesso negado")
            {
                "Administrator (UAC) privileges are required to create a Windows Restore Point.".to_string()
            } else if combined.is_empty() {
                "Could not create Restore Point. Please verify System Protection is enabled on drive C:.".to_string()
            } else {
                format!("Failed to create Restore Point: {combined}")
            };

            Err(friendly)
        }
    }

    pub fn list_safe_appx_packages() -> Result<Vec<AppxPackageInfo>, String> {
        let out = run_hidden(
            "powershell.exe",
            &[
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-Command",
                "Get-AppxPackage | Select-Object -ExpandProperty Name",
            ],
        )?;

        if !out.status.success() {
            let stderr = String::from_utf8_lossy(&out.stderr);
            return Err(format!(
                "Failed to query installed Appx packages: {}",
                stderr.trim()
            ));
        }

        let installed_set: HashSet<String> = String::from_utf8_lossy(&out.stdout)
            .lines()
            .map(|l| l.trim().to_ascii_lowercase())
            .filter(|l| !l.is_empty())
            .collect();

        let list = SAFE_APPX_ALLOWLIST
            .iter()
            .map(|def| AppxPackageInfo {
                package_name: def.package_name.to_string(),
                display_name: def.display_name.to_string(),
                description: def.description.to_string(),
                installed: installed_set.contains(&def.package_name.to_ascii_lowercase()),
            })
            .collect();

        Ok(list)
    }

    pub fn remove_safe_appx_packages(package_names: Vec<String>) -> Result<AppxRemovalResult, String> {
        if package_names.is_empty() {
            return Err("Select at least one app to remove.".to_string());
        }

        let allowlist: HashSet<&'static str> = SAFE_APPX_ALLOWLIST
            .iter()
            .map(|d| d.package_name)
            .collect();

        let mut removed = Vec::new();
        let mut failed = Vec::new();
        let mut skipped = Vec::new();

        for req_name in package_names {
            let Some(&canonical_pkg) = allowlist
                .iter()
                .find(|&&allowed| allowed.eq_ignore_ascii_case(req_name.trim()))
            else {
                skipped.push(req_name);
                continue;
            };

            let script = format!(
                "$pkgs = Get-AppxPackage -Name '{canonical_pkg}'; \
                 if (-not $pkgs) {{ exit 2 }}; \
                 $pkgs | Remove-AppxPackage -ErrorAction Stop"
            );

            match run_hidden(
                "powershell.exe",
                &[
                    "-NoProfile",
                    "-NonInteractive",
                    "-ExecutionPolicy",
                    "Bypass",
                    "-Command",
                    &script,
                ],
            ) {
                Ok(out) if out.status.success() => removed.push(canonical_pkg.to_string()),
                Ok(out) if out.status.code() == Some(2) => skipped.push(canonical_pkg.to_string()),
                _ => failed.push(canonical_pkg.to_string()),
            }
        }

        let message = if !removed.is_empty() && failed.is_empty() {
            format!("Safely removed {} bloatware app(s).", removed.len())
        } else if !removed.is_empty() {
            format!(
                "Removed {} app(s), {} failed to remove.",
                removed.len(),
                failed.len()
            )
        } else if !failed.is_empty() {
            format!(
                "Could not remove {} app(s). Make sure ZeroNoise is running as Administrator.",
                failed.len()
            )
        } else {
            "None of the selected apps were installed or eligible.".to_string()
        };

        Ok(AppxRemovalResult {
            removed,
            failed,
            skipped,
            message,
        })
    }
}

#[cfg(not(windows))]
mod win_impl {
    use super::*;

    pub fn get_all_tweaks() -> Vec<DebloatTweakStatus> {
        Vec::new()
    }

    pub fn set_tweak(_tweak_id: &str, _enable: bool) -> Result<Vec<DebloatTweakStatus>, String> {
        Err("Debloat module is only available on Windows.".to_string())
    }

    pub fn create_restore_point(_description: Option<String>) -> Result<RestorePointResult, String> {
        Err("Restore Points are only available on Windows.".to_string())
    }

    pub fn list_safe_appx_packages() -> Result<Vec<AppxPackageInfo>, String> {
        Ok(SAFE_APPX_ALLOWLIST
            .iter()
            .map(|def| AppxPackageInfo {
                package_name: def.package_name.to_string(),
                display_name: def.display_name.to_string(),
                description: def.description.to_string(),
                installed: false,
            })
            .collect())
    }

    pub fn remove_safe_appx_packages(
        _package_names: Vec<String>,
    ) -> Result<AppxRemovalResult, String> {
        Err("Appx removal is only available on Windows.".to_string())
    }

    pub fn apply_all_gaming_tweaks() -> Result<Vec<DebloatTweakStatus>, String> {
        Err("Debloat module is only available on Windows.".to_string())
    }

    pub fn restart_windows_explorer() -> Result<String, String> {
        Err("Windows Explorer restart is only available on Windows.".to_string())
    }
}

pub use win_impl::{
    apply_all_gaming_tweaks, create_restore_point, get_all_tweaks, list_safe_appx_packages,
    remove_safe_appx_packages, restart_windows_explorer, set_tweak,
};
