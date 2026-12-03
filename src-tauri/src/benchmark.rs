//! Quick Native Rust CPU & Memory Bandwidth Benchmark + Thermal Check (~2.2s).
//! Deterministic, safe, zero kernel drivers — ideal for before/after Focus Mode comparison.

use crate::gpu::sample_gpu;
use serde::Serialize;
use std::hint::black_box;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickBenchResult {
    pub single_core_score: u32,
    pub multi_core_score: u32,
    pub memory_bandwidth_gbs: f64,
    pub threads_used: usize,
    pub duration_ms: u64,
    pub gpu_temp_c: Option<u32>,
    pub thermal_warning: bool,
    pub summary: String,
}

fn cpu_work_loop(duration: Duration, seed: u64) -> u64 {
    let start = Instant::now();
    let mut ops: u64 = 0;
    let mut x = seed ^ 0x9E37_79B9_7F4A_7C15;
    let mut f = 1.000_001_f64;

    while start.elapsed() < duration {
        for _ in 0..4096 {
            x = x.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            x ^= x >> 33;
            f = (f * 1.000_000_3 + ((x & 0xFF) as f64) * 1e-6).fract() + 1.0;
        }
        black_box(x);
        black_box(f);
        ops = ops.saturating_add(4096);
    }
    ops
}

pub fn run_quick_benchmark() -> QuickBenchResult {
    let total_start = Instant::now();
    let threads = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(4)
        .clamp(1, 64);

    // 1. Single-Core ALU + FP Burst (550 ms)
    let sc_dur = Duration::from_millis(550);
    let sc_t0 = Instant::now();
    let sc_ops = cpu_work_loop(sc_dur, 0x1234_5678);
    let sc_secs = sc_t0.elapsed().as_secs_f64().max(0.1);
    let sc_ops_per_sec = sc_ops as f64 / sc_secs;
    let single_core_score = ((sc_ops_per_sec / 250_000.0).round() as u32).max(100);

    // 2. Multi-Core Scaling Burst (750 ms across all logical threads)
    let mc_dur = Duration::from_millis(750);
    let mc_total = Arc::new(AtomicU64::new(0));
    let mc_t0 = Instant::now();
    std::thread::scope(|s| {
        for tid in 0..threads {
            let acc = mc_total.clone();
            s.spawn(move || {
                let ops = cpu_work_loop(mc_dur, 0xABCD_0000 ^ (tid as u64 + 1));
                acc.fetch_add(ops, Ordering::Relaxed);
            });
        }
    });
    let mc_secs = mc_t0.elapsed().as_secs_f64().max(0.1);
    let mc_ops_per_sec = mc_total.load(Ordering::Relaxed) as f64 / mc_secs;
    let multi_core_score = ((mc_ops_per_sec / 250_000.0).round() as u32).max(single_core_score);

    // 3. Sequential RAM Copy Bandwidth (48 MB aligned buffer over 600 ms)
    let buf_bytes = 48 * 1024 * 1024;
    let src = vec![0xA5u8; buf_bytes];
    let mut dst = vec![0x00u8; buf_bytes];
    let mem_start = Instant::now();
    let mem_dur = Duration::from_millis(600);
    let mut copied_bytes: u64 = 0;
    while mem_start.elapsed() < mem_dur {
        dst.copy_from_slice(&src);
        black_box(dst[0]);
        black_box(dst[buf_bytes - 1]);
        copied_bytes = copied_bytes.saturating_add(buf_bytes as u64);
    }
    let mem_secs = mem_start.elapsed().as_secs_f64().max(0.05);
    // Count read + write traffic (2x copied bytes) for standard STREAM-like memory bandwidth GB/s
    let bw_gbs = ((copied_bytes as f64 * 2.0) / (mem_secs * 1_000_000_000.0) * 10.0).round() / 10.0;

    let gpu_temp_c = sample_gpu().and_then(|g| g.temp_celsius);
    let thermal_warning = gpu_temp_c.map(|t| t >= 82).unwrap_or(false);

    let scaling = (multi_core_score as f64 / single_core_score.max(1) as f64 * 10.0).round() / 10.0;
    let summary = if thermal_warning {
        format!(
            "High GPU temperature ({}°C) detected — check airflow/fan curve. Multi-core scaling: {scaling}× across {threads} threads.",
            gpu_temp_c.unwrap_or(0)
        )
    } else {
        format!(
            "Healthy scaling ({scaling}× across {threads} threads) and {bw_gbs:.1} GB/s RAM throughput."
        )
    };

    QuickBenchResult {
        single_core_score,
        multi_core_score,
        memory_bandwidth_gbs: bw_gbs,
        threads_used: threads,
        duration_ms: total_start.elapsed().as_millis() as u64,
        gpu_temp_c,
        thermal_warning,
        summary,
    }
}
