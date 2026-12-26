//! Game / Focus Mode process control engine using Windows `ntdll.dll`
//! (`NtSuspendProcess` / `NtResumeProcess`) AND Windows EcoQoS Efficiency Mode
//! (`SetProcessInformation(ProcessPowerThrottling)` + `BELOW_NORMAL_PRIORITY_CLASS`)
//! with hard-coded Safety Lock enforcement and persistent target configuration.

use crate::gaming_boost::{apply_eco_qos, restore_eco_qos};
use crate::safety::{is_protected_process, normalize_process_name, protection_reason};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::path::PathBuf;
use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, RefreshKind, System};

const BYTES_PER_MB: f64 = 1024.0 * 1024.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum TargetActionMode {
    #[default]
    Suspend,
    EcoQos,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FocusTarget {
    pub exe_name: String,
    pub label: String,
    pub category: String,
    pub enabled: bool,
    #[serde(default)]
    pub mode: TargetActionMode,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ManagedProcessSummary {
    pub exe_name: String,
    pub pid_count: usize,
    pub mode: TargetActionMode,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FocusModeStatus {
    pub active: bool,
    pub targets: Vec<FocusTarget>,
    pub suspended_pid_count: usize,
    pub eco_pid_count: usize,
    pub suspended_apps: Vec<ManagedProcessSummary>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FocusToggleResult {
    pub active: bool,
    pub affected_pids: usize,
    pub affected_apps: usize,
    pub failed_pids: usize,
    pub skipped_protected: usize,
    pub message: String,
    pub status: FocusModeStatus,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunningProcessGroup {
    pub exe_name: String,
    pub instance_count: usize,
    pub memory_mb: f64,
    pub is_protected: bool,
    pub protection_reason: Option<String>,
    pub is_suspended: bool,
    pub in_targets: bool,
    pub target_enabled: bool,
}

#[derive(Debug, Clone)]
struct ManagedPidRecord {
    pid: u32,
    exe_name: String,
    mode: TargetActionMode,
}

// ---------------------------------------------------------------------------
// Windows ntdll.dll dynamic bindings (loaded once via OnceLock)
// ---------------------------------------------------------------------------

#[cfg(windows)]
mod nt_native {
    use std::sync::OnceLock;
    use windows::Win32::Foundation::{CloseHandle, HANDLE};
    use windows::Win32::System::Threading::{OpenProcess, PROCESS_SUSPEND_RESUME};

    type NtSuspendResumeFn = unsafe extern "system" fn(HANDLE) -> i32;

    struct NtProcessApi {
        _library: libloading::Library,
        nt_suspend: NtSuspendResumeFn,
        nt_resume: NtSuspendResumeFn,
    }

    unsafe impl Send for NtProcessApi {}
    unsafe impl Sync for NtProcessApi {}

    static NT_API: OnceLock<Result<NtProcessApi, String>> = OnceLock::new();

    fn get_nt_api() -> Result<&'static NtProcessApi, String> {
        let res = NT_API.get_or_init(|| unsafe {
            let library: libloading::Library =
                libloading::os::windows::Library::load_with_flags("ntdll.dll", 0x0000_0800)
                    .map(Into::into)
                    .map_err(|e| format!("Failed to load ntdll.dll: {e}"))?;

            let nt_suspend = *library
                .get::<NtSuspendResumeFn>(b"NtSuspendProcess\0")
                .map_err(|e| format!("NtSuspendProcess symbol not found: {e}"))?;

            let nt_resume = *library
                .get::<NtSuspendResumeFn>(b"NtResumeProcess\0")
                .map_err(|e| format!("NtResumeProcess symbol not found: {e}"))?;

            Ok(NtProcessApi {
                _library: library,
                nt_suspend,
                nt_resume,
            })
        });

        match res {
            Ok(api) => Ok(api),
            Err(err) => Err(err.clone()),
        }
    }

    pub fn suspend_pid(pid: u32) -> Result<(), String> {
        let api = get_nt_api()?;
        unsafe {
            let handle = OpenProcess(PROCESS_SUSPEND_RESUME, false, pid)
                .map_err(|e| format!("OpenProcess failed for PID {pid}: {e}"))?;

            let status = (api.nt_suspend)(handle);
            let _ = CloseHandle(handle);

            if status >= 0 {
                Ok(())
            } else {
                Err(format!(
                    "NtSuspendProcess returned NTSTATUS 0x{:08X} for PID {pid}",
                    status as u32
                ))
            }
        }
    }

    pub fn resume_pid(pid: u32) -> Result<(), String> {
        let api = get_nt_api()?;
        unsafe {
            let handle = OpenProcess(PROCESS_SUSPEND_RESUME, false, pid)
                .map_err(|e| format!("OpenProcess failed for PID {pid}: {e}"))?;

            let status = (api.nt_resume)(handle);
            let _ = CloseHandle(handle);

            if status >= 0 {
                Ok(())
            } else {
                Err(format!(
                    "NtResumeProcess returned NTSTATUS 0x{:08X} for PID {pid}",
                    status as u32
                ))
            }
        }
    }
}

#[cfg(not(windows))]
mod nt_native {
    pub fn suspend_pid(_pid: u32) -> Result<(), String> {
        Err("NtSuspendProcess is only available on Windows.".to_string())
    }

    pub fn resume_pid(_pid: u32) -> Result<(), String> {
        Err("NtResumeProcess is only available on Windows.".to_string())
    }
}

// ---------------------------------------------------------------------------
// FocusModeManager
// ---------------------------------------------------------------------------

pub struct FocusModeManager {
    active: bool,
    targets: Vec<FocusTarget>,
    managed: Vec<ManagedPidRecord>,
    config_path: Option<PathBuf>,
}

pub fn default_targets() -> Vec<FocusTarget> {
    vec![
        FocusTarget {
            exe_name: "chrome.exe".into(),
            label: "Google Chrome".into(),
            category: "Browser".into(),
            enabled: true,
            mode: TargetActionMode::Suspend,
        },
        FocusTarget {
            exe_name: "msedge.exe".into(),
            label: "Microsoft Edge".into(),
            category: "Browser".into(),
            enabled: true,
            mode: TargetActionMode::Suspend,
        },
        FocusTarget {
            exe_name: "firefox.exe".into(),
            label: "Mozilla Firefox".into(),
            category: "Browser".into(),
            enabled: true,
            mode: TargetActionMode::Suspend,
        },
        FocusTarget {
            exe_name: "brave.exe".into(),
            label: "Brave Browser".into(),
            category: "Browser".into(),
            enabled: true,
            mode: TargetActionMode::Suspend,
        },
        FocusTarget {
            exe_name: "opera.exe".into(),
            label: "Opera / Opera GX".into(),
            category: "Browser".into(),
            enabled: true,
            mode: TargetActionMode::Suspend,
        },
        FocusTarget {
            exe_name: "epicgameslauncher.exe".into(),
            label: "Epic Games Launcher".into(),
            category: "Launcher".into(),
            enabled: true,
            mode: TargetActionMode::Suspend,
        },
        FocusTarget {
            exe_name: "battlenet.exe".into(),
            label: "Battle.net".into(),
            category: "Launcher".into(),
            enabled: true,
            mode: TargetActionMode::Suspend,
        },
        FocusTarget {
            exe_name: "upc.exe".into(),
            label: "Ubisoft Connect".into(),
            category: "Launcher".into(),
            enabled: true,
            mode: TargetActionMode::Suspend,
        },
        FocusTarget {
            exe_name: "eadesktop.exe".into(),
            label: "EA App".into(),
            category: "Launcher".into(),
            enabled: true,
            mode: TargetActionMode::Suspend,
        },
        FocusTarget {
            exe_name: "steamwebhelper.exe".into(),
            label: "Steam WebHelper".into(),
            category: "Launcher".into(),
            enabled: false,
            mode: TargetActionMode::EcoQos,
        },
        FocusTarget {
            exe_name: "discord.exe".into(),
            label: "Discord".into(),
            category: "Communication".into(),
            enabled: true,
            mode: TargetActionMode::EcoQos,
        },
        FocusTarget {
            exe_name: "spotify.exe".into(),
            label: "Spotify".into(),
            category: "Media".into(),
            enabled: true,
            mode: TargetActionMode::EcoQos,
        },
        FocusTarget {
            exe_name: "onedrive.exe".into(),
            label: "Microsoft OneDrive".into(),
            category: "Sync / Updater".into(),
            enabled: true,
            mode: TargetActionMode::Suspend,
        },
        FocusTarget {
            exe_name: "teams.exe".into(),
            label: "Microsoft Teams".into(),
            category: "Communication".into(),
            enabled: true,
            mode: TargetActionMode::Suspend,
        },
        FocusTarget {
            exe_name: "slack.exe".into(),
            label: "Slack".into(),
            category: "Communication".into(),
            enabled: true,
            mode: TargetActionMode::Suspend,
        },
    ]
}

impl FocusModeManager {
    pub fn new(config_dir: Option<PathBuf>) -> Self {
        let config_path = config_dir.map(|dir| dir.join("focus_targets.json"));
        let targets = config_path
            .as_ref()
            .and_then(|path| fs::read_to_string(path).ok())
            .and_then(|raw| serde_json::from_str::<Vec<FocusTarget>>(&raw).ok())
            .map(|loaded| {
                loaded
                    .into_iter()
                    .filter(|t| !is_protected_process(&t.exe_name, None))
                    .map(|mut t| {
                        match t.category.as_str() {
                            "Comunicação" => t.category = "Communication".into(),
                            "Multimédia" => t.category = "Media".into(),
                            "Sync / Atualizador" => t.category = "Sync / Updater".into(),
                            "Personalizado" => t.category = "Custom".into(),
                            _ => {}
                        }
                        t
                    })
                    .collect::<Vec<_>>()
            })
            .filter(|list| !list.is_empty())
            .unwrap_or_else(default_targets);

        Self {
            active: false,
            targets,
            managed: Vec::new(),
            config_path,
        }
    }

    fn persist_targets(&self) {
        if let Some(path) = &self.config_path {
            if let Some(parent) = path.parent() {
                let _ = fs::create_dir_all(parent);
            }
            if let Ok(json) = serde_json::to_string_pretty(&self.targets) {
                let _ = fs::write(path, json);
            }
        }
    }

    pub fn is_active(&self) -> bool {
        self.active
    }

    pub fn current_targets(&self) -> Vec<FocusTarget> {
        self.targets.clone()
    }

    pub fn apply_profile_targets(&mut self, targets: Vec<FocusTarget>) -> FocusModeStatus {
        self.targets = targets
            .into_iter()
            .filter(|t| !is_protected_process(&t.exe_name, None))
            .collect();
        self.persist_targets();
        self.status()
    }

    pub fn status(&self) -> FocusModeStatus {
        let mut grouped: BTreeMap<String, (usize, TargetActionMode)> = BTreeMap::new();
        let mut suspended_pid_count = 0usize;
        let mut eco_pid_count = 0usize;

        for rec in &self.managed {
            match rec.mode {
                TargetActionMode::Suspend => suspended_pid_count += 1,
                TargetActionMode::EcoQos => eco_pid_count += 1,
            }
            let entry = grouped.entry(rec.exe_name.clone()).or_insert((0, rec.mode));
            entry.0 += 1;
        }

        let suspended_apps = grouped
            .into_iter()
            .map(|(exe_name, (pid_count, mode))| ManagedProcessSummary {
                exe_name,
                pid_count,
                mode,
            })
            .collect();

        FocusModeStatus {
            active: self.active,
            targets: self.targets.clone(),
            suspended_pid_count,
            eco_pid_count,
            suspended_apps,
        }
    }

    pub fn set_target_enabled(
        &mut self,
        exe_name: &str,
        enabled: bool,
    ) -> Result<FocusModeStatus, String> {
        let normalized = normalize_process_name(exe_name);
        if let Some(target) = self
            .targets
            .iter_mut()
            .find(|t| normalize_process_name(&t.exe_name) == normalized)
        {
            target.enabled = enabled;
            self.persist_targets();
            Ok(self.status())
        } else {
            Err(format!("Target '{exe_name}' not found."))
        }
    }

    pub fn set_target_mode(
        &mut self,
        exe_name: &str,
        mode: TargetActionMode,
    ) -> Result<FocusModeStatus, String> {
        let normalized = normalize_process_name(exe_name);
        if let Some(target) = self
            .targets
            .iter_mut()
            .find(|t| normalize_process_name(&t.exe_name) == normalized)
        {
            target.mode = mode;
            self.persist_targets();
            Ok(self.status())
        } else {
            Err(format!("Target '{exe_name}' not found."))
        }
    }

    pub fn add_target(
        &mut self,
        exe_name: &str,
        label: Option<String>,
        category: Option<String>,
        mode: Option<TargetActionMode>,
    ) -> Result<FocusModeStatus, String> {
        let normalized = normalize_process_name(exe_name);
        if normalized.is_empty() {
            return Err("Invalid process name.".to_string());
        }

        let canonical = if normalized.ends_with(".exe") {
            normalized
        } else {
            format!("{normalized}.exe")
        };

        if let Some(reason) = protection_reason(&canonical, None) {
            return Err(format!(
                "Safety Lock: '{canonical}' is protected ({reason}) and cannot be modified."
            ));
        }

        if let Some(existing) = self
            .targets
            .iter_mut()
            .find(|t| normalize_process_name(&t.exe_name) == canonical)
        {
            existing.enabled = true;
            if let Some(m) = mode {
                existing.mode = m;
            }
            self.persist_targets();
            return Ok(self.status());
        }

        let clean_label = label
            .map(|l| l.trim().to_string())
            .filter(|l| !l.is_empty())
            .unwrap_or_else(|| canonical.trim_end_matches(".exe").to_string());

        let clean_category = category
            .map(|c| c.trim().to_string())
            .filter(|c| !c.is_empty())
            .unwrap_or_else(|| "Custom".to_string());

        self.targets.push(FocusTarget {
            exe_name: canonical,
            label: clean_label,
            category: clean_category,
            enabled: true,
            mode: mode.unwrap_or(TargetActionMode::Suspend),
        });

        self.persist_targets();
        Ok(self.status())
    }

    pub fn remove_target(&mut self, exe_name: &str) -> Result<FocusModeStatus, String> {
        let normalized = normalize_process_name(exe_name);
        let prev_len = self.targets.len();
        self.targets
            .retain(|t| normalize_process_name(&t.exe_name) != normalized);

        if self.targets.len() == prev_len {
            return Err(format!("Target '{exe_name}' not found."));
        }

        self.persist_targets();
        Ok(self.status())
    }

    /// Activates Focus Mode: suspends `Suspend` targets and applies `EcoQoS` to `EcoQos` targets.
    /// Strictly enforces Safety Lock AND never touches executables in `exclude_exes` (active games/triggers).
    pub fn activate(&mut self, exclude_exes: &HashSet<String>) -> Result<FocusToggleResult, String> {
        let target_modes: BTreeMap<String, TargetActionMode> = self
            .targets
            .iter()
            .filter(|t| t.enabled)
            .map(|t| (normalize_process_name(&t.exe_name), t.mode))
            .collect();

        let already_managed: HashSet<u32> = self.managed.iter().map(|r| r.pid).collect();

        let mut sys = System::new_with_specifics(RefreshKind::nothing());
        sys.refresh_processes_specifics(
            ProcessesToUpdate::All,
            true,
            ProcessRefreshKind::nothing(),
        );

        let mut affected_pids = 0usize;
        let mut failed_pids = 0usize;
        let mut skipped_protected = 0usize;
        let mut affected_apps_set: HashSet<String> = HashSet::new();

        for (pid, proc_info) in sys.processes() {
            let raw_pid = pid.as_u32();
            if already_managed.contains(&raw_pid) {
                continue;
            }

            let name = normalize_process_name(&proc_info.name().to_string_lossy());
            let Some(&mode) = target_modes.get(&name) else {
                continue;
            };

            // Anti-Cheat & Game Safety: NEVER touch protected processes or any game/trigger .exe
            if exclude_exes.contains(&name) || is_protected_process(&name, Some(raw_pid)) {
                skipped_protected += 1;
                continue;
            }

            let op_result = match mode {
                TargetActionMode::Suspend => nt_native::suspend_pid(raw_pid),
                TargetActionMode::EcoQos => apply_eco_qos(raw_pid),
            };

            match op_result {
                Ok(()) => {
                    affected_pids += 1;
                    affected_apps_set.insert(name.clone());
                    self.managed.push(ManagedPidRecord {
                        pid: raw_pid,
                        exe_name: name,
                        mode,
                    });
                }
                Err(_) => {
                    failed_pids += 1;
                }
            }
        }

        self.active = true;
        let affected_apps = affected_apps_set.len();
        let message = if affected_pids > 0 {
            format!(
                "Focus Mode active: {affected_pids} process(es) ({affected_apps} app(s)) optimized safely."
            )
        } else {
            "Focus Mode active: system boosts applied (no targeted background apps were running)."
                .to_string()
        };

        Ok(FocusToggleResult {
            active: true,
            affected_pids,
            affected_apps,
            failed_pids,
            skipped_protected,
            message,
            status: self.status(),
        })
    }

    /// Resumes every suspended PID and restores every EcoQoS PID back to normal.
    pub fn deactivate(&mut self) -> FocusToggleResult {
        let mut restored_pids = 0usize;
        let mut failed_pids = 0usize;
        let mut restored_apps: HashSet<String> = HashSet::new();

        for rec in self.managed.drain(..) {
            let op_result = match rec.mode {
                TargetActionMode::Suspend => nt_native::resume_pid(rec.pid),
                TargetActionMode::EcoQos => restore_eco_qos(rec.pid),
            };

            match op_result {
                Ok(()) => {
                    restored_pids += 1;
                    restored_apps.insert(rec.exe_name);
                }
                Err(_) => {
                    failed_pids += 1;
                }
            }
        }

        self.active = false;
        let affected_apps = restored_apps.len();
        let message = if restored_pids > 0 {
            format!(
                "Focus Mode disabled: {restored_pids} process(es) ({affected_apps} app(s)) & boosts restored."
            )
        } else {
            "Focus Mode disabled: system boosts reverted to normal.".to_string()
        };

        FocusToggleResult {
            active: false,
            affected_pids: restored_pids,
            affected_apps,
            failed_pids,
            skipped_protected: 0,
            message,
            status: self.status(),
        }
    }

    pub fn resume_all_on_exit(&mut self) {
        if !self.managed.is_empty() || self.active {
            let _ = self.deactivate();
        }
    }

    pub fn list_running_processes(&self) -> Vec<RunningProcessGroup> {
        let mut sys = System::new_with_specifics(RefreshKind::nothing());
        sys.refresh_processes_specifics(
            ProcessesToUpdate::All,
            true,
            ProcessRefreshKind::nothing().with_memory(),
        );

        let managed_names: HashSet<String> = self
            .managed
            .iter()
            .map(|r| normalize_process_name(&r.exe_name))
            .collect();

        struct Acc {
            display_name: String,
            count: usize,
            memory_bytes: u64,
            protected_reason: Option<&'static str>,
        }

        let mut grouped: BTreeMap<String, Acc> = BTreeMap::new();

        for (pid, proc_info) in sys.processes() {
            let raw_pid = pid.as_u32();
            let raw_name = proc_info.name().to_string_lossy().into_owned();
            let norm = normalize_process_name(&raw_name);
            if norm.is_empty() {
                continue;
            }

            let reason = protection_reason(&norm, Some(raw_pid));
            let entry = grouped.entry(norm).or_insert_with(|| Acc {
                display_name: raw_name,
                count: 0,
                memory_bytes: 0,
                protected_reason: reason,
            });
            entry.count += 1;
            entry.memory_bytes = entry.memory_bytes.saturating_add(proc_info.memory());
            if entry.protected_reason.is_none() && reason.is_some() {
                entry.protected_reason = reason;
            }
        }

        let mut result: Vec<RunningProcessGroup> = grouped
            .into_iter()
            .map(|(norm, acc)| {
                let target = self
                    .targets
                    .iter()
                    .find(|t| normalize_process_name(&t.exe_name) == norm);

                RunningProcessGroup {
                    exe_name: acc.display_name,
                    instance_count: acc.count,
                    memory_mb: ((acc.memory_bytes as f64 / BYTES_PER_MB) * 10.0).round() / 10.0,
                    is_protected: acc.protected_reason.is_some(),
                    protection_reason: acc.protected_reason.map(|r| r.to_string()),
                    is_suspended: managed_names.contains(&norm),
                    in_targets: target.is_some(),
                    target_enabled: target.map(|t| t.enabled).unwrap_or(false),
                }
            })
            .collect();

        result.sort_by(|a, b| {
            b.memory_mb
                .partial_cmp(&a.memory_mb)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then_with(|| a.exe_name.cmp(&b.exe_name))
        });

        result
    }

    /// Exports currently managed PIDs grouped by action mode for Crash Recovery persistence.
    pub fn recovery_pids(&self) -> (Vec<crate::recovery::RecoveredPid>, Vec<crate::recovery::RecoveredPid>) {
        let mut suspended = Vec::new();
        let mut eco = Vec::new();
        for rec in &self.managed {
            let item = crate::recovery::RecoveredPid {
                pid: rec.pid,
                exe_name: rec.exe_name.clone(),
            };
            match rec.mode {
                TargetActionMode::Suspend => suspended.push(item),
                TargetActionMode::EcoQos => eco.push(item),
            }
        }
        (suspended, eco)
    }
}

/// Resumes a PID via `NtResumeProcess` (used by Crash Recovery after verifying PID->exe match).
pub fn resume_pid_safe(pid: u32) -> Result<(), String> {
    nt_native::resume_pid(pid)
}
