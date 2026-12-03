//! Persistent User Records Store (`%APPDATA%\com.radpower.zeronoise\records.json`).
//! Never wiped across ZeroNoise updates — stores Reaction Time PBs, Speedtest History,
//! and Full System Benchmark History cleanly on disk.

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpeedtestHistoryEntry {
    pub ping_ms: f64,
    pub jitter_ms: f64,
    pub download_mbps: f64,
    pub upload_mbps: f64,
    pub server: String,
    pub timestamp: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FullBenchmarkRecord {
    pub id: String,
    pub timestamp: u64,
    pub overall_score: u32,
    pub tier: String,
    pub cpu_single_score: u32,
    pub cpu_multi_score: u32,
    pub cpu_threads: usize,
    pub ram_read_gbs: f64,
    pub ram_write_gbs: f64,
    pub ram_copy_gbs: f64,
    pub ram_latency_ns: f64,
    pub disk_drive: String,
    pub disk_seq_read_mbs: f64,
    pub disk_seq_write_mbs: f64,
    pub disk_rand4k_iops: u32,
    pub gpu_score: u32,
    pub gpu_avg_fps: f64,
    pub gpu_low1_fps: f64,
    pub gpu_peak_temp_c: Option<u32>,
    pub focus_mode_active: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserRecordsData {
    pub reaction_best_avg_ms: Option<u32>,
    pub reaction_best_single_ms: Option<u32>,
    pub reaction_total_runs: u32,
    #[serde(default)]
    pub speedtest_history: Vec<SpeedtestHistoryEntry>,
    #[serde(default)]
    pub benchmark_history: Vec<FullBenchmarkRecord>,
}

pub struct UserRecordsManager {
    data: UserRecordsData,
    path: Option<PathBuf>,
}

impl UserRecordsManager {
    pub fn new(config_dir: Option<PathBuf>) -> Self {
        let path = config_dir.map(|d| d.join("records.json"));
        let data = path
            .as_ref()
            .and_then(|p| fs::read_to_string(p).ok())
            .and_then(|raw| serde_json::from_str::<UserRecordsData>(&raw).ok())
            .unwrap_or_default();
        Self { data, path }
    }

    fn persist(&self) {
        if let Some(p) = &self.path {
            if let Some(parent) = p.parent() {
                let _ = fs::create_dir_all(parent);
            }
            if let Ok(json) = serde_json::to_string_pretty(&self.data) {
                let _ = fs::write(p, json);
            }
        }
    }

    pub fn snapshot(&self) -> UserRecordsData {
        self.data.clone()
    }

    pub fn record_reaction_run(
        &mut self,
        avg_ms: u32,
        best_single_ms: Option<u32>,
    ) -> UserRecordsData {
        if avg_ms > 0 {
            self.data.reaction_total_runs = self.data.reaction_total_runs.saturating_add(1);
            self.data.reaction_best_avg_ms = Some(
                self.data
                    .reaction_best_avg_ms
                    .map(|prev| prev.min(avg_ms))
                    .unwrap_or(avg_ms),
            );
        }
        if let Some(single) = best_single_ms.filter(|&s| s > 0) {
            self.data.reaction_best_single_ms = Some(
                self.data
                    .reaction_best_single_ms
                    .map(|prev| prev.min(single))
                    .unwrap_or(single),
            );
        }
        self.persist();
        self.data.clone()
    }

    pub fn add_speedtest_entry(&mut self, entry: SpeedtestHistoryEntry) -> UserRecordsData {
        self.data.speedtest_history.insert(0, entry);
        self.data.speedtest_history.truncate(12);
        self.persist();
        self.data.clone()
    }

    pub fn clear_speedtest_history(&mut self) -> UserRecordsData {
        self.data.speedtest_history.clear();
        self.persist();
        self.data.clone()
    }

    pub fn add_benchmark_record(&mut self, record: FullBenchmarkRecord) -> UserRecordsData {
        self.data.benchmark_history.insert(0, record);
        self.data.benchmark_history.truncate(15);
        self.persist();
        self.data.clone()
    }

    pub fn clear_benchmark_history(&mut self) -> UserRecordsData {
        self.data.benchmark_history.clear();
        self.persist();
        self.data.clone()
    }
}
