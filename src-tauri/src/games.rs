//! Game Library & Anti-Cheat Safe Game Launcher for ZeroNoise.
//!
//! - Auto-detects Steam, Epic Games, and Riot Games (VALORANT, League of Legends).
//! - Deduplicates overlapping library paths and enriches games with the Top 100+
//!   Famous Games catalog (exact executables + official artwork).
//! - Supports Favorites (pinned to top) & custom covers.

use crate::famous_games::{
    catalog_items, lookup_by_name_or_exe, lookup_by_steam_appid, steam_cover, FamousGameCatalogItem,
};
use crate::safety::normalize_process_name;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

pub(crate) fn validate_launch_target(target: &str, strict_custom: bool) -> Result<(), String> {
    let trimmed = target.trim();
    if trimmed.is_empty() || trimmed.chars().any(|c| c.is_control()) {
        return Err("Invalid launch target.".to_string());
    }
    if trimmed.starts_with(r"\\") || trimmed.starts_with("//") {
        return Err("Network/UNC launch targets are not allowed.".to_string());
    }
    let lower = trimmed.to_ascii_lowercase();
    if lower.contains("://") {
        const ALLOWED_SCHEMES: &[&str] = &[
            "steam://",
            "com.epicgames.launcher://",
            "uplay://",
            "battlenet://",
            "origin://",
            "ea://",
            "goggalaxy://",
            "xbox://",
            "ms-xbl-",
        ];
        if ALLOWED_SCHEMES.iter().any(|s| lower.starts_with(s)) {
            return Ok(());
        }
        return Err("Unsupported or unsafe launcher URI scheme.".to_string());
    }

    let path = Path::new(trimmed);
    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();

    const FORBIDDEN_LAUNCH_BINS: &[&str] = &[
        "cmd.exe",
        "powershell.exe",
        "pwsh.exe",
        "wscript.exe",
        "cscript.exe",
        "mshta.exe",
        "rundll32.exe",
        "regsvr32.exe",
        "certutil.exe",
        "bitsadmin.exe",
        "msiexec.exe",
    ];
    if FORBIDDEN_LAUNCH_BINS.contains(&file_name.as_str()) {
        return Err(format!(
            "Refusing to register or launch system shell/script host '{file_name}'."
        ));
    }

    if strict_custom && !lower.ends_with(".exe") {
        return Err(
            "Custom game target must be a local .exe executable or a supported launcher URI."
                .to_string(),
        );
    }

    Ok(())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GameEntry {
    pub id: String,
    pub name: String,
    pub source: String,
    pub launch_target: String,
    pub process_name: String,
    pub profile_id: Option<String>,
    #[serde(default)]
    pub cover_url: Option<String>,
    #[serde(default)]
    pub favorite: bool,
    pub launch_count: u32,
    pub last_played_at: Option<String>,
    #[serde(default)]
    pub total_playtime_secs: u64,
    #[serde(default)]
    pub last_session_secs: u64,
    #[serde(default)]
    pub peak_gpu_temp: Option<u32>,
    #[serde(default)]
    pub custom_res_width: Option<u32>,
    #[serde(default)]
    pub custom_res_height: Option<u32>,
    #[serde(default)]
    pub custom_res_hz: Option<u32>,
    #[serde(default)]
    pub crosshair_preset: Option<String>,
    #[serde(default)]
    pub launch_args: Option<String>,
    #[serde(default)]
    pub vibrance_boost: Option<u8>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GameSessionRecord {
    pub id: String,
    pub game_id: String,
    pub game_name: String,
    pub launcher: String,
    pub ended_at: String,
    pub duration_secs: u64,
    pub peak_gpu_temp: Option<u32>,
    pub peak_ram_percent: Option<f32>,
    pub restored_resolution: Option<String>,
    #[serde(default)]
    pub health_tip: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PickedGameExecutable {
    pub full_path: String,
    pub exe_name: String,
    pub label: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanGamesResult {
    pub added_count: usize,
    pub total_games: usize,
    pub games: Vec<GameEntry>,
}

pub struct GameLibraryManager {
    games: Vec<GameEntry>,
    config_path: Option<PathBuf>,
    sessions: Vec<GameSessionRecord>,
    sessions_path: Option<PathBuf>,
}

impl GameLibraryManager {
    pub fn new(config_dir: Option<PathBuf>) -> Self {
        let config_path = config_dir.as_ref().map(|d| d.join("games_library.json"));
        let sessions_path = config_dir.map(|d| d.join("sessions_history.json"));
        let loaded = config_path
            .as_ref()
            .and_then(|p| fs::read_to_string(p).ok())
            .and_then(|raw| serde_json::from_str::<Vec<GameEntry>>(&raw).ok())
            .unwrap_or_default();
        let sessions = sessions_path
            .as_ref()
            .and_then(|p| fs::read_to_string(p).ok())
            .and_then(|raw| serde_json::from_str::<Vec<GameSessionRecord>>(&raw).ok())
            .unwrap_or_default();

        // Deduplicate by ID (fixes Steam forward/backslash duplicate bug) + enrich from Famous Games catalog
        let mut seen_ids = HashSet::new();
        let mut games = Vec::new();
        let mut changed = false;

        for mut g in loaded {
            let norm_id = g.id.to_ascii_lowercase();
            if !seen_ids.insert(norm_id) {
                changed = true;
                continue;
            }

            if let Some(appid) = g.id.strip_prefix("steam-") {
                if g.cover_url.is_none() {
                    g.cover_url = Some(steam_cover(appid));
                    changed = true;
                }
                if let Some(famous) = lookup_by_steam_appid(appid) {
                    if !g.process_name.eq_ignore_ascii_case(famous.exe_name) {
                        g.process_name = famous.exe_name.to_string();
                        changed = true;
                    }
                }
            } else if let Some(famous) = lookup_by_name_or_exe(&g.name, &g.process_name) {
                if g.cover_url.is_none() {
                    g.cover_url = famous.cover_url();
                    changed = true;
                }
                if g.process_name.is_empty() {
                    g.process_name = famous.exe_name.to_string();
                    changed = true;
                }
            }

            games.push(g);
        }

        let mgr = Self {
            games,
            config_path,
            sessions,
            sessions_path,
        };
        if changed {
            mgr.persist();
        }
        mgr
    }

    fn persist_sessions(&self) {
        if let Some(path) = &self.sessions_path {
            if let Some(parent) = path.parent() {
                let _ = fs::create_dir_all(parent);
            }
            if let Ok(json) = serde_json::to_string_pretty(&self.sessions) {
                let _ = fs::write(path, json);
            }
        }
    }

    fn persist(&self) {
        if let Some(path) = &self.config_path {
            if let Some(parent) = path.parent() {
                let _ = fs::create_dir_all(parent);
            }
            if let Ok(json) = serde_json::to_string_pretty(&self.games) {
                let _ = fs::write(path, json);
            }
        }
    }

    pub fn list(&self) -> Vec<GameEntry> {
        let mut sorted = self.games.clone();
        sorted.sort_by(|a, b| {
            b.favorite
                .cmp(&a.favorite)
                .then_with(|| b.launch_count.cmp(&a.launch_count))
                .then_with(|| a.name.to_ascii_lowercase().cmp(&b.name.to_ascii_lowercase()))
        });
        sorted
    }

    pub fn all_game_process_names(&self) -> HashSet<String> {
        self.games
            .iter()
            .map(|g| normalize_process_name(&g.process_name))
            .filter(|n| !n.is_empty())
            .collect()
    }

    pub fn get(&self, id: &str) -> Option<GameEntry> {
        self.games.iter().find(|g| g.id == id).cloned()
    }

    pub fn toggle_favorite(&mut self, id: &str) -> Result<Vec<GameEntry>, String> {
        let game = self
            .games
            .iter_mut()
            .find(|g| g.id == id)
            .ok_or_else(|| format!("Game '{id}' not found."))?;
        game.favorite = !game.favorite;
        self.persist();
        Ok(self.list())
    }

    pub fn add_custom_game(
        &mut self,
        name: String,
        launch_target: String,
        process_name: Option<String>,
        profile_id: Option<String>,
        cover_url: Option<String>,
    ) -> Result<Vec<GameEntry>, String> {
        let clean_name = name.trim().to_string();
        let clean_target = launch_target.trim().to_string();
        if clean_name.is_empty() || clean_target.is_empty() {
            return Err("Please provide both the game name and executable/URI.".to_string());
        }
        validate_launch_target(&clean_target, true)?;

        let mut proc_name = process_name
            .map(|p| normalize_process_name(&p))
            .filter(|p| !p.is_empty())
            .unwrap_or_else(|| {
                Path::new(&clean_target)
                    .file_name()
                    .and_then(|n| n.to_str())
                    .map(normalize_process_name)
                    .unwrap_or_default()
            });

        // Auto-match official cover & exact exe from Top 100 Famous Games catalog
        let mut resolved_cover = cover_url.filter(|u| !u.trim().is_empty());
        let mut resolved_profile = profile_id.filter(|p| !p.trim().is_empty());
        if let Some(famous) = lookup_by_name_or_exe(&clean_name, &proc_name) {
            if resolved_cover.is_none() {
                resolved_cover = famous.cover_url();
            }
            if proc_name.is_empty() {
                proc_name = famous.exe_name.to_string();
            }
            if resolved_profile.is_none() {
                resolved_profile = Some(famous.recommended_profile.to_string());
            }
        }

        let id = format!(
            "custom-{}",
            clean_name
                .to_ascii_lowercase()
                .chars()
                .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
                .collect::<String>()
        );

        let final_id = if self.games.iter().any(|g| g.id == id) {
            format!("{id}-{}", self.games.len() + 1)
        } else {
            id
        };

        self.games.push(GameEntry {
            id: final_id,
            name: clean_name,
            source: "custom".into(),
            launch_target: clean_target,
            process_name: proc_name,
            profile_id: resolved_profile,
            cover_url: resolved_cover,
            favorite: false,
            launch_count: 0,
            last_played_at: None,
            total_playtime_secs: 0,
            last_session_secs: 0,
            peak_gpu_temp: None,
            custom_res_width: None,
            custom_res_height: None,
            custom_res_hz: None,
            crosshair_preset: None,
            launch_args: None,
            vibrance_boost: None,
        });

        self.persist();
        Ok(self.list())
    }

    pub fn update_game(
        &mut self,
        id: &str,
        profile_id: Option<String>,
        process_name: Option<String>,
        cover_url: Option<String>,
    ) -> Result<Vec<GameEntry>, String> {
        let game = self
            .games
            .iter_mut()
            .find(|g| g.id == id)
            .ok_or_else(|| format!("Game '{id}' not found."))?;

        game.profile_id = profile_id.filter(|p| !p.trim().is_empty());
        if let Some(p) = process_name {
            game.process_name = normalize_process_name(&p);
        }
        if let Some(cover) = cover_url {
            game.cover_url = if cover.trim().is_empty() {
                None
            } else {
                Some(cover)
            };
        }

        self.persist();
        Ok(self.list())
    }

    pub fn remove_game(&mut self, id: &str) -> Result<Vec<GameEntry>, String> {
        let before = self.games.len();
        self.games.retain(|g| g.id != id);
        if self.games.len() == before {
            return Err(format!("Game '{id}' not found."));
        }
        self.persist();
        Ok(self.list())
    }

    pub fn record_launch(&mut self, id: &str) -> Option<GameEntry> {
        let game = self.games.iter_mut().find(|g| g.id == id)?;
        game.launch_count = game.launch_count.saturating_add(1);
        game.last_played_at = Some(now_epoch_string());
        let cloned = game.clone();
        self.persist();
        Some(cloned)
    }

    pub fn set_display_override(
        &mut self,
        id: &str,
        width: Option<u32>,
        height: Option<u32>,
        hz: Option<u32>,
    ) -> Result<Vec<GameEntry>, String> {
        let game = self
            .games
            .iter_mut()
            .find(|g| g.id == id)
            .ok_or_else(|| format!("Game '{id}' not found."))?;
        game.custom_res_width = width;
        game.custom_res_height = height;
        game.custom_res_hz = hz;
        self.persist();
        Ok(self.list())
    }

    pub fn find_display_override_by_exe(&self, exe_name: &str) -> Option<(u32, u32, Option<u32>)> {
        let norm = normalize_process_name(exe_name);
        if norm.is_empty() {
            return None;
        }
        self.games.iter().find_map(|g| {
            if normalize_process_name(&g.process_name) == norm {
                match (g.custom_res_width, g.custom_res_height) {
                    (Some(w), Some(h)) if w >= 1024 && h >= 720 => Some((w, h, g.custom_res_hz)),
                    _ => None,
                }
            } else {
                None
            }
        })
    }

    pub fn set_crosshair_preset(
        &mut self,
        game_id: &str,
        preset: Option<String>,
    ) -> Result<Vec<GameEntry>, String> {
        let Some(game) = self.games.iter_mut().find(|g| g.id == game_id) else {
            return Err("Game not found.".to_string());
        };
        game.crosshair_preset = preset
            .map(|p| p.trim().to_string())
            .filter(|p| !p.is_empty());
        self.persist();
        Ok(self.list())
    }

    pub fn find_crosshair_preset_by_exe(&self, exe_name: &str) -> Option<String> {
        let norm = normalize_process_name(exe_name);
        if norm.is_empty() {
            return None;
        }
        self.games.iter().find_map(|g| {
            if normalize_process_name(&g.process_name) == norm {
                g.crosshair_preset.clone()
            } else {
                None
            }
        })
    }

    pub fn set_extra_options(
        &mut self,
        game_id: &str,
        launch_args: Option<String>,
        vibrance_boost: Option<u8>,
    ) -> Result<Vec<GameEntry>, String> {
        let Some(game) = self.games.iter_mut().find(|g| g.id == game_id) else {
            return Err("Game not found.".to_string());
        };
        game.launch_args = launch_args
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        game.vibrance_boost = vibrance_boost.filter(|&v| v > 0).map(|v| v.min(100));
        self.persist();
        Ok(self.list())
    }

    pub fn find_vibrance_boost_by_exe(&self, exe_name: &str) -> Option<u8> {
        let norm = normalize_process_name(exe_name);
        if norm.is_empty() {
            return None;
        }
        self.games.iter().find_map(|g| {
            if normalize_process_name(&g.process_name) == norm {
                g.vibrance_boost.filter(|&v| v > 0)
            } else {
                None
            }
        })
    }

    pub fn list_sessions(&self) -> Vec<GameSessionRecord> {
        self.sessions.clone()
    }

    pub fn clear_sessions(&mut self) -> Vec<GameSessionRecord> {
        self.sessions.clear();
        self.persist_sessions();
        Vec::new()
    }

    pub fn record_session_end(
        &mut self,
        exe_name: &str,
        duration_secs: u64,
        peak_gpu_temp: Option<u32>,
        peak_ram_percent: Option<f32>,
        restored_resolution: Option<String>,
    ) -> Option<GameSessionRecord> {
        if duration_secs < 10 {
            return None;
        }
        let norm = normalize_process_name(exe_name);
        if norm.is_empty() {
            return None;
        }
        let ended_at = now_epoch_string();
        let (game_id, game_name, launcher) = if let Some(game) = self
            .games
            .iter_mut()
            .find(|g| normalize_process_name(&g.process_name) == norm)
        {
            game.total_playtime_secs = game.total_playtime_secs.saturating_add(duration_secs);
            game.last_session_secs = duration_secs;
            game.last_played_at = Some(ended_at.clone());
            if let Some(t) = peak_gpu_temp {
                game.peak_gpu_temp = Some(game.peak_gpu_temp.map(|prev| prev.max(t)).unwrap_or(t));
            }
            let info = (game.id.clone(), game.name.clone(), game.source.clone());
            self.persist();
            info
        } else {
            (
                format!("exe-{norm}"),
                exe_name.trim_end_matches(".exe").to_string(),
                "custom".to_string(),
            )
        };

        let health_tip = if let Some(t) = peak_gpu_temp {
            if t >= 86 {
                Some(format!(
                    "Thermal Alert: GPU hit {t}°C — consider cleaning dust filters or raising fan curve."
                ))
            } else if peak_ram_percent.unwrap_or(0.0) >= 92.0 {
                Some(format!(
                    "RAM Pressure: peaked at {:.0}% — enable Auto-RAM Guard in Settings.",
                    peak_ram_percent.unwrap_or(92.0)
                ))
            } else {
                None
            }
        } else if peak_ram_percent.unwrap_or(0.0) >= 92.0 {
            Some(format!(
                "RAM Pressure: peaked at {:.0}% — enable Auto-RAM Guard in Settings.",
                peak_ram_percent.unwrap_or(92.0)
            ))
        } else {
            None
        };

        let record = GameSessionRecord {
            id: format!("sess-{ended_at}"),
            game_id,
            game_name,
            launcher,
            ended_at,
            duration_secs,
            peak_gpu_temp,
            peak_ram_percent,
            restored_resolution,
            health_tip,
        };
        self.sessions.insert(0, record.clone());
        self.sessions.truncate(20);
        self.persist_sessions();
        Some(record)
    }

    pub fn scan_and_merge(&mut self) -> ScanGamesResult {
        let detected = win_games::scan_installed_games();
        let mut existing_ids: HashSet<String> = self
            .games
            .iter()
            .map(|g| g.id.to_ascii_lowercase())
            .collect();
        let mut added_count = 0usize;

        for game in detected {
            let key = game.id.to_ascii_lowercase();
            if existing_ids.insert(key) {
                self.games.push(game);
                added_count += 1;
            }
        }

        if added_count > 0 {
            self.persist();
        }

        let list = self.list();
        ScanGamesResult {
            added_count,
            total_games: list.len(),
            games: list,
        }
    }
}

pub fn get_famous_games_catalog() -> Vec<FamousGameCatalogItem> {
    catalog_items()
}

fn now_epoch_string() -> String {
    use std::time::{SystemTime, UNIX_EPOCH};
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    format!("{secs}")
}

pub fn launch_target_as_user(target: &str, launch_args: Option<&str>) -> Result<(), String> {
    win_games::launch_target_as_user(target, launch_args)
}

pub fn pick_game_executable() -> Result<Option<PickedGameExecutable>, String> {
    win_games::pick_game_executable()
}

// ---------------------------------------------------------------------------
// Windows Implementation (Steam + Epic + Riot Games)
// ---------------------------------------------------------------------------

#[cfg(windows)]
mod win_games {
    use super::*;
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
    use winreg::RegKey;

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    fn canonical_path_key(p: &Path) -> String {
        p.to_string_lossy()
            .replace('/', "\\")
            .trim_end_matches('\\')
            .to_ascii_lowercase()
    }

    fn extract_vdf_value(content: &str, key: &str) -> Option<String> {
        let needle = format!("\"{}\"", key.to_ascii_lowercase());
        for line in content.lines() {
            let trimmed = line.trim();
            if trimmed.to_ascii_lowercase().starts_with(&needle) {
                let parts: Vec<&str> = trimmed.split('"').collect();
                if parts.len() >= 4 {
                    return Some(parts[3].replace("\\\\", "\\"));
                }
            }
        }
        None
    }

    fn is_ignored_helper_exe(lower_name: &str) -> bool {
        let bad_tokens = [
            "unins",
            "crash",
            "redist",
            "vcredist",
            "dxsetup",
            "dotnet",
            "setup",
            "installer",
            "updater",
            "easyanticheat",
            "battleye",
            "beclient",
            "beservice",
            "anticheat",
            "cefprocess",
            "webhelper",
            "report",
            "ueprereq",
            "vconsole",
            "steamservice",
        ];
        bad_tokens.iter().any(|tok| lower_name.contains(tok))
    }

    fn guess_main_exe(install_dir: &Path) -> String {
        let mut best: Option<(u64, String)> = None;
        let mut stack: Vec<(PathBuf, usize)> = vec![(install_dir.to_path_buf(), 0)];

        while let Some((dir, depth)) = stack.pop() {
            if depth > 3 {
                continue;
            }
            let Ok(entries) = fs::read_dir(&dir) else {
                continue;
            };
            for entry in entries.flatten() {
                let path = entry.path();
                if path.is_dir() {
                    if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
                        let lower = name.to_ascii_lowercase();
                        if !lower.contains("redist") && !lower.contains("directx") {
                            stack.push((path, depth + 1));
                        }
                    }
                } else if path
                    .extension()
                    .and_then(|e| e.to_str())
                    .map(|e| e.eq_ignore_ascii_case("exe"))
                    .unwrap_or(false)
                {
                    if let Some(fname) = path.file_name().and_then(|n| n.to_str()) {
                        let lower = fname.to_ascii_lowercase();
                        if is_ignored_helper_exe(&lower) {
                            continue;
                        }
                        let size = entry.metadata().map(|m| m.len()).unwrap_or(0);
                        let score = if lower.contains("shipping") {
                            size.saturating_add(500_000_000)
                        } else {
                            size
                        };
                        if best.as_ref().map(|(s, _)| score > *s).unwrap_or(true) {
                            best = Some((score, lower));
                        }
                    }
                }
            }
        }

        best.map(|(_, name)| name).unwrap_or_default()
    }

    fn scan_steam_games() -> Vec<GameEntry> {
        let mut games = Vec::new();
        let mut seen_appids = HashSet::new();

        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let steam_root = hkcu
            .open_subkey(r"SOFTWARE\Valve\Steam")
            .ok()
            .and_then(|k| k.get_value::<String, _>("SteamPath").ok())
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from(r"C:\Program Files (x86)\Steam"));

        // Deduplicate library paths case-insensitively with normalized slashes
        let mut seen_libs = HashSet::new();
        let mut library_paths: Vec<PathBuf> = Vec::new();
        let root_key = canonical_path_key(&steam_root);
        if seen_libs.insert(root_key) {
            library_paths.push(steam_root.clone());
        }

        let vdf_path = steam_root.join("steamapps").join("libraryfolders.vdf");
        if let Ok(vdf) = fs::read_to_string(&vdf_path) {
            for line in vdf.lines() {
                let trimmed = line.trim();
                if trimmed.to_ascii_lowercase().starts_with("\"path\"") {
                    let parts: Vec<&str> = trimmed.split('"').collect();
                    if parts.len() >= 4 {
                        let p = PathBuf::from(parts[3].replace("\\\\", "\\"));
                        let key = canonical_path_key(&p);
                        if seen_libs.insert(key) {
                            library_paths.push(p);
                        }
                    }
                }
            }
        }

        let ignored_appids: HashSet<&str> = ["228980", "1070560", "1391110", "1628350"]
            .into_iter()
            .collect();

        for lib in library_paths {
            let steamapps = lib.join("steamapps");
            let Ok(entries) = fs::read_dir(&steamapps) else {
                continue;
            };
            for entry in entries.flatten() {
                let path = entry.path();
                let Some(fname) = path.file_name().and_then(|n| n.to_str()) else {
                    continue;
                };
                if !fname.starts_with("appmanifest_") || !fname.ends_with(".acf") {
                    continue;
                }
                let Ok(content) = fs::read_to_string(&path) else {
                    continue;
                };
                let Some(appid) = extract_vdf_value(&content, "appid") else {
                    continue;
                };
                if ignored_appids.contains(appid.as_str()) || !seen_appids.insert(appid.clone()) {
                    continue;
                }
                let Some(name) = extract_vdf_value(&content, "name") else {
                    continue;
                };
                let lower_name = name.to_ascii_lowercase();
                if lower_name.contains("steamworks")
                    || lower_name.contains("proton ")
                    || lower_name.contains("steam linux runtime")
                    || lower_name.contains("dedicated server")
                {
                    continue;
                }

                let famous = lookup_by_steam_appid(&appid);
                let install_dir_name = extract_vdf_value(&content, "installdir").unwrap_or_default();

                let process_name = if let Some(f) = famous {
                    f.exe_name.to_string()
                } else if !install_dir_name.is_empty() {
                    let game_dir = steamapps.join("common").join(install_dir_name);
                    guess_main_exe(&game_dir)
                } else {
                    String::new()
                };

                games.push(GameEntry {
                    id: format!("steam-{appid}"),
                    name,
                    source: "steam".into(),
                    launch_target: format!("steam://rungameid/{appid}"),
                    process_name,
                    profile_id: famous.map(|f| f.recommended_profile.to_string()),
                    cover_url: Some(steam_cover(&appid)),
                    favorite: false,
                    launch_count: 0,
                    last_played_at: None,
                    total_playtime_secs: 0,
                    last_session_secs: 0,
                    peak_gpu_temp: None,
            custom_res_width: None,
            custom_res_height: None,
            custom_res_hz: None,
            crosshair_preset: None,
            launch_args: None,
            vibrance_boost: None,
                });
            }
        }

        games
    }

    #[derive(Deserialize)]
    struct EpicManifest {
        #[serde(rename = "DisplayName")]
        display_name: Option<String>,
        #[serde(rename = "LaunchExecutable")]
        launch_executable: Option<String>,
        #[serde(rename = "CatalogNamespace")]
        catalog_namespace: Option<String>,
        #[serde(rename = "CatalogItemId")]
        catalog_item_id: Option<String>,
        #[serde(rename = "AppName")]
        app_name: Option<String>,
        #[serde(rename = "bIsIncompleteInstall")]
        is_incomplete: Option<bool>,
    }

    fn scan_epic_games() -> Vec<GameEntry> {
        let mut games = Vec::new();
        let manifests_dir = PathBuf::from(r"C:\ProgramData\Epic\EpicGamesLauncher\Data\Manifests");
        let Ok(entries) = fs::read_dir(&manifests_dir) else {
            return games;
        };

        for entry in entries.flatten() {
            let path = entry.path();
            if path.extension().and_then(|e| e.to_str()) != Some("item") {
                continue;
            }
            let Ok(raw) = fs::read_to_string(&path) else {
                continue;
            };
            let Ok(m) = serde_json::from_str::<EpicManifest>(&raw) else {
                continue;
            };
            if m.is_incomplete == Some(true) {
                continue;
            }

            let (Some(name), Some(ns), Some(item_id), Some(app_name)) = (
                m.display_name,
                m.catalog_namespace,
                m.catalog_item_id,
                m.app_name,
            ) else {
                continue;
            };

            let raw_exe = m
                .launch_executable
                .as_deref()
                .and_then(|p| Path::new(p).file_name())
                .and_then(|n| n.to_str())
                .map(normalize_process_name)
                .unwrap_or_default();

            let famous = lookup_by_name_or_exe(&name, &raw_exe);

            games.push(GameEntry {
                id: format!("epic-{app_name}"),
                name,
                source: "epic".into(),
                launch_target: format!(
                    "com.epicgames.launcher://apps/{ns}%3A{item_id}%3A{app_name}?action=launch&silent=true"
                ),
                process_name: if !raw_exe.is_empty() {
                    raw_exe
                } else {
                    famous.map(|f| f.exe_name.to_string()).unwrap_or_default()
                },
                profile_id: famous.map(|f| f.recommended_profile.to_string()),
                cover_url: famous.and_then(|f| f.cover_url()),
                favorite: false,
                launch_count: 0,
                last_played_at: None,
                total_playtime_secs: 0,
                last_session_secs: 0,
                peak_gpu_temp: None,
            custom_res_width: None,
            custom_res_height: None,
            custom_res_hz: None,
            crosshair_preset: None,
            launch_args: None,
            vibrance_boost: None,
            });
        }

        games
    }

    fn scan_riot_games() -> Vec<GameEntry> {
        let mut games = Vec::new();
        let installs_file = PathBuf::from(r"C:\ProgramData\Riot Games\RiotClientInstalls.json");
        let riot_client_exe = fs::read_to_string(&installs_file)
            .ok()
            .and_then(|raw| serde_json::from_str::<serde_json::Value>(&raw).ok())
            .and_then(|v| {
                v.get("rc_live")
                    .or_else(|| v.get("rc_default"))
                    .and_then(|s| s.as_str())
                    .map(|s| s.to_string())
            })
            .filter(|p| Path::new(p).exists());

        let Some(client_path) = riot_client_exe else {
            return games;
        };

        // Detect VALORANT
        let valorant_exists = [
            r"C:\Riot Games\VALORANT\live\VALORANT.exe",
            r"D:\Riot Games\VALORANT\live\VALORANT.exe",
        ]
        .iter()
        .any(|p| Path::new(p).exists());

        if valorant_exists {
            let famous = lookup_by_name_or_exe("VALORANT", "valorant-win64-shipping.exe");
            games.push(GameEntry {
                id: "riot-valorant".into(),
                name: "VALORANT".into(),
                source: "riot".into(),
                launch_target: client_path.clone(),
                process_name: "valorant-win64-shipping.exe".into(),
                profile_id: Some("competitive-fps".into()),
                cover_url: famous.and_then(|f| f.cover_url()),
                favorite: false,
                launch_count: 0,
                last_played_at: None,
                total_playtime_secs: 0,
                last_session_secs: 0,
                peak_gpu_temp: None,
            custom_res_width: None,
            custom_res_height: None,
            custom_res_hz: None,
            crosshair_preset: None,
            launch_args: None,
            vibrance_boost: None,
            });
        }

        // Detect League of Legends
        let lol_exists = [
            r"C:\Riot Games\League of Legends\LeagueClient.exe",
            r"D:\Riot Games\League of Legends\LeagueClient.exe",
        ]
        .iter()
        .any(|p| Path::new(p).exists());

        if lol_exists {
            let famous = lookup_by_name_or_exe("League of Legends", "league of legends.exe");
            games.push(GameEntry {
                id: "riot-lol".into(),
                name: "League of Legends".into(),
                source: "riot".into(),
                launch_target: client_path,
                process_name: "league of legends.exe".into(),
                profile_id: Some("competitive-fps".into()),
                cover_url: famous.and_then(|f| f.cover_url()),
                favorite: false,
                launch_count: 0,
                last_played_at: None,
                total_playtime_secs: 0,
                last_session_secs: 0,
                peak_gpu_temp: None,
            custom_res_width: None,
            custom_res_height: None,
            custom_res_hz: None,
            crosshair_preset: None,
            launch_args: None,
            vibrance_boost: None,
            });
        }

        games
    }

    fn make_detected_game(
        id: String,
        name: String,
        source: &str,
        launch_target: String,
        raw_exe: String,
    ) -> GameEntry {
        let famous = lookup_by_name_or_exe(&name, &raw_exe);
        GameEntry {
            id,
            name,
            source: source.to_string(),
            launch_target,
            process_name: if !raw_exe.is_empty() {
                raw_exe
            } else {
                famous.map(|f| f.exe_name.to_string()).unwrap_or_default()
            },
            profile_id: famous.map(|f| f.recommended_profile.to_string()),
            cover_url: famous.and_then(|f| f.cover_url()),
            favorite: false,
            launch_count: 0,
            last_played_at: None,
            total_playtime_secs: 0,
            last_session_secs: 0,
            peak_gpu_temp: None,
            custom_res_width: None,
            custom_res_height: None,
            custom_res_hz: None,
            crosshair_preset: None,
            launch_args: None,
            vibrance_boost: None,
        }
    }

    fn scan_ubisoft_games() -> Vec<GameEntry> {
        let mut games = Vec::new();
        let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
        let Ok(installs) = hklm.open_subkey(r"SOFTWARE\WOW6432Node\Ubisoft\Launcher\Installs")
        else {
            return games;
        };

        for id_res in installs.enum_keys() {
            let Ok(ubi_id) = id_res else { continue };
            let Ok(sub) = installs.open_subkey(&ubi_id) else {
                continue;
            };
            let Ok(install_dir) = sub.get_value::<String, _>("InstallDir") else {
                continue;
            };
            let dir_path = PathBuf::from(&install_dir);
            if !dir_path.exists() {
                continue;
            }
            let name = dir_path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("Ubisoft Game")
                .to_string();
            let exe = guess_main_exe(&dir_path);
            games.push(make_detected_game(
                format!("ubisoft-{ubi_id}"),
                name,
                "ubisoft",
                format!("uplay://launch/{ubi_id}/0"),
                exe,
            ));
        }
        games
    }

    fn scan_gog_games() -> Vec<GameEntry> {
        let mut games = Vec::new();
        let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
        let Ok(root) = hklm.open_subkey(r"SOFTWARE\WOW6432Node\GOG.com\Games") else {
            return games;
        };

        for id_res in root.enum_keys() {
            let Ok(gog_id) = id_res else { continue };
            let Ok(sub) = root.open_subkey(&gog_id) else {
                continue;
            };
            let Ok(name) = sub.get_value::<String, _>("gameName") else {
                continue;
            };
            let exe_full = sub.get_value::<String, _>("exe").unwrap_or_default();
            if exe_full.is_empty() || !Path::new(&exe_full).exists() {
                continue;
            }
            let exe_name = Path::new(&exe_full)
                .file_name()
                .and_then(|n| n.to_str())
                .map(normalize_process_name)
                .unwrap_or_default();
            games.push(make_detected_game(
                format!("gog-{gog_id}"),
                name,
                "gog",
                exe_full,
                exe_name,
            ));
        }
        games
    }

    fn scan_battlenet_and_ea_games() -> Vec<GameEntry> {
        let mut games = Vec::new();
        let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
        let roots = [
            r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall",
            r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall",
        ];

        for root_path in roots {
            let Ok(uninstall) = hklm.open_subkey(root_path) else {
                continue;
            };
            for key_res in uninstall.enum_keys() {
                let Ok(sub_name) = key_res else { continue };
                let Ok(sub) = uninstall.open_subkey(&sub_name) else {
                    continue;
                };
                let publisher = sub
                    .get_value::<String, _>("Publisher")
                    .unwrap_or_default()
                    .to_ascii_lowercase();
                let display_name = sub.get_value::<String, _>("DisplayName").unwrap_or_default();
                let install_loc = sub
                    .get_value::<String, _>("InstallLocation")
                    .unwrap_or_default();

                if display_name.is_empty() || install_loc.is_empty() {
                    continue;
                }
                let lower_dn = display_name.to_ascii_lowercase();
                if lower_dn.contains("battle.net")
                    || lower_dn.contains("ea app")
                    || lower_dn.contains("origin")
                    || lower_dn.contains("anticheat")
                {
                    continue;
                }

                let source = if publisher.contains("blizzard") {
                    "battlenet"
                } else if publisher.contains("electronic arts") {
                    "ea"
                } else {
                    continue;
                };

                let dir = PathBuf::from(&install_loc);
                if !dir.exists() {
                    continue;
                }
                let exe = guess_main_exe(&dir);
                let launch_exe = if !exe.is_empty() {
                    let candidate = dir.join(&exe);
                    if candidate.exists() {
                        candidate.to_string_lossy().to_string()
                    } else {
                        install_loc.clone()
                    }
                } else {
                    install_loc.clone()
                };

                let slug: String = display_name
                    .to_ascii_lowercase()
                    .chars()
                    .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
                    .collect();

                games.push(make_detected_game(
                    format!("{source}-{slug}"),
                    display_name,
                    source,
                    launch_exe,
                    exe,
                ));
            }
        }
        games
    }

    fn scan_xbox_gamepass_games() -> Vec<GameEntry> {
        let mut games = Vec::new();
        let candidate_roots = [r"C:\XboxGames", r"D:\XboxGames", r"E:\XboxGames"];

        for root in candidate_roots {
            let Ok(entries) = fs::read_dir(root) else {
                continue;
            };
            for entry in entries.flatten() {
                let path = entry.path();
                if !path.is_dir() {
                    continue;
                }
                let Some(folder_name) = path.file_name().and_then(|n| n.to_str()) else {
                    continue;
                };
                if folder_name.starts_with('.') {
                    continue;
                }
                let content_dir = path.join("Content");
                let scan_dir = if content_dir.exists() {
                    content_dir
                } else {
                    path.clone()
                };
                let exe = guess_main_exe(&scan_dir);
                if exe.is_empty() {
                    continue;
                }
                let launch_path = scan_dir.join(&exe);
                let launch_target = if launch_path.exists() {
                    launch_path.to_string_lossy().to_string()
                } else {
                    scan_dir.to_string_lossy().to_string()
                };

                let slug: String = folder_name
                    .to_ascii_lowercase()
                    .chars()
                    .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
                    .collect();

                games.push(make_detected_game(
                    format!("xbox-{slug}"),
                    folder_name.to_string(),
                    "xbox",
                    launch_target,
                    exe,
                ));
            }
        }
        games
    }

    pub fn scan_installed_games() -> Vec<GameEntry> {
        let mut all = scan_steam_games();
        all.extend(scan_epic_games());
        all.extend(scan_riot_games());
        all.extend(scan_xbox_gamepass_games());
        all.extend(scan_battlenet_and_ea_games());
        all.extend(scan_ubisoft_games());
        all.extend(scan_gog_games());
        all
    }

    fn system_explorer_path() -> PathBuf {
        let root = std::env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".to_string());
        PathBuf::from(root).join("explorer.exe")
    }

    /// Launches a local `.exe` with optional arguments under the non-elevated desktop user's
    /// medium-integrity token (duplicated from the desktop Shell window / explorer.exe) so games
    /// never inherit ZeroNoise's Administrator token.
    fn spawn_deelevated_exe(exe_path: &str, args: Option<&str>) -> Result<(), String> {
        use std::ffi::OsStr;
        use std::os::windows::ffi::OsStrExt;
        use windows::core::{PCWSTR, PWSTR};
        use windows::Win32::Foundation::{CloseHandle, HANDLE};
        use windows::Win32::Security::{
            DuplicateTokenEx, SecurityImpersonation, TokenPrimary, TOKEN_ASSIGN_PRIMARY,
            TOKEN_DUPLICATE, TOKEN_QUERY,
        };
        use windows::Win32::System::Threading::{
            CreateProcessWithTokenW, OpenProcess, OpenProcessToken, CREATE_UNICODE_ENVIRONMENT,
            LOGON_WITH_PROFILE, PROCESS_INFORMATION, PROCESS_QUERY_LIMITED_INFORMATION,
            STARTUPINFOW,
        };
        use windows::Win32::UI::WindowsAndMessaging::{GetShellWindow, GetWindowThreadProcessId};

        fn to_wide(s: &str) -> Vec<u16> {
            OsStr::new(s).encode_wide().chain(Some(0)).collect()
        }

        unsafe {
            let shell_hwnd = GetShellWindow();
            if shell_hwnd.0.is_null() {
                return Err("Desktop shell window unavailable for de-elevated launch.".to_string());
            }
            let mut shell_pid: u32 = 0;
            GetWindowThreadProcessId(shell_hwnd, Some(&mut shell_pid));
            if shell_pid == 0 {
                return Err("Could not resolve desktop shell PID.".to_string());
            }

            let shell_proc = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, shell_pid)
                .map_err(|e| format!("OpenProcess(shell) failed: {e}"))?;

            let mut shell_token = HANDLE::default();
            let open_tok = OpenProcessToken(shell_proc, TOKEN_DUPLICATE | TOKEN_QUERY, &mut shell_token);
            let _ = CloseHandle(shell_proc);
            open_tok.map_err(|e| format!("OpenProcessToken(shell) failed: {e}"))?;

            let mut primary_token = HANDLE::default();
            let dup = DuplicateTokenEx(
                shell_token,
                TOKEN_ASSIGN_PRIMARY | TOKEN_DUPLICATE | TOKEN_QUERY,
                None,
                SecurityImpersonation,
                TokenPrimary,
                &mut primary_token,
            );
            let _ = CloseHandle(shell_token);
            dup.map_err(|e| format!("DuplicateTokenEx failed: {e}"))?;

            let cmd_str = match args {
                Some(a) if !a.trim().is_empty() => format!("\"{exe_path}\" {}", a.trim()),
                _ => format!("\"{exe_path}\""),
            };
            let mut cmd_wide = to_wide(&cmd_str);
            let app_wide = to_wide(exe_path);
            let cwd_wide = Path::new(exe_path)
                .parent()
                .and_then(|p| p.to_str())
                .map(to_wide);

            let mut si = STARTUPINFOW::default();
            si.cb = std::mem::size_of::<STARTUPINFOW>() as u32;
            let mut pi = PROCESS_INFORMATION::default();

            let res = CreateProcessWithTokenW(
                primary_token,
                LOGON_WITH_PROFILE,
                PCWSTR(app_wide.as_ptr()),
                PWSTR(cmd_wide.as_mut_ptr()),
                CREATE_UNICODE_ENVIRONMENT,
                None,
                cwd_wide
                    .as_ref()
                    .map(|w| PCWSTR(w.as_ptr()))
                    .unwrap_or(PCWSTR::null()),
                &si,
                &mut pi,
            );
            let _ = CloseHandle(primary_token);

            if let Err(e) = res {
                return Err(format!("Failed to launch game as standard user: {e}"));
            }
            if !pi.hProcess.is_invalid() {
                let _ = CloseHandle(pi.hProcess);
            }
            if !pi.hThread.is_invalid() {
                let _ = CloseHandle(pi.hThread);
            }
            Ok(())
        }
    }

    pub fn launch_target_as_user(target: &str, launch_args: Option<&str>) -> Result<(), String> {
        super::validate_launch_target(target, false)?;
        let extra = launch_args.map(|s| s.trim()).filter(|s| !s.is_empty());
        let explorer = system_explorer_path();
        if let Some(args) = extra {
            if target.starts_with("steam://rungameid/") {
                // Steam URI protocol supports `steam://rungameid/<id>//<args>`
                let combined = format!("{target}//{args}");
                Command::new(&explorer)
                    .arg(&combined)
                    .spawn()
                    .map_err(|e| format!("Failed to launch Steam game with args: {e}"))?;
                return Ok(());
            } else if Path::new(target).is_file() {
                return spawn_deelevated_exe(target, Some(args));
            }
        }
        if Path::new(target).is_file() && target.to_ascii_lowercase().ends_with(".exe") {
            if spawn_deelevated_exe(target, None).is_ok() {
                return Ok(());
            }
        }
        Command::new(&explorer)
            .arg(target)
            .spawn()
            .map_err(|e| format!("Failed to launch game: {e}"))?;
        Ok(())
    }

    pub fn pick_game_executable() -> Result<Option<PickedGameExecutable>, String> {
        let script = r#"
Add-Type -AssemblyName System.Windows.Forms
$dlg = New-Object System.Windows.Forms.OpenFileDialog
$dlg.Title = 'ZeroNoise — Select Game Executable (.exe)'
$dlg.Filter = 'Executables (*.exe)|*.exe'
$dlg.CheckFileExists = $true
$dlg.Multiselect = $false
if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
    Write-Output $dlg.FileName
}
"#;

        let out = Command::new("powershell.exe")
            .args([
                "-NoProfile",
                "-STA",
                "-ExecutionPolicy",
                "Bypass",
                "-Command",
                script,
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| format!("Could not open file picker: {e}"))?;

        if !out.status.success() {
            return Err("File picker was interrupted.".to_string());
        }

        let selected = String::from_utf8_lossy(&out.stdout).trim().to_string();
        if selected.is_empty() {
            return Ok(None);
        }

        let path = Path::new(&selected);
        let exe_name = path
            .file_name()
            .and_then(|n| n.to_str())
            .ok_or_else(|| "Invalid executable selected.".to_string())?
            .to_ascii_lowercase();

        let label = path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or(&exe_name)
            .to_string();

        Ok(Some(PickedGameExecutable {
            full_path: selected,
            exe_name,
            label,
        }))
    }
}

#[cfg(not(windows))]
mod win_games {
    use super::*;

    pub fn scan_installed_games() -> Vec<GameEntry> {
        Vec::new()
    }
    pub fn launch_target_as_user(_target: &str, _launch_args: Option<&str>) -> Result<(), String> {
        Err("Game launcher is only available on Windows.".to_string())
    }
    pub fn pick_game_executable() -> Result<Option<PickedGameExecutable>, String> {
        Ok(None)
    }
}
