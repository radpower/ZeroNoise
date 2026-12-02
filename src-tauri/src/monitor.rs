//! Lightweight system telemetry monitor (`sysinfo`) with delta-only emission
//! and safe standby working-set memory trimming (`EmptyWorkingSet`).

use crate::gpu::{sample_gpu, GpuSnapshot};
use serde::Serialize;
use sysinfo::{
    CpuRefreshKind, MemoryRefreshKind, ProcessRefreshKind, ProcessesToUpdate, RefreshKind, System,
};

const BYTES_PER_GB: f64 = 1024.0 * 1024.0 * 1024.0;
const BYTES_PER_MB: f64 = 1024.0 * 1024.0;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SystemSnapshot {
    pub cpu_percent: f32,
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
    last_snapshot: Option<SystemSnapshot>,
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

        Self {
            system,
            last_snapshot: None,
        }
    }

    /// Collects a lightweight snapshot of CPU %, RAM (used/free/total GB), and process count.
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
        let process_count = self.system.processes().len();
        let cpu_cores = self.system.cpus().len();
        let gpu = sample_gpu();

        SystemSnapshot {
            cpu_percent,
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
        if raw_pid <= 4 || raw_pid == self_pid || crate::safety::is_protected_process(&name, Some(raw_pid)) {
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
    Err("Limpeza de RAM via EmptyWorkingSet apenas suportada no Windows.".to_string())
}
