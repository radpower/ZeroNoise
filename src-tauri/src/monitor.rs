//! Lightweight system telemetry monitor (`sysinfo`) with delta-only emission
//! and safe standby working-set memory trimming (`EmptyWorkingSet`).

use crate::gpu::{sample_gpu, GpuSnapshot};
use serde::Serialize;
use sysinfo::{
    Components, CpuRefreshKind, MemoryRefreshKind, ProcessRefreshKind, ProcessesToUpdate,
    RefreshKind, System,
};

const BYTES_PER_GB: f64 = 1024.0 * 1024.0 * 1024.0;
const BYTES_PER_MB: f64 = 1024.0 * 1024.0;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SystemSnapshot {
    pub cpu_percent: f32,
    pub cpu_temp_celsius: Option<u32>,
    pub ram_used_gb: f64,
    pub ram_free_gb: f64,
    pub ram_total_gb: f64,
    pub ram_percent: f32,
    pub process_count: usize,
    pub cpu_cores: usize,
    pub gpu: Option<GpuSnapshot>,
}

/// Delta payload emitted on each polling cycle — only fields that changed
/// since the previous emission are serialized to minimize IPC & UI work.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MetricsDelta {
    pub tick_count: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cpu_percent: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cpu_temp_celsius: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ram_used_gb: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ram_free_gb: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ram_total_gb: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ram_percent: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub process_count: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cpu_cores: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gpu: Option<GpuSnapshot>,
}

impl MetricsDelta {
    pub fn has_changes(&self) -> bool {
        self.cpu_percent.is_some()
            || self.cpu_temp_celsius.is_some()
            || self.ram_used_gb.is_some()
            || self.ram_free_gb.is_some()
            || self.ram_total_gb.is_some()
            || self.ram_percent.is_some()
            || self.process_count.is_some()
            || self.cpu_cores.is_some()
            || self.gpu.is_some()
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RamTrimResult {
    pub freed_mb: f64,
    pub trimmed_processes: usize,
    pub skipped_processes: usize,
    pub ram_used_gb_after: f64,
    pub ram_free_gb_after: f64,
    pub ram_percent_after: f32,
}

pub struct SystemMonitor {
    system: System,
    components: Option<Components>,
    last_snapshot: Option<SystemSnapshot>,
    sample_counter: u64,
    cached_cpu_temp: Option<u32>,
}

fn round1(value: f32) -> f32 {
    (value * 10.0).round() / 10.0
}

fn round2(value: f64) -> f64 {
    (value * 100.0).round() / 100.0
}

impl SystemMonitor {
    pub fn new() -> Self {
        let refresh = RefreshKind::nothing()
            .with_cpu(CpuRefreshKind::nothing().with_cpu_usage())
            .with_memory(MemoryRefreshKind::everything());

        let mut system = System::new_with_specifics(refresh);
        // Prime initial CPU and process snapshot
        system.refresh_cpu_usage();
        system.refresh_memory();
        system.refresh_processes_specifics(
            ProcessesToUpdate::All,
            true,
            ProcessRefreshKind::nothing(),
        );

        // IMPORTANT: Do NOT call `Components::new_with_refreshed_list()` here!
        // On Windows, `sysinfo::Components` initializes COM as MTA (`COINIT_MULTITHREADED`),
        // which causes `tao`'s `OleInitialize` (STA) on the main thread to panic with
        // `RPC_E_CHANGED_MODE`. Lazily initialize it only on background worker threads.
        Self {
            system,
            components: None,
            last_snapshot: None,
            sample_counter: 0,
            cached_cpu_temp: None,
        }
    }

    fn sample_cpu_temp(&mut self) -> Option<u32> {
        // Never touch WMI/COM on the main UI thread (must remain STA for WebView2)
        if std::thread::current().name() == Some("main") {
            return self.cached_cpu_temp;
        }
        // Refresh thermal sensors every 2nd tick to keep CPU overhead near zero
        if self.sample_counter % 2 == 0 {
            let comps = self
                .components
                .get_or_insert_with(Components::new_with_refreshed_list);
            comps.refresh(true);
            let mut best: Option<f32> = None;
            for comp in comps.iter() {
                if let Some(t) = comp.temperature() {
                    if t > 5.0 && t < 125.0 {
                        let lbl = comp.label().to_ascii_lowercase();
                        let is_cpu = lbl.contains("cpu")
                            || lbl.contains("package")
                            || lbl.contains("tctl")
                            || lbl.contains("tdie")
                            || lbl.contains("core")
                            || lbl.contains("tz");
                        if is_cpu {
                            best = Some(best.map(|p| p.max(t)).unwrap_or(t));
                        } else if best.is_none() {
                            best = Some(t);
                        }
                    }
                }
            }
            self.cached_cpu_temp = best.map(|t| t.round() as u32);
        }
        self.sample_counter = self.sample_counter.wrapping_add(1);
        self.cached_cpu_temp
    }

    /// Collects a lightweight snapshot of CPU %, CPU temp, RAM (used/free/total GB), and process count.
    pub fn collect_snapshot(&mut self) -> SystemSnapshot {
        self.system.refresh_cpu_usage();
        self.system.refresh_memory();
        // Minimal process refresh (only PIDs/existence, zero extra per-process I/O)
        self.system.refresh_processes_specifics(
            ProcessesToUpdate::All,
            true,
            ProcessRefreshKind::nothing(),
        );

        let total_bytes = self.system.total_memory();
        let used_bytes = self.system.used_memory();
        let available_bytes = self.system.available_memory();

        let total_gb = round2(total_bytes as f64 / BYTES_PER_GB);
        let used_gb = round2(used_bytes as f64 / BYTES_PER_GB);
        let free_gb = round2(available_bytes as f64 / BYTES_PER_GB);

        let ram_percent = if total_bytes > 0 {
            round1(((used_bytes as f64 / total_bytes as f64) * 100.0) as f32)
        } else {
            0.0
        };

        let cpu_percent = round1(self.system.global_cpu_usage().clamp(0.0, 100.0));
        let cpu_temp_celsius = self.sample_cpu_temp();
        let process_count = self.system.processes().len();
        let cpu_cores = self.system.cpus().len();
        let gpu = sample_gpu();

        SystemSnapshot {
            cpu_percent,
            cpu_temp_celsius,
            ram_used_gb: used_gb,
            ram_free_gb: free_gb,
            ram_total_gb: total_gb,
            ram_percent,
            process_count,
            cpu_cores,
            gpu,
        }
    }

    /// Computes a delta against the last emitted snapshot and updates the cache.
    pub fn poll_delta(&mut self, tick_count: u64) -> MetricsDelta {
        let current = self.collect_snapshot();

        let delta = match &self.last_snapshot {
            None => MetricsDelta {
                tick_count,
                cpu_percent: Some(current.cpu_percent),
                cpu_temp_celsius: current.cpu_temp_celsius,
                ram_used_gb: Some(current.ram_used_gb),
                ram_free_gb: Some(current.ram_free_gb),
                ram_total_gb: Some(current.ram_total_gb),
                ram_percent: Some(current.ram_percent),
                process_count: Some(current.process_count),
                cpu_cores: Some(current.cpu_cores),
                gpu: current.gpu.clone(),
            },
            Some(prev) => MetricsDelta {
                tick_count,
                cpu_percent: (current.cpu_percent != prev.cpu_percent)
                    .then_some(current.cpu_percent),
                cpu_temp_celsius: (current.cpu_temp_celsius != prev.cpu_temp_celsius)
                    .then_some(current.cpu_temp_celsius)
                    .flatten(),
                ram_used_gb: (current.ram_used_gb != prev.ram_used_gb)
                    .then_some(current.ram_used_gb),
                ram_free_gb: (current.ram_free_gb != prev.ram_free_gb)
                    .then_some(current.ram_free_gb),
                ram_total_gb: (current.ram_total_gb != prev.ram_total_gb)
                    .then_some(current.ram_total_gb),
                ram_percent: (current.ram_percent != prev.ram_percent)
                    .then_some(current.ram_percent),
                process_count: (current.process_count != prev.process_count)
                    .then_some(current.process_count),
                cpu_cores: (current.cpu_cores != prev.cpu_cores).then_some(current.cpu_cores),
                gpu: if current.gpu != prev.gpu {
                    current.gpu.clone()
                } else {
                    None
                },
            },
        };

        self.last_snapshot = Some(current);
        delta
    }

    pub fn cpu_brand(&self) -> String {
        self.system
            .cpus()
            .first()
            .map(|c| c.brand().trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "Windows Processor".to_string())
    }

    /// Forces the next polling cycle to emit a full delta (e.g., when waking from tray).
    pub fn reset_delta_baseline(&mut self) {
        self.last_snapshot = None;
    }

    /// Returns the most recent snapshot, collecting a fresh one immediately.
    pub fn snapshot_now(&mut self) -> SystemSnapshot {
        let snap = self.collect_snapshot();
        self.last_snapshot = Some(snap.clone());
        snap
    }
}

/// Safely trims working-set memory across eligible user processes via Win32 `EmptyWorkingSet`.
/// System/kernel PIDs (<= 4) and protected/inaccessible processes are safely skipped.
#[cfg(windows)]
pub fn trim_standby_ram() -> Result<RamTrimResult, String> {
    trim_standby_ram_excluding(&std::collections::HashSet::new())
}

#[cfg(windows)]
pub fn trim_standby_ram_excluding(
    exclude_exes: &std::collections::HashSet<String>,
) -> Result<RamTrimResult, String> {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::ProcessStatus::EmptyWorkingSet;
    use windows::Win32::System::Threading::{
        OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SET_QUOTA,
    };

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

    let mut trimmed_processes = 0usize;
    let mut skipped_processes = 0usize;

    for (pid, proc_info) in sys.processes() {
        let raw_pid = pid.as_u32();
        let name = proc_info.name().to_string_lossy();
        let norm_name = crate::safety::normalize_process_name(&name);
        if raw_pid <= 4
            || raw_pid == self_pid
            || crate::safety::is_protected_process(&name, Some(raw_pid))
            || crate::zerohook::is_anticheat_game(&name)
            || exclude_exes.contains(&norm_name)
        {
            skipped_processes += 1;
            continue;
        }

        unsafe {
            match OpenProcess(
                PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_SET_QUOTA,
                false,
                raw_pid,
            ) {
                Ok(handle) => {
                    if EmptyWorkingSet(handle).is_ok() {
                        trimmed_processes += 1;
                    } else {
                        skipped_processes += 1;
                    }
                    let _ = CloseHandle(handle);
                }
                Err(_) => {
                    skipped_processes += 1;
                }
            }
        }
    }

    // Also trim ZeroNoise's own working set last so our own RAM stays minimal
    unsafe {
        if let Ok(handle) = OpenProcess(
            PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_SET_QUOTA,
            false,
            self_pid,
        ) {
            let _ = EmptyWorkingSet(handle);
            let _ = CloseHandle(handle);
        }
    }

    sys.refresh_memory();
    let total_after = sys.total_memory();
    let used_after = sys.used_memory();
    let free_after = sys.available_memory();

    let freed_bytes = used_before.saturating_sub(used_after);
    let freed_mb = round2(freed_bytes as f64 / BYTES_PER_MB);
    let ram_used_gb_after = round2(used_after as f64 / BYTES_PER_GB);
    let ram_free_gb_after = round2(free_after as f64 / BYTES_PER_GB);
    let ram_percent_after = if total_after > 0 {
        round1(((used_after as f64 / total_after as f64) * 100.0) as f32)
    } else {
        0.0
    };

    Ok(RamTrimResult {
        freed_mb,
        trimmed_processes,
        skipped_processes,
        ram_used_gb_after,
        ram_free_gb_after,
        ram_percent_after,
    })
}

#[cfg(not(windows))]
pub fn trim_standby_ram() -> Result<RamTrimResult, String> {
    Err("Standby RAM trim via EmptyWorkingSet is only supported on Windows.".to_string())
}

// ---------------------------------------------------------------------------
// Live Per-Process Disk & Network Bandwidth Monitor ("Who's Eating Ping/SSD?")
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessBandwidthItem {
    pub name: String,
    pub pid_count: u32,
    pub disk_read_kbs: f64,
    pub disk_write_kbs: f64,
    pub disk_total_kbs: f64,
    pub cpu_percent: f32,
    pub ram_mb: f64,
    pub tcp_connections: u32,
    pub is_protected: bool,
}

#[cfg(windows)]
fn count_tcp_connections_by_pid() -> std::collections::HashMap<u32, u32> {
    use std::collections::HashMap;
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let mut counts: HashMap<u32, u32> = HashMap::new();
    let Ok(out) = Command::new("netstat")
        .args(["-ano", "-p", "TCP"])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
    else {
        return counts;
    };
    if !out.status.success() {
        return counts;
    }

    let text = String::from_utf8_lossy(&out.stdout);
    for line in text.lines() {
        let cols: Vec<&str> = line.split_whitespace().collect();
        if cols.len() >= 5 && cols[0].eq_ignore_ascii_case("TCP") {
            let state = cols[3];
            // Count active/connecting sockets (ignore LISTENING/TIME_WAIT)
            if state.eq_ignore_ascii_case("ESTABLISHED")
                || state.eq_ignore_ascii_case("SYN_SENT")
                || state.eq_ignore_ascii_case("CLOSE_WAIT")
            {
                if let Ok(pid) = cols[4].parse::<u32>() {
                    if pid > 4 {
                        *counts.entry(pid).or_insert(0) += 1;
                    }
                }
            }
        }
    }
    counts
}

/// Samples real-time per-process Disk Read/Write (KB/s), CPU %, RAM MB, and active TCP connections.
/// 100% Anti-Cheat Safe: uses sysinfo process snapshots + netstat, zero handles to games.
pub fn scan_bandwidth_hogs() -> Vec<ProcessBandwidthItem> {
    use std::collections::HashMap;
    use std::time::Instant;
    use sysinfo::ProcessesToUpdate;

    let mut sys = System::new();
    let refresh_kind = ProcessRefreshKind::nothing()
        .with_cpu()
        .with_memory()
        .with_disk_usage();

    sys.refresh_processes_specifics(ProcessesToUpdate::All, true, refresh_kind);
    let t0 = Instant::now();
    std::thread::sleep(std::time::Duration::from_millis(650));
    sys.refresh_processes_specifics(ProcessesToUpdate::All, true, refresh_kind);
    let dt_secs = t0.elapsed().as_secs_f64().max(0.2);

    #[cfg(windows)]
    let tcp_by_pid = count_tcp_connections_by_pid();
    #[cfg(not(windows))]
    let tcp_by_pid: HashMap<u32, u32> = HashMap::new();

    let cpu_count = sys.cpus().len().max(1) as f32;
    let self_pid = std::process::id();

    #[derive(Default)]
    struct Agg {
        display_name: String,
        pid_count: u32,
        read_bytes: u64,
        write_bytes: u64,
        cpu_sum: f32,
        ram_bytes: u64,
        tcp_conns: u32,
    }

    let mut groups: HashMap<String, Agg> = HashMap::new();

    for (pid, proc_info) in sys.processes() {
        let pid_u32 = pid.as_u32();
        if pid_u32 <= 4 || pid_u32 == self_pid {
            continue;
        }
        let raw_name = proc_info.name().to_string_lossy().to_string();
        if raw_name.is_empty() {
            continue;
        }
        let key = crate::safety::normalize_process_name(&raw_name);
        if key.is_empty() {
            continue;
        }
        let disk = proc_info.disk_usage();
        let conns = tcp_by_pid.get(&pid_u32).copied().unwrap_or(0);

        let entry = groups.entry(key).or_insert_with(|| Agg {
            display_name: raw_name,
            ..Default::default()
        });
        entry.pid_count += 1;
        entry.read_bytes = entry.read_bytes.saturating_add(disk.read_bytes);
        entry.write_bytes = entry.write_bytes.saturating_add(disk.written_bytes);
        entry.cpu_sum += proc_info.cpu_usage() / cpu_count;
        entry.ram_bytes = entry.ram_bytes.saturating_add(proc_info.memory());
        entry.tcp_conns = entry.tcp_conns.saturating_add(conns);
    }

    let mut list: Vec<ProcessBandwidthItem> = groups
        .into_iter()
        .filter_map(|(norm_key, agg)| {
            let read_kbs = (agg.read_bytes as f64 / 1024.0) / dt_secs;
            let write_kbs = (agg.write_bytes as f64 / 1024.0) / dt_secs;
            let total_kbs = read_kbs + write_kbs;
            let ram_mb = agg.ram_bytes as f64 / BYTES_PER_MB;

            // Only show processes that are meaningfully active on disk, network, or CPU
            if total_kbs < 1.0 && agg.tcp_conns == 0 && agg.cpu_sum < 1.0 {
                return None;
            }

            Some(ProcessBandwidthItem {
                name: agg.display_name,
                pid_count: agg.pid_count,
                disk_read_kbs: round1(read_kbs as f32) as f64,
                disk_write_kbs: round1(write_kbs as f32) as f64,
                disk_total_kbs: round1(total_kbs as f32) as f64,
                cpu_percent: round1(agg.cpu_sum),
                ram_mb: round1(ram_mb as f32) as f64,
                tcp_connections: agg.tcp_conns,
                is_protected: crate::safety::is_protected_process(&norm_key, None),
            })
        })
        .collect();

    // Sort by active disk I/O + active TCP sockets + CPU pressure
    list.sort_by(|a, b| {
        let score_a = a.disk_total_kbs + (a.tcp_connections as f64 * 45.0) + (a.cpu_percent as f64 * 20.0);
        let score_b = b.disk_total_kbs + (b.tcp_connections as f64 * 45.0) + (b.cpu_percent as f64 * 20.0);
        score_b
            .partial_cmp(&score_a)
            .unwrap_or(std::cmp::Ordering::Equal)
    });

    list.truncate(20);
    list
}
