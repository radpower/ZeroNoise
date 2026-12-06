//! Ultra-lightweight Auto-Trigger engine for Game / Focus Mode.
//!
//! Uses Win32 `CreateToolhelp32Snapshot` (reading only process executable names
//! without opening individual process handles) every 3 seconds when enabled.
//! When disabled or when no triggers are active, the watcher thread blocks
//! completely on a `Condvar` (0 wakeups/sec, ~0% CPU).

use crate::games::GameLibraryManager;
use crate::gaming_boost::GamingBoostManager;
use crate::gpu::sample_gpu;
use crate::process_control::FocusModeManager;
use crate::safety::normalize_process_name;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

const TRIGGER_SCAN_INTERVAL_MS: u64 = 3000;
const LAUNCH_GRACE_SECS: u64 = 60;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutoTriggerEntry {
    pub exe_name: String,
    pub label: String,
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PersistedTriggerConfig {
    enabled: bool,
    triggers: Vec<AutoTriggerEntry>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AutoTriggerStatus {
    pub enabled: bool,
    pub watching: bool,
    pub active_trigger: Option<String>,
    pub triggers: Vec<AutoTriggerEntry>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PickedExecutable {
    pub exe_name: String,
    pub label: String,
}

struct AutoTriggerInner {
    enabled: bool,
    shutdown: bool,
    active_trigger: Option<String>,
    /// Tracks a game launched directly from ZeroNoise (waits up to 60s for process spawn, then auto-restores on exit)
    launched_grace_until: Option<Instant>,
    launched_seen_running: bool,
    triggers: Vec<AutoTriggerEntry>,
    config_path: Option<PathBuf>,
}

impl AutoTriggerInner {
    fn is_watching(&self) -> bool {
        self.active_trigger.is_some() || (self.enabled && self.triggers.iter().any(|t| t.enabled))
    }

    fn status(&self) -> AutoTriggerStatus {
        AutoTriggerStatus {
            enabled: self.enabled,
            watching: self.is_watching(),
            active_trigger: self.active_trigger.clone(),
            triggers: self.triggers.clone(),
        }
    }

    fn persist(&self) {
        if let Some(path) = &self.config_path {
            if let Some(parent) = path.parent() {
                let _ = fs::create_dir_all(parent);
            }
            let data = PersistedTriggerConfig {
                enabled: self.enabled,
                triggers: self.triggers.clone(),
            };
            if let Ok(json) = serde_json::to_string_pretty(&data) {
                let _ = fs::write(path, json);
            }
        }
    }
}

pub struct AutoTriggerController {
    inner: Mutex<AutoTriggerInner>,
    wakeup: Condvar,
}

fn default_triggers() -> Vec<AutoTriggerEntry> {
    vec![
        AutoTriggerEntry {
            exe_name: "cs2.exe".into(),
            label: "Counter-Strike 2".into(),
            enabled: false,
        },
        AutoTriggerEntry {
            exe_name: "valorant-win64-shipping.exe".into(),
            label: "VALORANT".into(),
            enabled: false,
        },
        AutoTriggerEntry {
            exe_name: "cyberpunk2077.exe".into(),
            label: "Cyberpunk 2077".into(),
            enabled: false,
        },
        AutoTriggerEntry {
            exe_name: "blender.exe".into(),
            label: "Blender".into(),
            enabled: false,
        },
    ]
}

fn canonicalize_exe_name(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Please enter a valid executable name (e.g. game.exe).".to_string());
    }

    let base = Path::new(trimmed)
        .file_name()
        .and_then(|f| f.to_str())
        .unwrap_or(trimmed);

    let norm = normalize_process_name(base);
    if norm.is_empty() {
        return Err("Invalid executable name.".to_string());
    }

    let canonical = if norm.ends_with(".exe") {
        norm
    } else {
        format!("{norm}.exe")
    };

    if canonical == "zeronoise.exe" {
        return Err("Cannot use zeronoise.exe itself as an Auto-Trigger.".to_string());
    }

    Ok(canonical)
}

impl AutoTriggerController {
    pub fn new(config_dir: Option<PathBuf>) -> Self {
        let config_path = config_dir.map(|dir| dir.join("auto_triggers.json"));
        let loaded = config_path
            .as_ref()
            .and_then(|path| fs::read_to_string(path).ok())
            .and_then(|raw| serde_json::from_str::<PersistedTriggerConfig>(&raw).ok());

        let (enabled, triggers) = match loaded {
            Some(cfg) => (cfg.enabled, cfg.triggers),
            None => (true, default_triggers()),
        };

        Self {
            inner: Mutex::new(AutoTriggerInner {
                enabled,
                shutdown: false,
                active_trigger: None,
                launched_grace_until: None,
                launched_seen_running: false,
                triggers,
                config_path,
            }),
            wakeup: Condvar::new(),
        }
    }

    pub fn status(&self) -> AutoTriggerStatus {
        let guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        guard.status()
    }

    /// Returns all configured trigger executable names (normalized) so Focus Mode / RAM trim
    /// NEVER open handles to any game executable (100% Anti-Cheat Safe).
    pub fn all_trigger_exe_names(&self) -> HashSet<String> {
        let guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        guard
            .triggers
            .iter()
            .map(|t| normalize_process_name(&t.exe_name))
            .collect()
    }

    pub fn set_enabled(&self, enabled: bool) -> AutoTriggerStatus {
        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        guard.enabled = enabled;
        if !enabled {
            guard.active_trigger = None;
        }
        guard.persist();
        self.wakeup.notify_all();
        guard.status()
    }

    pub fn clear_active_trigger(&self) -> AutoTriggerStatus {
        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        guard.active_trigger = None;
        guard.launched_grace_until = None;
        guard.launched_seen_running = false;
        guard.status()
    }

    /// Arms monitoring for a game launched directly from the ZeroNoise Game Library.
    /// Waits up to 60s for the executable to appear (e.g. Steam/Epic startup), then auto-restores when it closes.
    pub fn arm_launched_game(&self, exe_name: &str) -> AutoTriggerStatus {
        let norm = normalize_process_name(exe_name);
        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        if !norm.is_empty() {
            guard.active_trigger = Some(norm);
            guard.launched_grace_until = Some(Instant::now() + Duration::from_secs(LAUNCH_GRACE_SECS));
            guard.launched_seen_running = false;
            self.wakeup.notify_all();
        }
        guard.status()
    }

    pub fn add_trigger(
        &self,
        exe_name: &str,
        label: Option<String>,
    ) -> Result<AutoTriggerStatus, String> {
        let canonical = canonicalize_exe_name(exe_name)?;
        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());

        if let Some(existing) = guard
            .triggers
            .iter_mut()
            .find(|t| normalize_process_name(&t.exe_name) == canonical)
        {
            existing.enabled = true;
            if let Some(custom_label) = label.filter(|l| !l.trim().is_empty()) {
                existing.label = custom_label.trim().to_string();
            }
            guard.persist();
            self.wakeup.notify_all();
            return Ok(guard.status());
        }

        let clean_label = label
            .map(|l| l.trim().to_string())
            .filter(|l| !l.is_empty())
            .unwrap_or_else(|| canonical.trim_end_matches(".exe").to_string());

        guard.triggers.push(AutoTriggerEntry {
            exe_name: canonical,
            label: clean_label,
            enabled: true,
        });
        guard.persist();
        self.wakeup.notify_all();
        Ok(guard.status())
    }

    pub fn set_item_enabled(
        &self,
        exe_name: &str,
        enabled: bool,
    ) -> Result<AutoTriggerStatus, String> {
        let norm = normalize_process_name(exe_name);
        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());

        if let Some(item) = guard
            .triggers
            .iter_mut()
            .find(|t| normalize_process_name(&t.exe_name) == norm)
        {
            item.enabled = enabled;
            if !enabled && guard.active_trigger.as_deref() == Some(norm.as_str()) {
                guard.active_trigger = None;
            }
            guard.persist();
            self.wakeup.notify_all();
            Ok(guard.status())
        } else {
            Err(format!("Auto-Trigger '{exe_name}' not found."))
        }
    }

    pub fn remove_trigger(&self, exe_name: &str) -> Result<AutoTriggerStatus, String> {
        let norm = normalize_process_name(exe_name);
        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        let before = guard.triggers.len();
        guard
            .triggers
            .retain(|t| normalize_process_name(&t.exe_name) != norm);

        if guard.triggers.len() == before {
            return Err(format!("Auto-Trigger '{exe_name}' not found."));
        }

        if guard.active_trigger.as_deref() == Some(norm.as_str()) {
            guard.active_trigger = None;
        }
        guard.persist();
        self.wakeup.notify_all();
        Ok(guard.status())
    }

    pub fn shutdown(&self) {
        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        guard.shutdown = true;
        guard.enabled = false;
        self.wakeup.notify_all();
    }
}

/// Enumerates currently running `.exe` names using Win32 ToolHelp32 (~0.15ms, zero process handles).
#[cfg(windows)]
fn snapshot_running_exe_names() -> HashSet<String> {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
        TH32CS_SNAPPROCESS,
    };

    let mut names = HashSet::new();

    unsafe {
        let Ok(snapshot) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
            return names;
        };

        let mut entry = PROCESSENTRY32W {
            dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };

        if Process32FirstW(snapshot, &mut entry).is_ok() {
            loop {
                let nul_pos = entry
                    .szExeFile
                    .iter()
                    .position(|&c| c == 0)
                    .unwrap_or(entry.szExeFile.len());
                let exe = String::from_utf16_lossy(&entry.szExeFile[..nul_pos])
                    .trim()
                    .to_ascii_lowercase();
                if !exe.is_empty() {
                    names.insert(exe);
                }

                if Process32NextW(snapshot, &mut entry).is_err() {
                    break;
                }
            }
        }

        let _ = CloseHandle(snapshot);
    }

    names
}

#[cfg(not(windows))]
fn snapshot_running_exe_names() -> HashSet<String> {
    HashSet::new()
}

/// Spawns the background Auto-Trigger watcher thread.
/// Sleeps with 0 wakeups/sec when disabled or when no triggers are enabled.
pub fn start_auto_trigger_watcher(
    app: AppHandle,
    controller: Arc<AutoTriggerController>,
    focus: Arc<Mutex<FocusModeManager>>,
    boost: Arc<Mutex<GamingBoostManager>>,
) {
    std::thread::Builder::new()
        .name("zeronoise-trigger-watcher".into())
        .spawn(move || {
            let mut session_started_at: Option<Instant> = None;
            let mut session_peak_gpu_temp: Option<u32> = None;
            let mut session_peak_ram_pct: Option<f32> = None;
            let mut mem_sys = sysinfo::System::new();

            loop {
            let (enabled_exes, all_exes, current_active_trigger) = {
                let mut guard = controller.inner.lock().unwrap_or_else(|e| e.into_inner());

                // Zero-CPU wait when Auto-Trigger is off or has no active entries
                while !guard.is_watching() && !guard.shutdown {
                    guard = controller
                        .wakeup
                        .wait(guard)
                        .unwrap_or_else(|e| e.into_inner());
                }

                if guard.shutdown {
                    break;
                }

                let list: Vec<String> = guard
                    .triggers
                    .iter()
                    .filter(|t| t.enabled)
                    .map(|t| normalize_process_name(&t.exe_name))
                    .collect();

                let all_set: HashSet<String> = guard
                    .triggers
                    .iter()
                    .map(|t| normalize_process_name(&t.exe_name))
                    .collect();

                (list, all_set, guard.active_trigger.clone())
            };

            let running = snapshot_running_exe_names();

            match current_active_trigger {
                None => {
                    // Look for any enabled trigger executable that just launched
                    if let Some(matched) = enabled_exes.into_iter().find(|exe| running.contains(exe))
                    {
                        let activated_status = {
                            let mut mgr = focus.lock().unwrap_or_else(|e| e.into_inner());
                            // Only auto-activate if Focus Mode isn't already manually active
                            if !mgr.is_active() {
                                mgr.activate(&all_exes).ok().map(|res| res.status)
                            } else {
                                None
                            }
                        };

                        if let Some(focus_status) = activated_status {
                            session_started_at = Some(Instant::now());
                            session_peak_gpu_temp = sample_gpu().and_then(|g| g.temp_celsius);
                            mem_sys.refresh_memory();
                            let tot = mem_sys.total_memory();
                            session_peak_ram_pct = if tot > 0 {
                                Some(((mem_sys.used_memory() as f64 / tot as f64) * 1000.0).round() as f32 / 10.0)
                            } else {
                                None
                            };
                            // Apply per-game display resolution, vibrance & crosshair override if configured in Game Library
                            if let Some(games_state) =
                                app.try_state::<Arc<Mutex<GameLibraryManager>>>()
                            {
                                let (override_opt, ch_preset_opt, vibrance_opt) = {
                                    let lib = games_state.lock().unwrap_or_else(|e| e.into_inner());
                                    (
                                        lib.find_display_override_by_exe(&matched),
                                        lib.find_crosshair_preset_by_exe(&matched),
                                        lib.find_vibrance_boost_by_exe(&matched),
                                    )
                                };
                                if let Some((w, h, hz)) = override_opt {
                                    let _ = crate::display::apply_game_display_override(w, h, hz);
                                }
                                if let Some(ch_preset) = ch_preset_opt {
                                    crate::apply_game_crosshair_override(&app, &ch_preset);
                                }
                                if let Some(vib) = vibrance_opt {
                                    let _ = crate::display::apply_game_vibrance_boost(vib);
                                }
                            }
                            crate::apply_focus_extras(&app, true);
                            let boost_status = {
                                let mut bm = boost.lock().unwrap_or_else(|e| e.into_inner());
                                bm.apply_boost(&all_exes);
                                bm.status()
                            };
                            crate::sync_recovery_snapshot(&app);
                            let trigger_status = {
                                let mut guard =
                                    controller.inner.lock().unwrap_or_else(|e| e.into_inner());
                                guard.active_trigger = Some(matched);
                                guard.status()
                            };
                            let _ = app.emit("focus-status-changed", focus_status);
                            let _ = app.emit("gaming-boost-status", boost_status);
                            let _ = app.emit("auto-trigger-status", trigger_status);
                        }
                    }
                }
                Some(active_exe) => {
                    let is_running_now = running.contains(&active_exe);

                    if is_running_now {
                        if session_started_at.is_none() {
                            session_started_at = Some(Instant::now());
                        }
                        if let Some(temp) = sample_gpu().and_then(|g| g.temp_celsius) {
                            session_peak_gpu_temp =
                                Some(session_peak_gpu_temp.map(|p| p.max(temp)).unwrap_or(temp));
                        }
                        mem_sys.refresh_memory();
                        let tot = mem_sys.total_memory();
                        if tot > 0 {
                            let pct = ((mem_sys.used_memory() as f64 / tot as f64) * 1000.0).round() as f32 / 10.0;
                            session_peak_ram_pct =
                                Some(session_peak_ram_pct.map(|p| p.max(pct)).unwrap_or(pct));
                        }
                    }

                    let should_restore = {
                        let mut guard =
                            controller.inner.lock().unwrap_or_else(|e| e.into_inner());
                        if is_running_now {
                            guard.launched_seen_running = true;
                            guard.launched_grace_until = None;
                            false
                        } else if let Some(deadline) = guard.launched_grace_until {
                            // Still within launch grace period waiting for Steam/Epic to start the game
                            if Instant::now() < deadline && !guard.launched_seen_running {
                                false
                            } else {
                                // Grace expired without seeing process; keep manual state or clear tracking
                                guard.launched_grace_until = None;
                                guard.launched_seen_running
                            }
                        } else {
                            true
                        }
                    };

                    // If the triggered/launched game has exited, automatically restore display, vibrance, crosshair, extras, suspended processes & boosts
                    if should_restore {
                        let restored_res = crate::display::restore_game_display_override();
                        crate::display::restore_game_vibrance_boost();
                        crate::restore_game_crosshair_override(&app);
                        crate::apply_focus_extras(&app, false);
                        if let Some(started) = session_started_at.take() {
                            let elapsed_secs = started.elapsed().as_secs();
                            let peak_temp = session_peak_gpu_temp.take();
                            let peak_ram = session_peak_ram_pct.take();
                            if let Some(games_state) =
                                app.try_state::<Arc<Mutex<GameLibraryManager>>>()
                            {
                                let mut lib = games_state.lock().unwrap_or_else(|e| e.into_inner());
                                let session_rec = lib.record_session_end(
                                    &active_exe,
                                    elapsed_secs,
                                    peak_temp,
                                    peak_ram,
                                    restored_res,
                                );
                                let _ = app.emit("games-updated", lib.list());
                                if let Some(rec) = session_rec {
                                    let _ = app.emit("game-session-ended", rec);
                                }
                            }
                        } else {
                            session_peak_gpu_temp = None;
                            session_peak_ram_pct = None;
                        }

                        let deactivated_status = {
                            let mut mgr = focus.lock().unwrap_or_else(|e| e.into_inner());
                            if mgr.is_active() {
                                Some(mgr.deactivate().status)
                            } else {
                                None
                            }
                        };

                        let boost_status = {
                            let mut bm = boost.lock().unwrap_or_else(|e| e.into_inner());
                            bm.revert_boost();
                            bm.status()
                        };
                        crate::sync_recovery_snapshot(&app);

                        let trigger_status = {
                            let mut guard =
                                controller.inner.lock().unwrap_or_else(|e| e.into_inner());
                            guard.active_trigger = None;
                            guard.launched_grace_until = None;
                            guard.launched_seen_running = false;
                            guard.status()
                        };

                        if let Some(focus_status) = deactivated_status {
                            let _ = app.emit("focus-status-changed", focus_status);
                        }
                        let _ = app.emit("gaming-boost-status", boost_status);
                        let _ = app.emit("auto-trigger-status", trigger_status);
                    }
                }
            }

            let guard = controller.inner.lock().unwrap_or_else(|e| e.into_inner());
            if guard.is_watching() && !guard.shutdown {
                let _ = controller
                    .wakeup
                    .wait_timeout(guard, Duration::from_millis(TRIGGER_SCAN_INTERVAL_MS));
            }
        }})
        .expect("failed to spawn zeronoise-trigger-watcher thread");
}

/// Opens a native Windows file dialog filtered to `*.exe` without adding extra crates.
#[cfg(windows)]
pub fn pick_exe_file() -> Result<Option<PickedExecutable>, String> {
    use std::os::windows::process::CommandExt;
    use std::process::Command;

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let script = r#"
Add-Type -AssemblyName System.Windows.Forms
$dlg = New-Object System.Windows.Forms.OpenFileDialog
$dlg.Title = 'ZeroNoise — Select Executable (.exe) for Auto-Trigger'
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

    Ok(Some(PickedExecutable { exe_name, label }))
}

#[cfg(not(windows))]
pub fn pick_exe_file() -> Result<Option<PickedExecutable>, String> {
    Ok(None)
}
