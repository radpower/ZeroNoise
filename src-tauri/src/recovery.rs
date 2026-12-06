//! Crash Recovery Engine (`recovery_state.json`).
//!
//! Persists active runtime modifications made during Focus Mode / Gaming Boosts
//! (suspended PIDs + executable names, EcoQoS PIDs, previous power plan GUID,
//! paused Windows services, previous audio device ID, and display resolution overrides).
//!
//! If ZeroNoise terminates unexpectedly (BSOD, crash, Task Manager kill), the
//! next startup reads `recovery_state.json`, safely verifies PID->exe matches
//! before resuming processes, restores power/services/display/audio, and clears the file.

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecoveredPid {
    pub pid: u32,
    pub exe_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecoveredDisplayMode {
    pub device_name: String,
    pub width: u32,
    pub height: u32,
    pub hz: u32,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecoveryState {
    pub active: bool,
    pub suspended_pids: Vec<RecoveredPid>,
    pub eco_pids: Vec<RecoveredPid>,
    pub previous_power_guid: Option<String>,
    pub paused_services: Vec<String>,
    pub previous_audio_device_id: Option<String>,
    pub saved_display: Option<RecoveredDisplayMode>,
    #[serde(default)]
    pub previous_dnd_toasts_val: Option<u32>,
    pub active_since_epoch: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecoveryReport {
    pub recovered: bool,
    pub resumed_processes: usize,
    pub restored_power_plan: bool,
    pub restarted_services: Vec<String>,
    pub restored_display: bool,
    pub restored_audio: bool,
    pub summary: String,
}

pub struct RecoveryManager {
    state: Mutex<RecoveryState>,
    file_path: Option<PathBuf>,
    last_report: Mutex<Option<RecoveryReport>>,
}

impl RecoveryManager {
    pub fn new(config_dir: Option<PathBuf>) -> Self {
        let file_path = config_dir.map(|d| d.join("recovery_state.json"));
        Self {
            state: Mutex::new(RecoveryState::default()),
            file_path,
            last_report: Mutex::new(None),
        }
    }

    fn persist_locked(&self, state: &RecoveryState) {
        let Some(path) = &self.file_path else {
            return;
        };
        if !state.active
            && state.suspended_pids.is_empty()
            && state.eco_pids.is_empty()
            && state.previous_power_guid.is_none()
            && state.paused_services.is_empty()
            && state.previous_audio_device_id.is_none()
            && state.saved_display.is_none()
        {
            let _ = fs::remove_file(path);
            return;
        }
        if let Some(parent) = path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        if let Ok(json) = serde_json::to_string_pretty(state) {
            let _ = fs::write(path, json);
        }
    }

    pub fn update_processes(
        &self,
        active: bool,
        suspended_pids: Vec<RecoveredPid>,
        eco_pids: Vec<RecoveredPid>,
    ) {
        let mut guard = self.state.lock().unwrap_or_else(|e| e.into_inner());
        guard.active = active;
        guard.suspended_pids = suspended_pids;
        guard.eco_pids = eco_pids;
        if active && guard.active_since_epoch == 0 {
            guard.active_since_epoch = now_epoch();
        }
        self.persist_locked(&guard);
    }

    pub fn update_boosts(
        &self,
        previous_power_guid: Option<String>,
        paused_services: Vec<String>,
    ) {
        let mut guard = self.state.lock().unwrap_or_else(|e| e.into_inner());
        guard.previous_power_guid = previous_power_guid;
        guard.paused_services = paused_services;
        if guard.previous_power_guid.is_some() || !guard.paused_services.is_empty() {
            guard.active = true;
            if guard.active_since_epoch == 0 {
                guard.active_since_epoch = now_epoch();
            }
        }
        self.persist_locked(&guard);
    }

    pub fn update_audio(&self, previous_audio_device_id: Option<String>) {
        let mut guard = self.state.lock().unwrap_or_else(|e| e.into_inner());
        guard.previous_audio_device_id = previous_audio_device_id;
        if guard.previous_audio_device_id.is_some() {
            guard.active = true;
        }
        self.persist_locked(&guard);
    }

    pub fn update_display(&self, saved_display: Option<RecoveredDisplayMode>) {
        let mut guard = self.state.lock().unwrap_or_else(|e| e.into_inner());
        guard.saved_display = saved_display;
        if guard.saved_display.is_some() {
            guard.active = true;
        }
        self.persist_locked(&guard);
    }

    pub fn update_dnd(&self, previous_dnd_toasts_val: Option<u32>) {
        let mut guard = self.state.lock().unwrap_or_else(|e| e.into_inner());
        guard.previous_dnd_toasts_val = previous_dnd_toasts_val;
        if guard.previous_dnd_toasts_val.is_some() {
            guard.active = true;
        }
        self.persist_locked(&guard);
    }

    pub fn clear(&self) {
        let mut guard = self.state.lock().unwrap_or_else(|e| e.into_inner());
        *guard = RecoveryState::default();
        self.persist_locked(&guard);
    }

    pub fn take_last_report(&self) -> Option<RecoveryReport> {
        let mut guard = self.last_report.lock().unwrap_or_else(|e| e.into_inner());
        guard.take()
    }

    /// Checks for a leftover `recovery_state.json` from an unexpected exit and
    /// safely restores every recorded resource.
    pub fn recover_on_startup(&self) -> Option<RecoveryReport> {
        let path = self.file_path.as_ref()?;
        let raw = fs::read_to_string(path).ok()?;
        let saved: RecoveryState = match serde_json::from_str(&raw) {
            Ok(s) => s,
            Err(_) => {
                let _ = fs::remove_file(path);
                return None;
            }
        };

        let _ = fs::remove_file(path);

        let has_anything = saved.active
            || !saved.suspended_pids.is_empty()
            || !saved.eco_pids.is_empty()
            || saved.previous_power_guid.is_some()
            || !saved.paused_services.is_empty()
            || saved.previous_audio_device_id.is_some()
            || saved.saved_display.is_some();

        if !has_anything {
            return None;
        }

        let mut resumed_processes = 0usize;

        // Verify PID -> exe name before resuming/restoring so we never touch reused PIDs
        if !saved.suspended_pids.is_empty() || !saved.eco_pids.is_empty() {
            use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, RefreshKind, System};
            let mut sys = System::new_with_specifics(
                RefreshKind::nothing().with_processes(ProcessRefreshKind::nothing()),
            );
            sys.refresh_processes_specifics(
                ProcessesToUpdate::All,
                true,
                ProcessRefreshKind::nothing(),
            );

            for rec in &saved.suspended_pids {
                if let Some(proc_info) = sys.process(Pid::from_u32(rec.pid)) {
                    let current_exe = proc_info.name().to_string_lossy().to_ascii_lowercase();
                    if current_exe == rec.exe_name.to_ascii_lowercase()
                        && crate::process_control::resume_pid_safe(rec.pid).is_ok()
                    {
                        resumed_processes += 1;
                    }
                }
            }

            for rec in &saved.eco_pids {
                if let Some(proc_info) = sys.process(Pid::from_u32(rec.pid)) {
                    let current_exe = proc_info.name().to_string_lossy().to_ascii_lowercase();
                    if current_exe == rec.exe_name.to_ascii_lowercase()
                        && crate::gaming_boost::restore_eco_qos(rec.pid).is_ok()
                    {
                        resumed_processes += 1;
                    }
                }
            }
        }

        let mut restored_power_plan = false;
        if let Some(guid) = &saved.previous_power_guid {
            if crate::gaming_boost::restore_power_plan_by_guid(guid).is_ok() {
                restored_power_plan = true;
            }
        }

        let restarted_services = if !saved.paused_services.is_empty() {
            crate::gaming_boost::restart_services_by_name(&saved.paused_services);
            saved.paused_services.clone()
        } else {
            Vec::new()
        };

        let mut restored_display = false;
        if let Some(disp) = &saved.saved_display {
            if crate::display::apply_exact_display_mode(
                &disp.device_name,
                disp.width,
                disp.height,
                disp.hz,
            )
            .is_ok()
            {
                restored_display = true;
            }
        }

        let mut restored_audio = false;
        if let Some(audio_id) = &saved.previous_audio_device_id {
            if crate::audio::set_default_audio_device(audio_id).is_ok() {
                restored_audio = true;
            }
        }

        if let Some(prev_dnd) = saved.previous_dnd_toasts_val {
            let _ = crate::v14_features::restore_windows_dnd_raw(prev_dnd);
        }

        let mut parts: Vec<String> = Vec::new();
        if resumed_processes > 0 {
            parts.push(format!("{resumed_processes} process(es) resumed"));
        }
        if restored_power_plan {
            parts.push("power plan restored".into());
        }
        if !restarted_services.is_empty() {
            parts.push(format!("services restarted ({})", restarted_services.join(", ")));
        }
        if restored_display {
            parts.push("display mode restored".into());
        }
        if restored_audio {
            parts.push("audio device restored".into());
        }

        if parts.is_empty() {
            return None;
        }

        let report = RecoveryReport {
            recovered: true,
            resumed_processes,
            restored_power_plan,
            restarted_services,
            restored_display,
            restored_audio,
            summary: format!("Recovered from unexpected exit: {}.", parts.join(" • ")),
        };

        let mut rep_guard = self.last_report.lock().unwrap_or_else(|e| e.into_inner());
        *rep_guard = Some(report.clone());
        Some(report)
    }
}

fn now_epoch() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recovery_state_roundtrip_and_clear() {
        let tmp = std::env::temp_dir().join(format!("zn-rec-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        let mgr = RecoveryManager::new(Some(tmp.clone()));

        mgr.update_processes(
            true,
            vec![RecoveredPid {
                pid: 999999,
                exe_name: "chrome.exe".into(),
            }],
            vec![],
        );
        mgr.update_boosts(Some("381b4222-f694-41f0-9685-ff5bb260df2e".into()), vec!["WSearch".into()]);

        let file = tmp.join("recovery_state.json");
        assert!(file.exists(), "recovery_state.json should be persisted while active");

        let raw = fs::read_to_string(&file).unwrap();
        let parsed: RecoveryState = serde_json::from_str(&raw).unwrap();
        assert!(parsed.active);
        assert_eq!(parsed.suspended_pids.len(), 1);
        assert_eq!(parsed.paused_services, vec!["WSearch"]);

        mgr.clear();
        assert!(!file.exists(), "recovery_state.json should be removed on clear");
        let _ = fs::remove_dir_all(&tmp);
    }
}
