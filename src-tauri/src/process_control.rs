//! Game / Focus Mode process suspension engine using Windows `ntdll.dll`
//! (`NtSuspendProcess` / `NtResumeProcess`) with hard-coded Safety Lock
//! enforcement and persistent target configuration.

use crate::safety::{is_protected_process, normalize_process_name, protection_reason};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::path::PathBuf;
use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, RefreshKind, System};

const BYTES_PER_MB: f64 = 1024.0 * 1024.0;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FocusTarget {
    pub exe_name: String,
    pub label: String,
    pub category: String,
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SuspendedProcessSummary {
    pub exe_name: String,
    pub pid_count: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FocusModeStatus {
    pub active: bool,
    pub targets: Vec<FocusTarget>,
    pub suspended_pid_count: usize,
    pub suspended_apps: Vec<SuspendedProcessSummary>,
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
struct SuspendedPidRecord {
    pid: u32,
    exe_name: String,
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

    // Safe: ntdll.dll module handle and exported C function pointers are process-global & thread-safe.
    unsafe impl Send for NtProcessApi {}
    unsafe impl Sync for NtProcessApi {}

    static NT_API: OnceLock<Result<NtProcessApi, String>> = OnceLock::new();

    fn get_nt_api() -> Result<&'static NtProcessApi, String> {
        let res = NT_API.get_or_init(|| unsafe {
            let library = libloading::Library::new("ntdll.dll")
                .map_err(|e| format!("Falha ao carregar ntdll.dll: {e}"))?;

            let nt_suspend = *library
                .get::<NtSuspendResumeFn>(b"NtSuspendProcess\0")
                .map_err(|e| format!("Símbolo NtSuspendProcess não encontrado: {e}"))?;

            let nt_resume = *library
                .get::<NtSuspendResumeFn>(b"NtResumeProcess\0")
                .map_err(|e| format!("Símbolo NtResumeProcess não encontrado: {e}"))?;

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
                .map_err(|e| format!("OpenProcess falhou para PID {pid}: {e}"))?;

            let status = (api.nt_suspend)(handle);
            let _ = CloseHandle(handle);

            if status >= 0 {
                Ok(())
            } else {
                Err(format!(
                    "NtSuspendProcess devolveu NTSTATUS 0x{:08X} para PID {pid}",
                    status as u32
                ))
            }
        }
    }

    pub fn resume_pid(pid: u32) -> Result<(), String> {
        let api = get_nt_api()?;
        unsafe {
            let handle = OpenProcess(PROCESS_SUSPEND_RESUME, false, pid)
                .map_err(|e| format!("OpenProcess falhou para PID {pid}: {e}"))?;

            let status = (api.nt_resume)(handle);
            let _ = CloseHandle(handle);

            if status >= 0 {
                Ok(())
            } else {
                Err(format!(
                    "NtResumeProcess devolveu NTSTATUS 0x{:08X} para PID {pid}",
                    status as u32
                ))
            }
        }
    }
}

#[cfg(not(windows))]
mod nt_native {
    pub fn suspend_pid(_pid: u32) -> Result<(), String> {
        Err("NtSuspendProcess apenas disponível no Windows.".to_string())
    }

    pub fn resume_pid(_pid: u32) -> Result<(), String> {
        Err("NtResumeProcess apenas disponível no Windows.".to_string())
    }
}

// ---------------------------------------------------------------------------
// FocusModeManager
// ---------------------------------------------------------------------------

pub struct FocusModeManager {
    active: bool,
    targets: Vec<FocusTarget>,
    suspended: Vec<SuspendedPidRecord>,
    config_path: Option<PathBuf>,
}

fn default_targets() -> Vec<FocusTarget> {
    vec![
        FocusTarget {
            exe_name: "chrome.exe".into(),
            label: "Google Chrome".into(),
            category: "Browser".into(),
            enabled: true,
        },
        FocusTarget {
            exe_name: "msedge.exe".into(),
            label: "Microsoft Edge".into(),
            category: "Browser".into(),
            enabled: true,
        },
        FocusTarget {
            exe_name: "firefox.exe".into(),
            label: "Mozilla Firefox".into(),
            category: "Browser".into(),
            enabled: true,
        },
        FocusTarget {
            exe_name: "brave.exe".into(),
            label: "Brave Browser".into(),
            category: "Browser".into(),
            enabled: true,
        },
        FocusTarget {
            exe_name: "opera.exe".into(),
            label: "Opera / Opera GX".into(),
            category: "Browser".into(),
            enabled: true,
        },
        FocusTarget {
            exe_name: "epicgameslauncher.exe".into(),
            label: "Epic Games Launcher".into(),
            category: "Launcher".into(),
            enabled: true,
        },
        FocusTarget {
            exe_name: "battlenet.exe".into(),
            label: "Battle.net".into(),
            category: "Launcher".into(),
            enabled: true,
        },
        FocusTarget {
            exe_name: "upc.exe".into(),
            label: "Ubisoft Connect".into(),
            category: "Launcher".into(),
            enabled: true,
        },
        FocusTarget {
            exe_name: "eadesktop.exe".into(),
            label: "EA App".into(),
            category: "Launcher".into(),
            enabled: true,
        },
        FocusTarget {
            exe_name: "steamwebhelper.exe".into(),
            label: "Steam WebHelper".into(),
            category: "Launcher".into(),
            enabled: false,
        },
        FocusTarget {
            exe_name: "discord.exe".into(),
            label: "Discord".into(),
            category: "Comunicação".into(),
            enabled: false,
        },
        FocusTarget {
            exe_name: "spotify.exe".into(),
            label: "Spotify".into(),
            category: "Multimédia".into(),
            enabled: false,
        },
        FocusTarget {
            exe_name: "onedrive.exe".into(),
            label: "Microsoft OneDrive".into(),
            category: "Sync / Atualizador".into(),
            enabled: true,
        },
        FocusTarget {
            exe_name: "teams.exe".into(),
            label: "Microsoft Teams".into(),
            category: "Comunicação".into(),
            enabled: true,
        },
        FocusTarget {
            exe_name: "slack.exe".into(),
            label: "Slack".into(),
            category: "Comunicação".into(),
            enabled: true,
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
                // Always filter out anything blocked by Safety Lock, even if manually edited on disk
                loaded
                    .into_iter()
                    .filter(|t| !is_protected_process(&t.exe_name, None))
                    .collect::<Vec<_>>()
            })
            .filter(|list| !list.is_empty())
            .unwrap_or_else(default_targets);

        Self {
            active: false,
            targets,
            suspended: Vec::new(),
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

    pub fn status(&self) -> FocusModeStatus {
        let mut counts: BTreeMap<String, usize> = BTreeMap::new();
        for rec in &self.suspended {
            *counts.entry(rec.exe_name.clone()).or_insert(0) += 1;
        }

        let suspended_apps = counts
            .into_iter()
            .map(|(exe_name, pid_count)| SuspendedProcessSummary {
                exe_name,
                pid_count,
            })
            .collect();

        FocusModeStatus {
            active: self.active,
            targets: self.targets.clone(),
            suspended_pid_count: self.suspended.len(),
            suspended_apps,
        }
    }

    pub fn set_target_enabled(&mut self, exe_name: &str, enabled: bool) -> Result<FocusModeStatus, String> {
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
            Err(format!("Alvo '{exe_name}' não encontrado na lista."))
        }
    }

    pub fn add_target(&mut self, exe_name: &str, label: Option<String>, category: Option<String>) -> Result<FocusModeStatus, String> {
        let normalized = normalize_process_name(exe_name);
        if normalized.is_empty() {
            return Err("Nome do processo inválido.".to_string());
        }

        let canonical = if normalized.ends_with(".exe") {
            normalized
        } else {
            format!("{normalized}.exe")
        };

        // Safety Lock enforcement before even allowing it in the target list
        if let Some(reason) = protection_reason(&canonical, None) {
            return Err(format!(
                "Safety Lock: '{canonical}' está protegido ({reason}) e não pode ser suspenso."
            ));
        }

        if let Some(existing) = self
            .targets
            .iter_mut()
            .find(|t| normalize_process_name(&t.exe_name) == canonical)
        {
            existing.enabled = true;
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
            .unwrap_or_else(|| "Personalizado".to_string());

        self.targets.push(FocusTarget {
            exe_name: canonical,
            label: clean_label,
            category: clean_category,
            enabled: true,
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
            return Err(format!("Alvo '{exe_name}' não encontrado."));
        }

        self.persist_targets();
        Ok(self.status())
    }

    /// Suspends all running instances of enabled targets (enforcing Safety Lock per PID).
    pub fn activate(&mut self) -> Result<FocusToggleResult, String> {
        let enabled_names: HashSet<String> = self
            .targets
            .iter()
            .filter(|t| t.enabled)
            .map(|t| normalize_process_name(&t.exe_name))
            .collect();

        if enabled_names.is_empty() {
            return Err("Seleciona pelo menos um processo na lista antes de ativar o Focus Mode.".to_string());
        }

        let already_suspended: HashSet<u32> = self.suspended.iter().map(|r| r.pid).collect();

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
            if already_suspended.contains(&raw_pid) {
                continue;
            }

            let name = normalize_process_name(&proc_info.name().to_string_lossy());
            if !enabled_names.contains(&name) {
                continue;
            }

            // Mandatory Safety Lock verification per PID right before NtSuspendProcess
            if is_protected_process(&name, Some(raw_pid)) {
                skipped_protected += 1;
                continue;
            }

            match nt_native::suspend_pid(raw_pid) {
                Ok(()) => {
                    affected_pids += 1;
                    affected_apps_set.insert(name.clone());
                    self.suspended.push(SuspendedPidRecord {
                        pid: raw_pid,
                        exe_name: name,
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
                "Focus Mode ativo: {affected_pids} processo(s) ({affected_apps} app(s)) suspensos com segurança."
            )
        } else {
            "Focus Mode ativo: nenhum dos processos selecionados estava em execução neste momento."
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

    /// Resumes every PID previously suspended by ZeroNoise via `NtResumeProcess`.
    pub fn deactivate(&mut self) -> FocusToggleResult {
        let mut resumed_pids = 0usize;
        let mut failed_pids = 0usize;
        let mut resumed_apps: HashSet<String> = HashSet::new();

        for rec in self.suspended.drain(..) {
            match nt_native::resume_pid(rec.pid) {
                Ok(()) => {
                    resumed_pids += 1;
                    resumed_apps.insert(rec.exe_name);
                }
                Err(_) => {
                    // Process may have exited externally while suspended; safe to continue
                    failed_pids += 1;
                }
            }
        }

        self.active = false;
        let affected_apps = resumed_apps.len();
        let message = if resumed_pids > 0 {
            format!(
                "Focus Mode desativado: {resumed_pids} processo(s) ({affected_apps} app(s)) retomados exatamente onde estavam."
            )
        } else {
            "Focus Mode desativado: nenhum processo suspenso por retomar.".to_string()
        };

        FocusToggleResult {
            active: false,
            affected_pids: resumed_pids,
            affected_apps,
            failed_pids,
            skipped_protected: 0,
            message,
            status: self.status(),
        }
    }

    /// Emergency resume invoked before application shutdown so no processes stay frozen.
    pub fn resume_all_on_exit(&mut self) {
        if !self.suspended.is_empty() || self.active {
            let _ = self.deactivate();
        }
    }

    /// Lists running processes grouped by executable name, sorted by total RAM usage descending.
    pub fn list_running_processes(&self) -> Vec<RunningProcessGroup> {
        let mut sys = System::new_with_specifics(RefreshKind::nothing());
        sys.refresh_processes_specifics(
            ProcessesToUpdate::All,
            true,
            ProcessRefreshKind::nothing().with_memory(),
        );

        let suspended_names: HashSet<String> = self
            .suspended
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
                    is_suspended: suspended_names.contains(&norm),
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
}
