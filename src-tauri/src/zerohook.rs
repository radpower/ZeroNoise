//! ZeroNoise Hook Shield (ZeroHook-inspired, 100% reversible, anti-cheat safe):
//! 1. Overlay & Hook DLL Blocker (NTFS Deny Read & Execute ACL — zero files deleted/edited)
//! 2. Vulkan Implicit Layers Manager (registry enable/disable)
//! 3. Windows Defender Exclusions Manager (safe game/library exclusions with ZeroNoise tracking)
//! 4. Fault Tolerant Heap (FTH) Inspector & 1-Click Cleaner
//! 5. Windows Game Mode List Manager (GameConfigStore cross-referenced with installed games)
//! 6. Vendor Bloatware Services Blocker (Manual + Stop with exact original StartType backup)
//! 7. Live DLL Hook Inspector (strictly skips anti-cheat protected processes)

use crate::games::GameEntry;
use crate::safety;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

#[cfg(windows)]
use std::os::windows::process::CommandExt;
#[cfg(windows)]
use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ, KEY_WRITE};
#[cfg(windows)]
use winreg::RegKey;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

// ============================================================================
// Persistent Reversible State (%APPDATA%\ZeroNoise\hook_shield.json)
// ============================================================================

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct HookShieldStore {
    #[serde(default)]
    blocked_dlls: Vec<String>,
    #[serde(default)]
    excluded_dlls: Vec<String>,
    #[serde(default)]
    disabled_vulkan_layers: Vec<String>,
    #[serde(default)]
    defender_paths: Vec<String>,
    #[serde(default)]
    defender_processes: Vec<String>,
    /// Service name (lowercase) -> original start type ("Automatic" | "Manual" | "Disabled")
    #[serde(default)]
    vendor_service_backups: HashMap<String, String>,
    #[serde(default)]
    added_game_mode_keys: Vec<String>,
}

fn store_path() -> PathBuf {
    let base = std::env::var("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|_| std::env::temp_dir());
    let dir = base.join("ZeroNoise");
    let _ = fs::create_dir_all(&dir);
    dir.join("hook_shield.json")
}

fn load_store() -> HookShieldStore {
    let p = store_path();
    fs::read_to_string(&p)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn save_store(store: &HookShieldStore) {
    if let Ok(json) = serde_json::to_string_pretty(store) {
        let _ = fs::write(store_path(), json);
    }
}

#[cfg(windows)]
fn run_hidden(program: &str, args: &[&str]) -> Result<String, String> {
    let out = std::process::Command::new(program)
        .args(args)
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("Failed to execute {program}: {e}"))?;
    let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
    let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
    if out.status.success() {
        Ok(stdout)
    } else {
        Err(if !stderr.is_empty() { stderr } else { stdout })
    }
}

#[cfg(windows)]
fn run_ps(script: &str) -> Result<String, String> {
    run_hidden(
        "powershell.exe",
        &["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script],
    )
}

// ============================================================================
// 1. Overlay & Hook DLL Blocker (NTFS Deny Read & Execute — 100% Reversible)
// ============================================================================

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OverlayDllItem {
    pub app: String,
    pub category: String, // "overlay" | "fossilize" | "capture" | "ai_filter" | "network"
    pub file_name: String,
    pub full_path: String,
    pub blocked: bool,
    pub excluded: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VulkanLayerItem {
    pub id: String,
    pub hive: String, // "HKLM" | "HKLM32" | "HKCU" | "HKCU32"
    pub app: String,
    pub file_name: String,
    pub manifest_path: String,
    pub disabled: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HookShieldOverview {
    pub dlls: Vec<OverlayDllItem>,
    pub vulkan_layers: Vec<VulkanLayerItem>,
    pub blocked_dll_count: usize,
    pub disabled_vulkan_count: usize,
}

struct KnownOverlayDll {
    app: &'static str,
    category: &'static str,
    file_name: &'static str,
    search_hints: &'static [&'static str],
}

const KNOWN_OVERLAY_DLLS: &[KnownOverlayDll] = &[
    KnownOverlayDll {
        app: "Steam Overlay",
        category: "overlay",
        file_name: "GameOverlayRenderer64.dll",
        search_hints: &[r"C:\Program Files (x86)\Steam"],
    },
    KnownOverlayDll {
        app: "Steam Overlay",
        category: "overlay",
        file_name: "GameOverlayRenderer.dll",
        search_hints: &[r"C:\Program Files (x86)\Steam"],
    },
    KnownOverlayDll {
        app: "Steam Fossilize",
        category: "fossilize",
        file_name: "SteamFossilizeVulkanLayer64.dll",
        search_hints: &[r"C:\Program Files (x86)\Steam"],
    },
    KnownOverlayDll {
        app: "Steam Fossilize",
        category: "fossilize",
        file_name: "SteamFossilizeVulkanLayer.dll",
        search_hints: &[r"C:\Program Files (x86)\Steam"],
    },
    KnownOverlayDll {
        app: "Epic Games (EOS)",
        category: "overlay",
        file_name: "EOSOVH-Win64-Shipping.dll",
        search_hints: &[
            r"C:\Program Files (x86)\Epic Games\Launcher\Portal\Extras\Overlay",
            r"C:\Program Files\Epic Games\Launcher\Portal\Extras\Overlay",
        ],
    },
    KnownOverlayDll {
        app: "Epic Games (EOS)",
        category: "overlay",
        file_name: "EOSOVH-Win32-Shipping.dll",
        search_hints: &[
            r"C:\Program Files (x86)\Epic Games\Launcher\Portal\Extras\Overlay",
            r"C:\Program Files\Epic Games\Launcher\Portal\Extras\Overlay",
        ],
    },
    KnownOverlayDll {
        app: "EA App / Origin",
        category: "overlay",
        file_name: "IGO64.dll",
        search_hints: &[
            r"C:\Program Files\Electronic Arts\EA Desktop\EA Desktop",
            r"C:\Program Files (x86)\Origin",
        ],
    },
    KnownOverlayDll {
        app: "Ubisoft Connect",
        category: "overlay",
        file_name: "overlay64.dll",
        search_hints: &[r"C:\Program Files (x86)\Ubisoft\Ubisoft Game Launcher"],
    },
    KnownOverlayDll {
        app: "GOG Galaxy",
        category: "overlay",
        file_name: "GalaxyOverlay.dll",
        search_hints: &[r"C:\Program Files (x86)\GOG Galaxy", r"C:\ProgramData\GOG.com\Galaxy\redists\overlay"],
    },
    KnownOverlayDll {
        app: "NVIDIA Overlay",
        category: "capture",
        file_name: "nvspcap64.dll",
        search_hints: &[r"C:\Windows\System32"],
    },
    KnownOverlayDll {
        app: "AMD Overlay",
        category: "overlay",
        file_name: "amdihk64.dll",
        search_hints: &[r"C:\Windows\System32"],
    },
    KnownOverlayDll {
        app: "AMD Capture",
        category: "capture",
        file_name: "amddvr64.dll",
        search_hints: &[r"C:\Windows\System32"],
    },
    KnownOverlayDll {
        app: "OBS Studio",
        category: "capture",
        file_name: "graphics-hook64.dll",
        search_hints: &[
            r"C:\Program Files\obs-studio\data\obs-plugins\win-capture",
            r"C:\ProgramData\obs-studio-hook",
        ],
    },
    KnownOverlayDll {
        app: "Overwolf",
        category: "overlay",
        file_name: "OWClient.dll",
        search_hints: &[r"C:\Program Files (x86)\Overwolf"],
    },
    KnownOverlayDll {
        app: "RivaTuner (RTSS)",
        category: "overlay",
        file_name: "RTSSHooks64.dll",
        search_hints: &[r"C:\Program Files (x86)\RivaTuner Statistics Server"],
    },
    KnownOverlayDll {
        app: "Apple Bonjour",
        category: "network",
        file_name: "mdnsNSP.dll",
        search_hints: &[r"C:\Program Files\Bonjour"],
    },
];

fn find_discord_hook_dlls() -> Vec<PathBuf> {
    let mut found = Vec::new();
    let Ok(local_app) = std::env::var("LOCALAPPDATA") else {
        return found;
    };
    for flavor in ["Discord", "DiscordPTB", "DiscordCanary"] {
        let base = PathBuf::from(&local_app).join(flavor);
        let Ok(entries) = fs::read_dir(&base) else {
            continue;
        };
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if !name.starts_with("app-") {
                continue;
            }
            let modules = entry.path().join("modules");
            let Ok(mods) = fs::read_dir(&modules) else {
                continue;
            };
            for m in mods.flatten() {
                if !m.file_name().to_string_lossy().starts_with("discord_hook") {
                    continue;
                }
                let hook_dir = m.path().join("discord_hook");
                if let Ok(sub) = fs::read_dir(&hook_dir) {
                    for item in sub.flatten() {
                        let p = item.path();
                        if p.is_dir() {
                            for dll in ["DiscordHook64.dll", "DiscordHook.dll"] {
                                let candidate = p.join(dll);
                                if candidate.is_file() {
                                    found.push(candidate);
                                }
                            }
                        } else if p.is_file() {
                            let fname = item.file_name().to_string_lossy().to_ascii_lowercase();
                            if fname == "discordhook64.dll" || fname == "discordhook.dll" {
                                found.push(p);
                            }
                        }
                    }
                }
            }
        }
    }
    found
}

fn find_rtx_deepdvc_files() -> Vec<PathBuf> {
    let mut found = Vec::new();
    let base = PathBuf::from(r"C:\ProgramData\NVIDIA\NGX\models\sl_deepdvc_0");
    if !base.exists() {
        return found;
    }
    fn walk(dir: &Path, depth: usize, out: &mut Vec<PathBuf>) {
        if depth > 4 {
            return;
        }
        let Ok(entries) = fs::read_dir(dir) else {
            return;
        };
        for e in entries.flatten() {
            let p = e.path();
            if p.is_dir() {
                walk(&p, depth + 1, out);
            } else if let Some(ext) = p.extension().and_then(|s| s.to_str()) {
                if ext.eq_ignore_ascii_case("bin") || ext.eq_ignore_ascii_case("dll") {
                    out.push(p);
                }
            }
        }
    }
    walk(&base, 0, &mut found);
    found
}

#[cfg(windows)]
fn is_dll_acl_blocked(path: &Path) -> bool {
    let p_str = path.to_string_lossy();
    let Ok(out) = run_hidden("icacls", &[p_str.as_ref()]) else {
        return false;
    };
    let lower = out.to_ascii_lowercase();
    // Matches Everyone:(DENY)(RX) in any Windows locale via SID or DENY+(RX)
    (lower.contains("(deny)") && lower.contains("(rx)"))
        || (lower.contains("(n)") && lower.contains("s-1-1-0"))
}

#[cfg(not(windows))]
fn is_dll_acl_blocked(_path: &Path) -> bool {
    false
}

#[cfg(windows)]
fn set_dll_acl_block(path: &Path, block: bool) -> Result<(), String> {
    if !path.is_file() {
        return Err(format!("File not found: {}", path.display()));
    }
    let p_str = path.to_string_lossy().to_string();
    if block {
        run_hidden("icacls", &[&p_str, "/deny", "*S-1-1-0:(RX)"])?;
    } else {
        run_hidden("icacls", &[&p_str, "/remove:d", "*S-1-1-0"])?;
    }
    Ok(())
}

#[cfg(not(windows))]
fn set_dll_acl_block(_path: &Path, _block: bool) -> Result<(), String> {
    Err("Windows only".into())
}

fn classify_vulkan_app(manifest_path: &str) -> Option<&'static str> {
    let lower = manifest_path.to_ascii_lowercase();
    if lower.contains("fossilize") {
        Some("Steam Fossilize")
    } else if lower.contains("steam") && lower.contains("overlay") {
        Some("Steam Overlay")
    } else if lower.contains("discord") {
        Some("Discord")
    } else if lower.contains("epic") || lower.contains("eosovh") {
        Some("Epic / EOS")
    } else if lower.contains("obs") {
        Some("OBS Studio")
    } else if lower.contains("medal") {
        Some("Medal")
    } else if lower.contains("rtss") || lower.contains("rivatuner") {
        Some("RivaTuner (RTSS)")
    } else if lower.contains("overwolf") {
        Some("Overwolf")
    } else if lower.contains("razer") {
        Some("Razer")
    } else if lower.contains("galaxy_overlay") {
        Some("GOG Galaxy")
    } else if lower.contains("precision x1") {
        Some("EVGA Precision X1")
    } else {
        None
    }
}

#[cfg(windows)]
fn scan_vulkan_layers() -> Vec<VulkanLayerItem> {
    let mut items = Vec::new();
    let targets = [
        ("HKLM", HKEY_LOCAL_MACHINE, r"SOFTWARE\Khronos\Vulkan\ImplicitLayers"),
        ("HKLM32", HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Khronos\Vulkan\ImplicitLayers"),
        ("HKCU", HKEY_CURRENT_USER, r"SOFTWARE\Khronos\Vulkan\ImplicitLayers"),
        ("HKCU32", HKEY_CURRENT_USER, r"SOFTWARE\WOW6432Node\Khronos\Vulkan\ImplicitLayers"),
    ];

    for (hive_label, root, subkey) in targets {
        let Ok(key) = RegKey::predef(root).open_subkey_with_flags(subkey, KEY_READ) else {
            continue;
        };
        for (name, val) in key.enum_values().flatten() {
            let Some(app) = classify_vulkan_app(&name) else {
                continue;
            };
            let disabled = match val.bytes.as_slice() {
                [b0, b1, b2, b3] => u32::from_le_bytes([*b0, *b1, *b2, *b3]) != 0,
                _ => false,
            };
            let file_name = Path::new(&name)
                .file_name()
                .map(|s| s.to_string_lossy().to_string())
                .unwrap_or_else(|| name.clone());
            items.push(VulkanLayerItem {
                id: format!("{hive_label}|{name}"),
                hive: hive_label.to_string(),
                app: app.to_string(),
                file_name,
                manifest_path: name,
                disabled,
            });
        }
    }
    items
}

#[cfg(not(windows))]
fn scan_vulkan_layers() -> Vec<VulkanLayerItem> {
    Vec::new()
}

pub fn get_hook_shield_overview() -> HookShieldOverview {
    let store = load_store();
    let excluded_set: HashSet<String> = store
        .excluded_dlls
        .iter()
        .map(|s| s.to_ascii_lowercase())
        .collect();
    let mut seen_paths: HashSet<String> = HashSet::new();
    let mut dlls = Vec::new();

    for entry in KNOWN_OVERLAY_DLLS {
        for dir in entry.search_hints {
            let p = Path::new(dir).join(entry.file_name);
            if p.is_file() {
                let full = p.to_string_lossy().to_string();
                let key = full.to_ascii_lowercase();
                if seen_paths.insert(key.clone()) {
                    dlls.push(OverlayDllItem {
                        app: entry.app.to_string(),
                        category: entry.category.to_string(),
                        file_name: entry.file_name.to_string(),
                        full_path: full,
                        blocked: is_dll_acl_blocked(&p),
                        excluded: excluded_set.contains(&key),
                    });
                }
            }
        }
    }

    for p in find_discord_hook_dlls() {
        let full = p.to_string_lossy().to_string();
        let key = full.to_ascii_lowercase();
        if seen_paths.insert(key.clone()) {
            let file_name = p
                .file_name()
                .map(|s| s.to_string_lossy().to_string())
                .unwrap_or_else(|| "DiscordHook64.dll".to_string());
            dlls.push(OverlayDllItem {
                app: "Discord Overlay".to_string(),
                category: "overlay".to_string(),
                file_name,
                full_path: full,
                blocked: is_dll_acl_blocked(&p),
                excluded: excluded_set.contains(&key),
            });
        }
    }

    for p in find_rtx_deepdvc_files() {
        let full = p.to_string_lossy().to_string();
        let key = full.to_ascii_lowercase();
        if seen_paths.insert(key.clone()) {
            let file_name = p
                .file_name()
                .map(|s| s.to_string_lossy().to_string())
                .unwrap_or_else(|| "sl_deepdvc".to_string());
            dlls.push(OverlayDllItem {
                app: "RTX Dynamic Vibrance (DeepDVC)".to_string(),
                category: "ai_filter".to_string(),
                file_name,
                full_path: full,
                blocked: is_dll_acl_blocked(&p),
                excluded: excluded_set.contains(&key),
            });
        }
    }

    let vulkan_layers = scan_vulkan_layers();
    let blocked_dll_count = dlls.iter().filter(|d| d.blocked).count();
    let disabled_vulkan_count = vulkan_layers.iter().filter(|v| v.disabled).count();

    HookShieldOverview {
        dlls,
        vulkan_layers,
        blocked_dll_count,
        disabled_vulkan_count,
    }
}

pub fn toggle_overlay_dll_block(full_path: &str, block: bool) -> Result<HookShieldOverview, String> {
    let p = Path::new(full_path);
    let overview = get_hook_shield_overview();
    let store_check = load_store();
    let is_known_discovered = overview
        .dlls
        .iter()
        .any(|d| d.full_path.eq_ignore_ascii_case(full_path));
    let is_previously_blocked = !block
        && store_check
            .blocked_dlls
            .iter()
            .any(|x| x.eq_ignore_ascii_case(full_path));
    if !is_known_discovered && !is_previously_blocked {
        return Err(
            "Refusing to modify ACL on a file that is not a discovered overlay/hook DLL."
                .to_string(),
        );
    }

    set_dll_acl_block(p, block)?;

    let mut store = load_store();
    let lower = full_path.to_ascii_lowercase();
    if block {
        if !store.blocked_dlls.iter().any(|x| x.eq_ignore_ascii_case(&lower)) {
            store.blocked_dlls.push(full_path.to_string());
        }
    } else {
        store.blocked_dlls.retain(|x| !x.eq_ignore_ascii_case(&lower));
    }
    save_store(&store);
    Ok(get_hook_shield_overview())
}

pub fn toggle_overlay_dll_exclusion(
    full_path: &str,
    excluded: bool,
) -> Result<HookShieldOverview, String> {
    let mut store = load_store();
    let lower = full_path.to_ascii_lowercase();
    if excluded {
        if !store.excluded_dlls.iter().any(|x| x.eq_ignore_ascii_case(&lower)) {
            store.excluded_dlls.push(full_path.to_string());
        }
        // If it was blocked, unblock it cleanly when user excludes it
        let _ = set_dll_acl_block(Path::new(full_path), false);
        store.blocked_dlls.retain(|x| !x.eq_ignore_ascii_case(&lower));
    } else {
        store.excluded_dlls.retain(|x| !x.eq_ignore_ascii_case(&lower));
    }
    save_store(&store);
    Ok(get_hook_shield_overview())
}

#[cfg(windows)]
pub fn toggle_vulkan_layer(
    hive: &str,
    manifest_path: &str,
    disable: bool,
) -> Result<HookShieldOverview, String> {
    let (root, subkey) = match hive {
        "HKLM" => (HKEY_LOCAL_MACHINE, r"SOFTWARE\Khronos\Vulkan\ImplicitLayers"),
        "HKLM32" => (HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Khronos\Vulkan\ImplicitLayers"),
        "HKCU" => (HKEY_CURRENT_USER, r"SOFTWARE\Khronos\Vulkan\ImplicitLayers"),
        "HKCU32" => (HKEY_CURRENT_USER, r"SOFTWARE\WOW6432Node\Khronos\Vulkan\ImplicitLayers"),
        _ => return Err("Invalid registry hive".into()),
    };
    let key = RegKey::predef(root)
        .open_subkey_with_flags(subkey, KEY_READ | KEY_WRITE)
        .map_err(|e| format!("Administrator privileges required to modify {hive} Vulkan layer: {e}"))?;
    // Only allow toggling pre-existing registered Vulkan layers; never register new arbitrary manifests
    if key.get_raw_value(manifest_path).is_err() {
        return Err(format!(
            "Refusing to modify unregistered Vulkan layer '{manifest_path}'."
        ));
    }
    let val: u32 = if disable { 1 } else { 0 };
    key.set_value(manifest_path, &val)
        .map_err(|e| format!("Failed to update Vulkan layer: {e}"))?;

    let mut store = load_store();
    let id = format!("{hive}|{manifest_path}");
    if disable {
        if !store.disabled_vulkan_layers.iter().any(|x| x.eq_ignore_ascii_case(&id)) {
            store.disabled_vulkan_layers.push(id);
        }
    } else {
        store.disabled_vulkan_layers.retain(|x| !x.eq_ignore_ascii_case(&id));
    }
    save_store(&store);
    Ok(get_hook_shield_overview())
}

#[cfg(not(windows))]
pub fn toggle_vulkan_layer(
    _hive: &str,
    _manifest_path: &str,
    _disable: bool,
) -> Result<HookShieldOverview, String> {
    Err("Windows only".into())
}

pub fn apply_all_hook_blocks(block: bool) -> Result<HookShieldOverview, String> {
    let overview = get_hook_shield_overview();
    for dll in &overview.dlls {
        if block && dll.excluded {
            continue;
        }
        // Only auto-block overlay/fossilize/capture by default (leave optional network/ai_filter to user unless restoring)
        if block && (dll.category == "network" || dll.category == "ai_filter") {
            continue;
        }
        if dll.blocked != block {
            let _ = toggle_overlay_dll_block(&dll.full_path, block);
        }
    }
    for layer in &overview.vulkan_layers {
        if layer.disabled != block {
            let _ = toggle_vulkan_layer(&layer.hive, &layer.manifest_path, block);
        }
    }
    Ok(get_hook_shield_overview())
}

// ============================================================================
// 2. Windows Defender Exclusions Manager (Safe, ZeroNoise-Tracked)
// ============================================================================

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DefenderExclusionItem {
    pub kind: String, // "path" | "process"
    pub value: String,
    pub added_by_zeronoise: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DefenderExclusionsSnapshot {
    pub available: bool,
    pub exclusions: Vec<DefenderExclusionItem>,
    pub zeronoise_count: usize,
}

pub fn is_safe_defender_exclusion_path(raw: &str) -> Result<String, String> {
    let normalized_raw = raw.trim().replace('/', "\\");
    let trimmed = normalized_raw.trim_end_matches('\\');
    if trimmed.len() < 4
        || !trimmed.contains(':')
        || trimmed.contains('*')
        || trimmed.contains('?')
        || trimmed.contains("..")
        || trimmed.contains('~')
        || trimmed.starts_with(r"\\")
    {
        return Err("Refusing to exclude a whole drive, wildcard, traversal, or invalid path.".into());
    }
    let effective = fs::canonicalize(trimmed)
        .map(|p| {
            p.to_string_lossy()
                .trim_start_matches(r"\\?\")
                .trim_end_matches('\\')
                .to_string()
        })
        .unwrap_or_else(|_| trimmed.to_string());
    let lower = effective.to_ascii_lowercase();
    let forbidden_exact = [
        r"c:\windows",
        r"c:\program files",
        r"c:\program files (x86)",
        r"c:\programdata",
        r"c:\users",
    ];
    if forbidden_exact.iter().any(|f| lower == *f) {
        return Err("Refusing to exclude a broad Windows system folder for your security.".into());
    }
    if lower.starts_with(r"c:\windows\") {
        return Err("Refusing to exclude folders inside C:\\Windows.".into());
    }
    if let Ok(profile) = std::env::var("USERPROFILE") {
        let prof_lower = profile
            .replace('/', "\\")
            .trim_end_matches('\\')
            .to_ascii_lowercase();
        if lower == prof_lower
            || lower == format!(r"{prof_lower}\downloads")
            || lower == format!(r"{prof_lower}\desktop")
            || lower == format!(r"{prof_lower}\documents")
            || lower == format!(r"{prof_lower}\appdata")
            || lower == format!(r"{prof_lower}\appdata\local")
            || lower == format!(r"{prof_lower}\appdata\local\temp")
            || lower.starts_with(&format!(r"{prof_lower}\appdata\local\temp\"))
            || lower == format!(r"{prof_lower}\appdata\roaming")
        {
            return Err(
                "Refusing to exclude your user root, Downloads, Desktop, Temp, or AppData folder."
                    .into(),
            );
        }
    }
    Ok(effective)
}

#[cfg(windows)]
pub fn list_defender_exclusions() -> DefenderExclusionsSnapshot {
    let store = load_store();
    let zn_paths: HashSet<String> = store
        .defender_paths
        .iter()
        .map(|s| s.to_ascii_lowercase())
        .collect();
    let zn_procs: HashSet<String> = store
        .defender_processes
        .iter()
        .map(|s| s.to_ascii_lowercase())
        .collect();

    let script = r#"
$p = Get-MpPreference -ErrorAction Stop
[PSCustomObject]@{
  paths = @($p.ExclusionPath | Where-Object { $_ })
  processes = @($p.ExclusionProcess | Where-Object { $_ })
} | ConvertTo-Json -Compress
"#;
    let Ok(out) = run_ps(script) else {
        return DefenderExclusionsSnapshot {
            available: false,
            exclusions: Vec::new(),
            zeronoise_count: 0,
        };
    };

    let parsed: serde_json::Value = match serde_json::from_str(&out) {
        Ok(v) => v,
        Err(_) => {
            return DefenderExclusionsSnapshot {
                available: false,
                exclusions: Vec::new(),
                zeronoise_count: 0,
            }
        }
    };

    let mut items = Vec::new();
    if let Some(arr) = parsed.get("paths").and_then(|v| v.as_array()) {
        for v in arr {
            if let Some(s) = v.as_str() {
                items.push(DefenderExclusionItem {
                    kind: "path".to_string(),
                    value: s.to_string(),
                    added_by_zeronoise: zn_paths.contains(&s.to_ascii_lowercase()),
                });
            }
        }
    }
    if let Some(arr) = parsed.get("processes").and_then(|v| v.as_array()) {
        for v in arr {
            if let Some(s) = v.as_str() {
                items.push(DefenderExclusionItem {
                    kind: "process".to_string(),
                    value: s.to_string(),
                    added_by_zeronoise: zn_procs.contains(&s.to_ascii_lowercase()),
                });
            }
        }
    }

    let zeronoise_count = items.iter().filter(|i| i.added_by_zeronoise).count();
    DefenderExclusionsSnapshot {
        available: true,
        exclusions: items,
        zeronoise_count,
    }
}

#[cfg(not(windows))]
pub fn list_defender_exclusions() -> DefenderExclusionsSnapshot {
    DefenderExclusionsSnapshot {
        available: false,
        exclusions: Vec::new(),
        zeronoise_count: 0,
    }
}

#[cfg(windows)]
pub fn add_defender_exclusion(kind: &str, raw_value: &str) -> Result<DefenderExclusionsSnapshot, String> {
    let clean = if kind == "path" {
        is_safe_defender_exclusion_path(raw_value)?
    } else if kind == "process" {
        let t = raw_value.trim();
        let lower = t.to_ascii_lowercase();
        if !lower.ends_with(".exe")
            || t.len() < 5
            || t.contains('*')
            || t.contains('?')
            || t.contains("..")
        {
            return Err("Process exclusion must be a valid .exe name or path without wildcards.".into());
        }
        let base_name = Path::new(&lower)
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or(&lower);
        const FORBIDDEN_PROCESSES: &[&str] = &[
            "cmd.exe",
            "powershell.exe",
            "pwsh.exe",
            "wscript.exe",
            "cscript.exe",
            "mshta.exe",
            "rundll32.exe",
            "regsvr32.exe",
            "svchost.exe",
            "explorer.exe",
            "lsass.exe",
            "csrss.exe",
            "winlogon.exe",
            "services.exe",
            "certutil.exe",
            "bitsadmin.exe",
        ];
        if FORBIDDEN_PROCESSES.contains(&base_name) || lower.starts_with(r"c:\windows\") {
            return Err(format!(
                "Refusing to exclude critical Windows system/shell binary '{base_name}'."
            ));
        }
        t.to_string()
    } else {
        return Err("Invalid exclusion kind (expected 'path' or 'process').".into());
    };

    let esc = clean.replace('\'', "''");
    let cmd = if kind == "path" {
        format!("Add-MpPreference -ExclusionPath '{esc}' -ErrorAction Stop")
    } else {
        format!("Add-MpPreference -ExclusionProcess '{esc}' -ErrorAction Stop")
    };
    run_ps(&cmd)?;

    let mut store = load_store();
    let list = if kind == "path" {
        &mut store.defender_paths
    } else {
        &mut store.defender_processes
    };
    if !list.iter().any(|x| x.eq_ignore_ascii_case(&clean)) {
        list.push(clean);
    }
    save_store(&store);
    Ok(list_defender_exclusions())
}

#[cfg(not(windows))]
pub fn add_defender_exclusion(_kind: &str, _raw_value: &str) -> Result<DefenderExclusionsSnapshot, String> {
    Err("Windows only".into())
}

#[cfg(windows)]
pub fn remove_defender_exclusion(kind: &str, raw_value: &str) -> Result<DefenderExclusionsSnapshot, String> {
    let esc = raw_value.trim().replace('\'', "''");
    let cmd = if kind == "path" {
        format!("Remove-MpPreference -ExclusionPath '{esc}' -ErrorAction Stop")
    } else {
        format!("Remove-MpPreference -ExclusionProcess '{esc}' -ErrorAction Stop")
    };
    run_ps(&cmd)?;

    let mut store = load_store();
    let list = if kind == "path" {
        &mut store.defender_paths
    } else {
        &mut store.defender_processes
    };
    list.retain(|x| !x.eq_ignore_ascii_case(raw_value.trim()));
    save_store(&store);
    Ok(list_defender_exclusions())
}

#[cfg(not(windows))]
pub fn remove_defender_exclusion(_kind: &str, _raw_value: &str) -> Result<DefenderExclusionsSnapshot, String> {
    Err("Windows only".into())
}

#[cfg(windows)]
pub fn remove_all_zeronoise_defender_exclusions() -> Result<DefenderExclusionsSnapshot, String> {
    let store = load_store();
    for p in &store.defender_paths {
        let esc = p.replace('\'', "''");
        let _ = run_ps(&format!("Remove-MpPreference -ExclusionPath '{esc}' -ErrorAction SilentlyContinue"));
    }
    for pr in &store.defender_processes {
        let esc = pr.replace('\'', "''");
        let _ = run_ps(&format!("Remove-MpPreference -ExclusionProcess '{esc}' -ErrorAction SilentlyContinue"));
    }
    let mut next = load_store();
    next.defender_paths.clear();
    next.defender_processes.clear();
    save_store(&next);
    Ok(list_defender_exclusions())
}

#[cfg(not(windows))]
pub fn remove_all_zeronoise_defender_exclusions() -> Result<DefenderExclusionsSnapshot, String> {
    Err("Windows only".into())
}

// ============================================================================
// 3. Fault Tolerant Heap (FTH) Inspector & 1-Click Cleaner
// ============================================================================

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FthStatusSnapshot {
    pub enabled: bool,
    pub tracked_apps: Vec<String>,
}

#[cfg(windows)]
pub fn get_fth_status() -> FthStatusSnapshot {
    let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
    let enabled = hklm
        .open_subkey_with_flags(r"SOFTWARE\Microsoft\FTH", KEY_READ)
        .ok()
        .and_then(|k| k.get_value::<u32, _>("Enabled").ok())
        .map(|v| v != 0)
        .unwrap_or(true);

    let mut tracked_apps = Vec::new();
    if let Ok(state_key) = hklm.open_subkey_with_flags(r"SOFTWARE\Microsoft\FTH\State", KEY_READ) {
        for (name, _) in state_key.enum_values().flatten() {
            if !name.trim().is_empty() {
                tracked_apps.push(name);
            }
        }
    }
    tracked_apps.sort();

    FthStatusSnapshot {
        enabled,
        tracked_apps,
    }
}

#[cfg(not(windows))]
pub fn get_fth_status() -> FthStatusSnapshot {
    FthStatusSnapshot {
        enabled: true,
        tracked_apps: Vec::new(),
    }
}

#[cfg(windows)]
pub fn clear_fth_tracked_apps() -> Result<FthStatusSnapshot, String> {
    let _ = run_hidden("rundll32.exe", &["fthsvc.dll,FthSysprepSpecialize"]);
    if let Ok(state_key) = RegKey::predef(HKEY_LOCAL_MACHINE)
        .open_subkey_with_flags(r"SOFTWARE\Microsoft\FTH\State", KEY_READ | KEY_WRITE)
    {
        let names: Vec<String> = state_key.enum_values().flatten().map(|(n, _)| n).collect();
        for n in names {
            let _ = state_key.delete_value(&n);
        }
    }
    Ok(get_fth_status())
}

#[cfg(not(windows))]
pub fn clear_fth_tracked_apps() -> Result<FthStatusSnapshot, String> {
    Err("Windows only".into())
}

#[cfg(windows)]
pub fn set_fth_enabled(enabled: bool) -> Result<FthStatusSnapshot, String> {
    let (key, _) = RegKey::predef(HKEY_LOCAL_MACHINE)
        .create_subkey(r"SOFTWARE\Microsoft\FTH")
        .map_err(|e| format!("Administrator privileges required to modify FTH: {e}"))?;
    let val: u32 = if enabled { 1 } else { 0 };
    key.set_value("Enabled", &val)
        .map_err(|e| format!("Failed to update FTH Enabled flag: {e}"))?;
    Ok(get_fth_status())
}

#[cfg(not(windows))]
pub fn set_fth_enabled(_enabled: bool) -> Result<FthStatusSnapshot, String> {
    Err("Windows only".into())
}

// ============================================================================
// 4. Windows Game Mode List Manager (GameConfigStore)
// ============================================================================

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameModeListEntry {
    pub subkey: String,
    pub title: String,
    pub exe_path: String,
    pub installed: bool,
    pub added_by_zeronoise: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameModeListSnapshot {
    pub entries: Vec<GameModeListEntry>,
    pub missing_count: usize,
}

#[cfg(windows)]
pub fn list_game_mode_entries() -> GameModeListSnapshot {
    let store = load_store();
    let zn_keys: HashSet<String> = store
        .added_game_mode_keys
        .iter()
        .map(|s| s.to_ascii_lowercase())
        .collect();

    let mut entries = Vec::new();
    let Ok(children) = RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey_with_flags(r"System\GameConfigStore\Children", KEY_READ)
    else {
        return GameModeListSnapshot {
            entries,
            missing_count: 0,
        };
    };

    for sub_name in children.enum_keys().flatten() {
        let Ok(sub) = children.open_subkey_with_flags(&sub_name, KEY_READ) else {
            continue;
        };
        let exe_path: String = sub.get_value("MatchedExeFullPath").unwrap_or_default();
        if exe_path.trim().is_empty() {
            continue;
        }
        let title: String = sub
            .get_value("TitleName")
            .ok()
            .filter(|s: &String| !s.trim().is_empty())
            .unwrap_or_else(|| {
                Path::new(&exe_path)
                    .file_stem()
                    .map(|s| s.to_string_lossy().to_string())
                    .unwrap_or_else(|| exe_path.clone())
            });
        let installed = Path::new(&exe_path).exists();
        entries.push(GameModeListEntry {
            added_by_zeronoise: zn_keys.contains(&sub_name.to_ascii_lowercase()),
            subkey: sub_name,
            title,
            exe_path,
            installed,
        });
    }
    entries.sort_by(|a, b| a.title.to_ascii_lowercase().cmp(&b.title.to_ascii_lowercase()));
    let missing_count = entries.iter().filter(|e| !e.installed).count();
    GameModeListSnapshot {
        entries,
        missing_count,
    }
}

#[cfg(not(windows))]
pub fn list_game_mode_entries() -> GameModeListSnapshot {
    GameModeListSnapshot {
        entries: Vec::new(),
        missing_count: 0,
    }
}

#[cfg(windows)]
pub fn add_game_mode_entry(exe_path: &str, title: &str) -> Result<GameModeListSnapshot, String> {
    let trimmed = exe_path.trim();
    if !trimmed.to_ascii_lowercase().ends_with(".exe") {
        return Err("Game Mode entry must point to a valid .exe file.".into());
    }
    let existing = list_game_mode_entries();
    if existing
        .entries
        .iter()
        .any(|e| e.exe_path.eq_ignore_ascii_case(trimmed))
    {
        return Ok(existing);
    }

    let hash_id = format!(
        "zeronoise-{}",
        trimmed
            .bytes()
            .fold(0xcbf29ce484222325u64, |acc, b| acc.wrapping_mul(0x100000001b3) ^ (b as u64))
    );
    let path_key = format!(r"System\GameConfigStore\Children\{hash_id}");
    let (sub, _) = RegKey::predef(HKEY_CURRENT_USER)
        .create_subkey(&path_key)
        .map_err(|e| format!("Failed to register game in GameConfigStore: {e}"))?;
    let _ = sub.set_value("MatchedExeFullPath", &trimmed);
    let _ = sub.set_value("TitleName", &title.trim());
    let _ = sub.set_value("Flags", &0x211u32);

    let mut store = load_store();
    if !store.added_game_mode_keys.iter().any(|k| k.eq_ignore_ascii_case(&hash_id)) {
        store.added_game_mode_keys.push(hash_id);
    }
    save_store(&store);
    Ok(list_game_mode_entries())
}

#[cfg(not(windows))]
pub fn add_game_mode_entry(_exe_path: &str, _title: &str) -> Result<GameModeListSnapshot, String> {
    Err("Windows only".into())
}

#[cfg(windows)]
pub fn remove_game_mode_entry(subkey: &str) -> Result<GameModeListSnapshot, String> {
    let children = RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey_with_flags(r"System\GameConfigStore\Children", KEY_WRITE)
        .map_err(|e| format!("Failed to open GameConfigStore: {e}"))?;
    children
        .delete_subkey_all(subkey)
        .map_err(|e| format!("Failed to remove Game Mode entry: {e}"))?;

    let mut store = load_store();
    store.added_game_mode_keys.retain(|k| !k.eq_ignore_ascii_case(subkey));
    save_store(&store);
    Ok(list_game_mode_entries())
}

#[cfg(not(windows))]
pub fn remove_game_mode_entry(_subkey: &str) -> Result<GameModeListSnapshot, String> {
    Err("Windows only".into())
}

#[cfg(windows)]
pub fn cleanup_uninstalled_game_mode_entries() -> Result<GameModeListSnapshot, String> {
    let current = list_game_mode_entries();
    for entry in current.entries {
        if !entry.installed {
            let _ = remove_game_mode_entry(&entry.subkey);
        }
    }
    Ok(list_game_mode_entries())
}

#[cfg(not(windows))]
pub fn cleanup_uninstalled_game_mode_entries() -> Result<GameModeListSnapshot, String> {
    Err("Windows only".into())
}

// ============================================================================
// 5. Vendor Bloatware Services Blocker (Manual + Stop, 100% Reversible)
// ============================================================================

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VendorServiceItem {
    pub service_name: String,
    pub display_name: String,
    pub vendor: String,
    pub status: String,     // "Running" | "Stopped"
    pub start_type: String, // "Automatic" | "Manual" | "Disabled"
    pub blocked: bool,
}

const VENDOR_SERVICE_PREFIXES: &[(&str, &str)] = &[
    ("msi_", "MSI"),
    ("msicenter", "MSI"),
    ("mysticlight", "MSI"),
    ("mystic_light", "MSI"),
    ("lightkeeper", "MSI"),
    ("armourycrate", "ASUS"),
    ("asuscertservice", "ASUS"),
    ("rogliveservice", "ASUS"),
    ("lightingservice", "ASUS"),
    ("corsair", "Corsair"),
    ("icue", "Corsair"),
    ("gigabyte", "Gigabyte"),
    ("gbt_", "Gigabyte"),
    ("rgbfusion", "Gigabyte"),
    ("easytune", "Gigabyte"),
    ("asrock", "ASRock"),
    ("asrpolychrome", "ASRock"),
    ("samsungmagician", "Samsung"),
    ("lghub", "Logitech"),
    ("logi_lamparray", "Logitech"),
    ("razer", "Razer"),
    ("cortexlauncherservice", "Razer"),
    ("steelseries", "SteelSeries"),
    ("signalrgb", "SignalRGB"),
    ("openrgb", "OpenRGB"),
    ("hpapphelpercap", "HP"),
    ("hpdiagscap", "HP"),
    ("hpnetworkcap", "HP"),
    ("hpsysinfocap", "HP"),
    ("adobearmservice", "Adobe"),
    ("adobeupdate", "Adobe"),
    ("onedrive", "Cloud"),
    ("dropbox", "Cloud"),
];

fn match_vendor_service(name: &str) -> Option<&'static str> {
    let lower = name.to_ascii_lowercase();
    // Never touch MSI OLED Care (burn-in protection) or NZXT CAM (fan/pump curves)
    if lower.contains("oled") || lower.contains("nzxt") || lower.contains("camhelper") {
        return None;
    }
    for (prefix, vendor) in VENDOR_SERVICE_PREFIXES {
        if lower.starts_with(prefix) {
            return Some(*vendor);
        }
    }
    None
}

#[cfg(windows)]
pub fn list_vendor_bloat_services() -> Vec<VendorServiceItem> {
    let script = r#"
Get-Service | ForEach-Object {
  [PSCustomObject]@{
    name = $_.Name
    displayName = $_.DisplayName
    status = $_.Status.ToString()
    startType = $_.StartType.ToString()
  }
} | ConvertTo-Json -Compress
"#;
    let Ok(out) = run_ps(script) else {
        return Vec::new();
    };
    let Ok(val) = serde_json::from_str::<serde_json::Value>(&out) else {
        return Vec::new();
    };
    let arr = match val {
        serde_json::Value::Array(a) => a,
        other => vec![other],
    };

    let mut items = Vec::new();
    for v in arr {
        let name = v.get("name").and_then(|s| s.as_str()).unwrap_or_default();
        let Some(vendor) = match_vendor_service(name) else {
            continue;
        };
        let display_name = v
            .get("displayName")
            .and_then(|s| s.as_str())
            .unwrap_or(name)
            .to_string();
        let status = v
            .get("status")
            .and_then(|s| s.as_str())
            .unwrap_or("Stopped")
            .to_string();
        let start_type = v
            .get("startType")
            .and_then(|s| s.as_str())
            .unwrap_or("Manual")
            .to_string();
        let is_blocked = (start_type.eq_ignore_ascii_case("Manual")
            || start_type.eq_ignore_ascii_case("Disabled"))
            && status.eq_ignore_ascii_case("Stopped");
        items.push(VendorServiceItem {
            service_name: name.to_string(),
            display_name,
            vendor: vendor.to_string(),
            status,
            start_type,
            blocked: is_blocked,
        });
    }
    items.sort_by(|a, b| a.vendor.cmp(&b.vendor).then(a.service_name.cmp(&b.service_name)));
    items
}

#[cfg(not(windows))]
pub fn list_vendor_bloat_services() -> Vec<VendorServiceItem> {
    Vec::new()
}

#[cfg(windows)]
pub fn toggle_vendor_bloat_service(
    service_name: &str,
    block: bool,
) -> Result<Vec<VendorServiceItem>, String> {
    if match_vendor_service(service_name).is_none() {
        return Err(format!("Service '{service_name}' is not in the safe vendor bloat list."));
    }
    let esc = service_name.replace('\'', "''");
    let mut store = load_store();
    let key = service_name.to_ascii_lowercase();

    if block {
        // Record original StartType before modifying
        if !store.vendor_service_backups.contains_key(&key) {
            if let Ok(orig) = run_ps(&format!(
                "(Get-Service -Name '{esc}' -ErrorAction Stop).StartType.ToString()"
            )) {
                store.vendor_service_backups.insert(key.clone(), orig);
            }
        }
        run_ps(&format!(
            "Set-Service -Name '{esc}' -StartupType Manual -ErrorAction Stop; Stop-Service -Name '{esc}' -Force -ErrorAction SilentlyContinue"
        ))?;
    } else {
        let restore_type = store
            .vendor_service_backups
            .remove(&key)
            .unwrap_or_else(|| "Automatic".to_string());
        let target_type = match restore_type.as_str() {
            "Disabled" => "Disabled",
            "Manual" => "Manual",
            _ => "Automatic",
        };
        run_ps(&format!(
            "Set-Service -Name '{esc}' -StartupType {target_type} -ErrorAction Stop"
        ))?;
    }
    save_store(&store);
    Ok(list_vendor_bloat_services())
}

#[cfg(not(windows))]
pub fn toggle_vendor_bloat_service(
    _service_name: &str,
    _block: bool,
) -> Result<Vec<VendorServiceItem>, String> {
    Err("Windows only".into())
}

// ============================================================================
// 6. Live DLL Hook Inspector (Anti-Cheat Safe — Never Touches Protected Games)
// ============================================================================

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunningProcessOption {
    pub pid: u32,
    pub exe_name: String,
    pub display_name: String,
    pub anti_cheat_protected: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadedHookDll {
    pub file_name: String,
    pub full_path: String,
    pub app: String,
    pub kind: String, // "overlay" | "mod" | "network"
    pub blocked_on_disk: bool,
    pub blockable: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveHookScanResult {
    pub pid: u32,
    pub process_name: String,
    pub anti_cheat_skipped: bool,
    pub verdict: String,
    pub hooks: Vec<LoadedHookDll>,
}

const ANTI_CHEAT_GAME_EXES: &[&str] = &[
    "valorant-win64-shipping.exe",
    "league of legends.exe",
    "cs2.exe",
    "fortniteclient-win64-shipping.exe",
    "r5apex.exe",
    "r5apex_dx12.exe",
    "rainbowsix.exe",
    "rainbowsix_be.exe",
    "cod.exe",
    "pubg.exe",
    "tslgame.exe",
    "destiny2.exe",
    "bf2042.exe",
    "fc24.exe",
    "fc25.exe",
    "rustclient.exe",
    "escapefromtarkov.exe",
    "deadbydaylight-win64-shipping.exe",
    "helldivers2.exe",
    "thefinals.exe",
    "discovery.exe",
];

pub(crate) fn is_anticheat_game(exe_name: &str) -> bool {
    let lower = exe_name.to_ascii_lowercase();
    safety::is_protected_process(&lower, None)
        || ANTI_CHEAT_GAME_EXES.iter().any(|g| *g == lower)
}

fn classify_loaded_module(file_name: &str, full_path: &str) -> Option<(&'static str, &'static str, bool)> {
    let f = file_name.to_ascii_lowercase();
    let p = full_path.to_ascii_lowercase();
    // Overlays & Capture (Red — blockable)
    if f.starts_with("gameoverlayrenderer") {
        return Some(("Steam Overlay", "overlay", true));
    }
    if f.contains("steamfossilize") {
        return Some(("Steam Fossilize", "overlay", true));
    }
    if f.starts_with("discordhook") || f == "discordoverlay.dll" {
        return Some(("Discord Overlay", "overlay", true));
    }
    if f.starts_with("eosovh-") {
        return Some(("Epic / EOS Overlay", "overlay", true));
    }
    if f == "igo64.dll" || f == "igo32.dll" {
        return Some(("EA / Origin Overlay", "overlay", true));
    }
    if (f == "overlay64.dll" || f == "overlay32.dll" || f == "overlay.dll") && p.contains("ubisoft") {
        return Some(("Ubisoft Connect Overlay", "overlay", true));
    }
    if f.starts_with("galaxyoverlay") || f.starts_with("overlay_mediator") {
        return Some(("GOG Galaxy Overlay", "overlay", true));
    }
    if f.starts_with("owclient") || f.starts_with("ow-graphics-hook") || f.starts_with("ow-vulkan") {
        return Some(("Overwolf Overlay", "overlay", true));
    }
    if f.starts_with("graphics-hook") || f.starts_with("obs-vulkan") {
        return Some(("OBS / Streamlabs Capture", "overlay", true));
    }
    if f.starts_with("medal-hook") || f.starts_with("medal-vulkan") {
        return Some(("Medal Capture", "overlay", true));
    }
    if f.starts_with("rtsshooks") || f.starts_with("rtssvklayer") {
        return Some(("RivaTuner (RTSS)", "overlay", true));
    }
    if f == "nvspcap64.dll" || f == "nvspcap.dll" {
        return Some(("NVIDIA Overlay", "overlay", true));
    }
    if f == "amdihk64.dll" || f == "amdihk32.dll" || f == "amddvr64.dll" {
        return Some(("AMD Overlay / Capture", "overlay", true));
    }
    if f.contains("deepdvc") || p.contains("sl_deepdvc_0") {
        return Some(("RTX Dynamic Vibrance", "overlay", true));
    }
    // Mods (Yellow — informational only, never blocked)
    if f.contains("reshade") {
        return Some(("ReShade Mod", "mod", false));
    }
    if f.contains("optiscaler") {
        return Some(("OptiScaler Mod", "mod", false));
    }
    if f.contains("specialk") {
        return Some(("Special K Mod", "mod", false));
    }
    if f.contains("ue4ss") {
        return Some(("UE4SS Mod Loader", "mod", false));
    }
    // Network add-ons (Blue)
    if f == "mdnsnsp.dll" {
        return Some(("Apple Bonjour Winsock", "network", true));
    }
    None
}

pub fn list_inspectable_processes(games: &[GameEntry]) -> Vec<RunningProcessOption> {
    use sysinfo::{ProcessesToUpdate, System};
    let mut sys = System::new();
    sys.refresh_processes(ProcessesToUpdate::All, true);

    let game_map: HashMap<String, String> = games
        .iter()
        .filter(|g| !g.process_name.is_empty())
        .map(|g| (g.process_name.to_ascii_lowercase(), g.name.clone()))
        .collect();

    let mut seen_names = HashSet::new();
    let mut out = Vec::new();
    for (pid, proc_info) in sys.processes() {
        let exe = proc_info.name().to_string_lossy().to_string();
        let lower = exe.to_ascii_lowercase();
        if !lower.ends_with(".exe")
            || lower == "svchost.exe"
            || lower == "conhost.exe"
            || lower == "runtimebroker.exe"
            || lower == "dllhost.exe"
            || lower == "taskhostw.exe"
            || lower == "zeronoise.exe"
            || proc_info.memory() < 40 * 1024 * 1024
        {
            continue;
        }
        if !seen_names.insert(lower.clone()) {
            continue;
        }
        let display_name = game_map
            .get(&lower)
            .cloned()
            .unwrap_or_else(|| exe.trim_end_matches(".exe").to_string());
        out.push(RunningProcessOption {
            pid: pid.as_u32(),
            exe_name: exe,
            display_name,
            anti_cheat_protected: is_anticheat_game(&lower),
        });
    }
    out.sort_by(|a, b| a.display_name.to_ascii_lowercase().cmp(&b.display_name.to_ascii_lowercase()));
    out
}

#[cfg(windows)]
pub fn inspect_process_hooks(pid: u32, exe_name: &str) -> Result<LiveHookScanResult, String> {
    // Resolve the actual process name from the OS so a caller cannot spoof exe_name to bypass Anti-Cheat protection
    let mut sys = sysinfo::System::new();
    sys.refresh_processes(
        sysinfo::ProcessesToUpdate::Some(&[sysinfo::Pid::from_u32(pid)]),
        true,
    );
    let real_name = sys
        .process(sysinfo::Pid::from_u32(pid))
        .map(|p| p.name().to_string_lossy().to_string())
        .unwrap_or_else(|| exe_name.to_string());

    if is_anticheat_game(exe_name)
        || is_anticheat_game(&real_name)
        || crate::safety::is_protected_process(&real_name, Some(pid))
    {
        return Ok(LiveHookScanResult {
            pid,
            process_name: real_name,
            anti_cheat_skipped: true,
            verdict: "Protected by Anti-Cheat or System Safety Lock — inspection skipped to keep ZeroNoise 100% safe.".to_string(),
            hooks: Vec::new(),
        });
    }

    use std::ffi::c_void;

    const TH32CS_SNAPMODULE: u32 = 0x0000_0008;
    const TH32CS_SNAPMODULE32: u32 = 0x0000_0010;
    const INVALID_HANDLE_VALUE: isize = -1;

    #[repr(C)]
    #[allow(non_snake_case)]
    struct ModuleEntry32W {
        dwSize: u32,
        th32ModuleID: u32,
        th32ProcessID: u32,
        GlblcntUsage: u32,
        ProccntUsage: u32,
        modBaseAddr: *mut u8,
        modBaseSize: u32,
        hModule: *mut c_void,
        szModule: [u16; 256],
        szExePath: [u16; 260],
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn CreateToolhelp32Snapshot(dw_flags: u32, th32_process_id: u32) -> isize;
        fn Module32FirstW(h_snapshot: isize, lpme: *mut ModuleEntry32W) -> i32;
        fn Module32NextW(h_snapshot: isize, lpme: *mut ModuleEntry32W) -> i32;
        fn CloseHandle(h_object: isize) -> i32;
    }

    let snap = unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPMODULE | TH32CS_SNAPMODULE32, pid) };
    if snap == INVALID_HANDLE_VALUE || snap == 0 {
        return Ok(LiveHookScanResult {
            pid,
            process_name: exe_name.to_string(),
            anti_cheat_skipped: true,
            verdict: "Process denied module inspection (anti-cheat or protected process).".to_string(),
            hooks: Vec::new(),
        });
    }

    let mut hooks = Vec::new();
    let mut entry: ModuleEntry32W = unsafe { std::mem::zeroed() };
    entry.dwSize = std::mem::size_of::<ModuleEntry32W>() as u32;

    let mut ok = unsafe { Module32FirstW(snap, &mut entry) };
    while ok != 0 {
        let mod_len = entry
            .szModule
            .iter()
            .position(|&c| c == 0)
            .unwrap_or(entry.szModule.len());
        let path_len = entry
            .szExePath
            .iter()
            .position(|&c| c == 0)
            .unwrap_or(entry.szExePath.len());
        let file_name = String::from_utf16_lossy(&entry.szModule[..mod_len]);
        let full_path = String::from_utf16_lossy(&entry.szExePath[..path_len]);

        if let Some((app, kind, blockable)) = classify_loaded_module(&file_name, &full_path) {
            hooks.push(LoadedHookDll {
                blocked_on_disk: is_dll_acl_blocked(Path::new(&full_path)),
                file_name,
                full_path,
                app: app.to_string(),
                kind: kind.to_string(),
                blockable,
            });
        }
        ok = unsafe { Module32NextW(snap, &mut entry) };
    }
    unsafe {
        CloseHandle(snap);
    }

    let overlay_count = hooks.iter().filter(|h| h.kind == "overlay").count();
    let verdict = if overlay_count == 0 {
        "Clean — zero overlay or capture hooks detected in this process.".to_string()
    } else {
        format!(
            "{overlay_count} overlay/capture hook(s) loaded in {exe_name}. Block on disk & restart the app to remove them."
        )
    };

    Ok(LiveHookScanResult {
        pid,
        process_name: exe_name.to_string(),
        anti_cheat_skipped: false,
        verdict,
        hooks,
    })
}

#[cfg(not(windows))]
pub fn inspect_process_hooks(_pid: u32, _exe_name: &str) -> Result<LiveHookScanResult, String> {
    Err("Windows only".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn defender_exclusion_guard_blocks_unsafe_roots() {
        assert!(is_safe_defender_exclusion_path(r"C:\").is_err());
        assert!(is_safe_defender_exclusion_path(r"C:\Windows").is_err());
        assert!(is_safe_defender_exclusion_path(r"C:\Program Files").is_err());
        assert!(is_safe_defender_exclusion_path(r"D:\SteamLibrary\steamapps\common").is_ok());
    }

    #[test]
    fn anticheat_guard_skips_competitive_games() {
        assert!(is_anticheat_game("VALORANT-Win64-Shipping.exe"));
        assert!(is_anticheat_game("cs2.exe"));
        assert!(!is_anticheat_game("cyberpunk2077.exe"));
    }

    #[test]
    fn vendor_service_matcher_protects_oled_and_nzxt() {
        assert_eq!(match_vendor_service("MSI_Central_Service"), Some("MSI"));
        assert_eq!(match_vendor_service("MSI_OLED_Care"), None);
        assert_eq!(match_vendor_service("NZXT_CAM"), None);
    }
}
