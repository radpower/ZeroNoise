//! Anti-Cheat Safe Dynamic Gaming Boost Engine.
//!
//! Strictly NEVER opens handles to game executables or anti-cheat services.
//! Only manages standard Windows system resources and non-protected user
//! background applications, reverting every change cleanly on deactivation/exit:
//! - EcoQoS / Efficiency Mode (`SetProcessInformation(ProcessPowerThrottling)` + `BELOW_NORMAL_PRIORITY_CLASS`)
//! - Dynamic Timer Resolution (`NtSetTimerResolution` 0.5 ms while active)
//! - Auto Power Plan (Ultimate Performance during Focus Mode -> original plan on exit)
//! - Optional temporary pause of noisy indexing services (`WSearch`, `SysMain`)

use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs;
use std::path::PathBuf;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GamingBoostConfig {
    pub timer_resolution_05ms: bool,
    pub auto_power_plan: bool,
    pub auto_trim_ram: bool,
    pub pause_noisy_services: bool,
}

impl Default for GamingBoostConfig {
    fn default() -> Self {
        Self {
            timer_resolution_05ms: true,
            auto_power_plan: true,
            auto_trim_ram: true,
            pause_noisy_services: false,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GamingBoostStatus {
    pub config: GamingBoostConfig,
    pub timer_active: bool,
    pub power_plan_switched: bool,
    pub paused_services: Vec<String>,
    pub last_trim_freed_mb: Option<f64>,
}

pub struct GamingBoostManager {
    config: GamingBoostConfig,
    config_path: Option<PathBuf>,
    timer_active: bool,
    previous_power_guid: Option<String>,
    paused_services: Vec<String>,
    last_trim_freed_mb: Option<f64>,
}

impl GamingBoostManager {
    pub fn new(config_dir: Option<PathBuf>) -> Self {
        let config_path = config_dir.map(|dir| dir.join("gaming_boost.json"));
        let config = config_path
            .as_ref()
            .and_then(|p| fs::read_to_string(p).ok())
            .and_then(|raw| serde_json::from_str::<GamingBoostConfig>(&raw).ok())
            .unwrap_or_default();

        Self {
            config,
            config_path,
            timer_active: false,
            previous_power_guid: None,
            paused_services: Vec::new(),
            last_trim_freed_mb: None,
        }
    }

    fn persist(&self) {
        if let Some(path) = &self.config_path {
            if let Some(parent) = path.parent() {
                let _ = fs::create_dir_all(parent);
            }
            if let Ok(json) = serde_json::to_string_pretty(&self.config) {
                let _ = fs::write(path, json);
            }
        }
    }

    pub fn update_config(&mut self, next: GamingBoostConfig) -> GamingBoostStatus {
        self.config = next;
        self.persist();
        self.status()
    }

    pub fn status(&self) -> GamingBoostStatus {
        GamingBoostStatus {
            config: self.config.clone(),
            timer_active: self.timer_active,
            power_plan_switched: self.previous_power_guid.is_some(),
            paused_services: self.paused_services.clone(),
            last_trim_freed_mb: self.last_trim_freed_mb,
        }
    }

    /// Applies all enabled dynamic boosts (100% reversible).
    /// `exclude_exes` ensures we never touch any configured game/trigger process during RAM trimming.
    pub fn apply_boost(&mut self, exclude_exes: &HashSet<String>) -> Vec<String> {
        let mut applied_notes = Vec::new();

        if self.config.timer_resolution_05ms && !self.timer_active {
            if win_boost::set_timer_resolution_05ms(true).is_ok() {
                self.timer_active = true;
                applied_notes.push("Timer 0.5ms".to_string());
            }
        }

        if self.config.auto_power_plan && self.previous_power_guid.is_none() {
            if let Ok(prev_guid) = win_boost::switch_to_ultimate_performance() {
                self.previous_power_guid = Some(prev_guid);
                applied_notes.push("Ultimate Performance".to_string());
            }
        }

        if self.config.auto_trim_ram {
            if let Ok(freed_mb) = win_boost::trim_ram_excluding(exclude_exes) {
                self.last_trim_freed_mb = Some(freed_mb);
                if freed_mb >= 1.0 {
                    applied_notes.push(format!("{:.0} MB RAM", freed_mb));
                }
            }
        }

        if self.config.pause_noisy_services && self.paused_services.is_empty() {
            let stopped = win_boost::stop_noisy_services();
            if !stopped.is_empty() {
                applied_notes.push(format!("Services ({})", stopped.join(", ")));
                self.paused_services = stopped;
            }
        }

        applied_notes
    }

    /// Reverts every dynamic boost applied during Focus Mode.
    pub fn revert_boost(&mut self) {
        if self.timer_active {
            let _ = win_boost::set_timer_resolution_05ms(false);
            self.timer_active = false;
        }

        if let Some(prev_guid) = self.previous_power_guid.take() {
            let _ = win_boost::restore_power_plan(&prev_guid);
        }

        if !self.paused_services.is_empty() {
            let to_restart = std::mem::take(&mut self.paused_services);
            win_boost::restart_services(&to_restart);
        }
    }

    pub fn recovery_snapshot(&self) -> (Option<String>, Vec<String>) {
        (self.previous_power_guid.clone(), self.paused_services.clone())
    }
}

pub fn apply_eco_qos(pid: u32) -> Result<(), String> {
    win_boost::set_process_eco_qos(pid, true)
}

pub fn restore_eco_qos(pid: u32) -> Result<(), String> {
    win_boost::set_process_eco_qos(pid, false)
}

pub fn restore_power_plan_by_guid(guid: &str) -> Result<(), String> {
    win_boost::restore_power_plan(guid)
}

pub fn restart_services_by_name(services: &[String]) {
    win_boost::restart_services(services);
}

// ---------------------------------------------------------------------------
// Windows Implementation
// ---------------------------------------------------------------------------

#[cfg(windows)]
mod win_boost {
    use crate::safety::{is_protected_process, normalize_process_name};
    use std::collections::HashSet;
    use std::ffi::c_void;
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    use std::sync::OnceLock;
    use sysinfo::{MemoryRefreshKind, ProcessRefreshKind, ProcessesToUpdate, RefreshKind, System};
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::ProcessStatus::EmptyWorkingSet;
    use windows::Win32::System::Threading::{
        OpenProcess, SetPriorityClass, SetProcessInformation, ProcessPowerThrottling,
        BELOW_NORMAL_PRIORITY_CLASS, NORMAL_PRIORITY_CLASS, PROCESS_POWER_THROTTLING_EXECUTION_SPEED,
        PROCESS_POWER_THROTTLING_STATE, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SET_INFORMATION,
        PROCESS_SET_QUOTA,
    };

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    const ULTIMATE_PERF_BASE_GUID: &str = "e9a42b02-d5df-448d-aa00-03f14749eb61";
    const NOISY_SERVICES: &[&str] = &["WSearch", "SysMain"];

    // NtSetTimerResolution(DesiredResolution: ULONG, SetResolution: BOOLEAN, CurrentResolution: PULONG) -> NTSTATUS
    type NtSetTimerResolutionFn = unsafe extern "system" fn(u32, u8, *mut u32) -> i32;

    struct NtTimerApi {
        _library: libloading::Library,
        set_timer_res: NtSetTimerResolutionFn,
    }

    unsafe impl Send for NtTimerApi {}
    unsafe impl Sync for NtTimerApi {}

    static NT_TIMER_API: OnceLock<Result<NtTimerApi, String>> = OnceLock::new();

    fn get_timer_api() -> Result<&'static NtTimerApi, String> {
        let res = NT_TIMER_API.get_or_init(|| unsafe {
            let library: libloading::Library =
                libloading::os::windows::Library::load_with_flags("ntdll.dll", 0x0000_0800)
                    .map(Into::into)
                    .map_err(|e| format!("Failed to load ntdll.dll: {e}"))?;
            let set_timer_res = *library
                .get::<NtSetTimerResolutionFn>(b"NtSetTimerResolution\0")
                .map_err(|e| format!("NtSetTimerResolution unavailable: {e}"))?;
            Ok(NtTimerApi {
                _library: library,
                set_timer_res,
            })
        });
        match res {
            Ok(api) => Ok(api),
            Err(e) => Err(e.clone()),
        }
    }

    pub fn set_timer_resolution_05ms(enable: bool) -> Result<(), String> {
        let api = get_timer_api()?;
        let mut current: u32 = 0;
        // 5000 * 100ns = 0.5 ms
        let status = unsafe { (api.set_timer_res)(5000, if enable { 1 } else { 0 }, &mut current) };
        if status >= 0 {
            Ok(())
        } else {
            Err(format!("NtSetTimerResolution failed: 0x{:08X}", status as u32))
        }
    }

    /// Applies or removes Windows Efficiency Mode (EcoQoS) + Below Normal priority
    /// on a background user process (pushes Discord/Spotify/OBS to E-Cores cleanly).
    pub fn set_process_eco_qos(pid: u32, enable: bool) -> Result<(), String> {
        unsafe {
            let handle = OpenProcess(PROCESS_SET_INFORMATION, false, pid)
                .map_err(|e| format!("OpenProcess(EcoQoS) failed for PID {pid}: {e}"))?;

            let throttle = PROCESS_POWER_THROTTLING_STATE {
                Version: 1,
                ControlMask: PROCESS_POWER_THROTTLING_EXECUTION_SPEED,
                StateMask: if enable {
                    PROCESS_POWER_THROTTLING_EXECUTION_SPEED
                } else {
                    0
                },
            };

            let _ = SetProcessInformation(
                handle,
                ProcessPowerThrottling,
                (&throttle as *const PROCESS_POWER_THROTTLING_STATE).cast::<c_void>(),
                std::mem::size_of::<PROCESS_POWER_THROTTLING_STATE>() as u32,
            );

            let prio = if enable {
                BELOW_NORMAL_PRIORITY_CLASS
            } else {
                NORMAL_PRIORITY_CLASS
            };
            let res = SetPriorityClass(handle, prio);
            let _ = CloseHandle(handle);

            res.map_err(|e| format!("SetPriorityClass failed for PID {pid}: {e}"))
        }
    }

    fn run_hidden(program: &str, args: &[&str]) -> Result<std::process::Output, String> {
        Command::new(program)
            .args(args)
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| format!("Failed to run {program}: {e}"))
    }

    fn extract_guid(text: &str) -> Option<String> {
        for token in text.split_whitespace() {
            let trimmed = token.trim_matches(|c: char| !c.is_ascii_hexdigit() && c != '-');
            if trimmed.len() == 36
                && trimmed.chars().filter(|&c| c == '-').count() == 4
                && trimmed.chars().all(|c| c.is_ascii_hexdigit() || c == '-')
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

    /// Switches to Ultimate Performance and returns the previously active power plan GUID.
    pub fn switch_to_ultimate_performance() -> Result<String, String> {
        let active_out = run_hidden("powercfg", &["/getactivescheme"])?;
        let active_str = String::from_utf8_lossy(&active_out.stdout);
        let prev_guid = extract_guid(&active_str)
            .ok_or_else(|| "Could not read current power plan.".to_string())?;

        if is_ultimate_line(&active_str) {
            // Already active; nothing to switch or revert
            return Err("Already on Ultimate Performance".to_string());
        }

        let list_out = run_hidden("powercfg", &["/list"])?;
        let list_str = String::from_utf8_lossy(&list_out.stdout);
        let existing = list_str
            .lines()
            .find(|l| is_ultimate_line(l))
            .and_then(extract_guid);

        let target_guid = if let Some(g) = existing {
            g
        } else {
            let dup = run_hidden("powercfg", &["-duplicatescheme", ULTIMATE_PERF_BASE_GUID])?;
            let dup_str = String::from_utf8_lossy(&dup.stdout);
            extract_guid(&dup_str)
                .ok_or_else(|| "Failed to create Ultimate Performance power plan.".to_string())?
        };

        let set = run_hidden("powercfg", &["/setactive", &target_guid])?;
        if set.status.success() {
            Ok(prev_guid)
        } else {
            Err("Failed to activate Ultimate Performance power plan.".to_string())
        }
    }

    pub fn restore_power_plan(guid: &str) -> Result<(), String> {
        let out = run_hidden("powercfg", &["/setactive", guid])?;
        if out.status.success() {
            Ok(())
        } else {
            Err("Failed to restore previous power plan.".to_string())
        }
    }

    /// Trims standby RAM on eligible background processes, strictly skipping
    /// protected processes (anti-cheats/system) AND any active game/trigger executables.
    pub fn trim_ram_excluding(exclude_exes: &HashSet<String>) -> Result<f64, String> {
        let mut sys = System::new_with_specifics(
            RefreshKind::nothing().with_memory(MemoryRefreshKind::everything()),
        );
        sys.refresh_memory();
        sys.refresh_processes_specifics(
            ProcessesToUpdate::All,
            true,
            ProcessRefreshKind::nothing(),
        );

        let used_before = sys.used_memory();
        let self_pid = std::process::id();

        for (pid, proc_info) in sys.processes() {
            let raw_pid = pid.as_u32();
            if raw_pid <= 4 || raw_pid == self_pid {
                continue;
            }
            let norm = normalize_process_name(&proc_info.name().to_string_lossy());
            // Anti-Cheat & Game Safety: NEVER open handles to games, triggers, or protected processes
            if exclude_exes.contains(&norm) || is_protected_process(&norm, Some(raw_pid)) {
                continue;
            }

            unsafe {
                if let Ok(handle) = OpenProcess(
                    PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_SET_QUOTA,
                    false,
                    raw_pid,
                ) {
                    let _ = EmptyWorkingSet(handle);
                    let _ = CloseHandle(handle);
                }
            }
        }

        sys.refresh_memory();
        let used_after = sys.used_memory();
        let freed_mb =
            ((used_before.saturating_sub(used_after) as f64 / (1024.0 * 1024.0)) * 10.0).round()
                / 10.0;
        Ok(freed_mb)
    }

    fn is_service_running(service: &str) -> bool {
        let Ok(out) = run_hidden("sc", &["query", service]) else {
            return false;
        };
        let stdout = String::from_utf8_lossy(&out.stdout);
        stdout.contains("RUNNING")
    }

    /// Stops only safe, non-essential indexing services if they were currently running.
    pub fn stop_noisy_services() -> Vec<String> {
        let mut stopped = Vec::new();
        for &svc in NOISY_SERVICES {
            if is_service_running(svc) {
                if let Ok(out) = run_hidden("net", &["stop", svc]) {
                    if out.status.success() {
                        stopped.push(svc.to_string());
                    }
                }
            }
        }
        stopped
    }

    pub fn restart_services(services: &[String]) {
        for svc in services {
            let _ = run_hidden("net", &["start", svc]);
        }
    }
}

#[cfg(not(windows))]
mod win_boost {
    use std::collections::HashSet;

    pub fn set_timer_resolution_05ms(_enable: bool) -> Result<(), String> {
        Ok(())
    }
    pub fn set_process_eco_qos(_pid: u32, _enable: bool) -> Result<(), String> {
        Ok(())
    }
    pub fn switch_to_ultimate_performance() -> Result<String, String> {
        Err("Windows only".into())
    }
    pub fn restore_power_plan(_guid: &str) -> Result<(), String> {
        Ok(())
    }
    pub fn trim_ram_excluding(_exclude_exes: &HashSet<String>) -> Result<f64, String> {
        Ok(0.0)
    }
    pub fn stop_noisy_services() -> Vec<String> {
        Vec::new()
    }
    pub fn restart_services(_services: &[String]) {}
}
