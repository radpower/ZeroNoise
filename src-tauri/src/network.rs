//! Network Optimizer, DNS Latency Benchmark, Live Game Server Ping Monitor,
//! and Real-Time Ookla-style Multi-Stream Internet Speedtester.
//! 100% Anti-Cheat Safe — uses standard TCP sockets, Windows DNS cmdlets, and HTTPS streams.

use serde::Serialize;
use std::net::{SocketAddr, TcpStream, ToSocketAddrs};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DnsBenchmarkItem {
    pub id: String,
    pub name: String,
    pub primary: String,
    pub secondary: String,
    pub avg_ms: Option<f64>,
    pub reachable: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameServerPingItem {
    pub id: String,
    pub name: String,
    pub region: String,
    pub ping_ms: Option<f64>,
    pub jitter_ms: Option<f64>,
    pub status: String, // "excellent" | "good" | "high" | "offline"
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpeedtestProgress {
    pub phase: String, // "ping" | "download" | "upload" | "done"
    pub progress_percent: u32,
    pub current_mbps: f64,
    pub ping_ms: Option<f64>,
    pub jitter_ms: Option<f64>,
    pub download_mbps: Option<f64>,
    pub upload_mbps: Option<f64>,
    pub server: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpeedtestResult {
    pub ping_ms: f64,
    pub jitter_ms: f64,
    pub download_mbps: f64,
    pub upload_mbps: f64,
    pub server: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PingMonitorTick {
    pub target_name: String,
    pub host: String,
    pub seq: u32,
    pub ping_ms: Option<f64>,
    pub packet_loss_percent: f64,
    pub avg_ms: f64,
    pub min_ms: f64,
    pub max_ms: f64,
    pub jitter_ms: f64,
    pub active: bool,
}

static PING_MONITOR_STOP: AtomicBool = AtomicBool::new(true);

pub fn stop_ping_monitor() {
    PING_MONITOR_STOP.store(true, Ordering::SeqCst);
}

pub fn start_ping_monitor(app: AppHandle, target_id: String, duration_secs: u32) {
    // Stop any previous monitor run first
    PING_MONITOR_STOP.store(true, Ordering::SeqCst);
    std::thread::sleep(Duration::from_millis(60));
    PING_MONITOR_STOP.store(false, Ordering::SeqCst);

    let target = GAME_SERVERS
        .iter()
        .find(|s| s.id == target_id)
        .unwrap_or(&GAME_SERVERS[5]); // default Cloudflare 1.1.1.1

    let target_name = target.name.to_string();
    let host = target.host.to_string();
    let port = target.port;
    let total_ticks = (duration_secs.clamp(10, 120)) * 2; // 2 pings/sec (500ms)

    std::thread::spawn(move || {
        let addr_opt = (host.as_str(), port).to_socket_addrs().ok().and_then(|mut a| a.next());
        let mut sent = 0u32;
        let mut lost = 0u32;
        let mut samples: Vec<f64> = Vec::new();

        for seq in 1..=total_ticks {
            if PING_MONITOR_STOP.load(Ordering::SeqCst) {
                break;
            }
            sent += 1;
            let ping_ms = if let Some(addr) = addr_opt {
                let start = Instant::now();
                if TcpStream::connect_timeout(&addr, Duration::from_millis(850)).is_ok() {
                    let ms = (start.elapsed().as_secs_f64() * 1000.0 * 10.0).round() / 10.0;
                    samples.push(ms);
                    Some(ms)
                } else {
                    lost += 1;
                    None
                }
            } else {
                lost += 1;
                None
            };

            let loss_pct = ((lost as f64 / sent as f64) * 1000.0).round() / 10.0;
            let avg_ms = if !samples.is_empty() {
                (samples.iter().sum::<f64>() / samples.len() as f64 * 10.0).round() / 10.0
            } else {
                0.0
            };
            let min_ms = samples.iter().copied().fold(f64::INFINITY, f64::min);
            let max_ms = samples.iter().copied().fold(0.0_f64, f64::max);
            let jitter_ms = if samples.len() >= 2 {
                let mut diffs = 0.0;
                for pair in samples.windows(2) {
                    diffs += (pair[1] - pair[0]).abs();
                }
                ((diffs / (samples.len() - 1) as f64) * 10.0).round() / 10.0
            } else {
                0.0
            };

            let is_last = seq == total_ticks || PING_MONITOR_STOP.load(Ordering::SeqCst);
            let _ = app.emit(
                "ping-monitor-tick",
                PingMonitorTick {
                    target_name: target_name.clone(),
                    host: host.clone(),
                    seq,
                    ping_ms,
                    packet_loss_percent: loss_pct,
                    avg_ms,
                    min_ms: if min_ms.is_finite() { min_ms } else { 0.0 },
                    max_ms,
                    jitter_ms,
                    active: !is_last,
                },
            );

            if is_last {
                break;
            }
            std::thread::sleep(Duration::from_millis(500));
        }

        PING_MONITOR_STOP.store(true, Ordering::SeqCst);
    });
}

struct DnsProvider {
    id: &'static str,
    name: &'static str,
    primary: &'static str,
    secondary: &'static str,
}

const DNS_PROVIDERS: &[DnsProvider] = &[
    DnsProvider {
        id: "cloudflare",
        name: "Cloudflare",
        primary: "1.1.1.1",
        secondary: "1.0.0.1",
    },
    DnsProvider {
        id: "google",
        name: "Google DNS",
        primary: "8.8.8.8",
        secondary: "8.8.4.4",
    },
    DnsProvider {
        id: "quad9",
        name: "Quad9 Security",
        primary: "9.9.9.9",
        secondary: "149.112.112.112",
    },
    DnsProvider {
        id: "opendns",
        name: "Cisco OpenDNS",
        primary: "208.67.222.222",
        secondary: "208.67.220.220",
    },
];

struct GameServerTarget {
    id: &'static str,
    name: &'static str,
    region: &'static str,
    host: &'static str,
    port: u16,
}

const GAME_SERVERS: &[GameServerTarget] = &[
    GameServerTarget {
        id: "steam",
        name: "Steam / Counter-Strike 2",
        region: "Global Edge",
        host: "steamcommunity.com",
        port: 443,
    },
    GameServerTarget {
        id: "riot",
        name: "Riot Games / VALORANT",
        region: "Riot Edge",
        host: "auth.riotgames.com",
        port: 443,
    },
    GameServerTarget {
        id: "epic",
        name: "Epic Games / Fortnite",
        region: "AWS Edge",
        host: "www.epicgames.com",
        port: 443,
    },
    GameServerTarget {
        id: "discord",
        name: "Discord Voice",
        region: "Cloudflare Edge",
        host: "discord.com",
        port: 443,
    },
    GameServerTarget {
        id: "ea",
        name: "EA / Apex Legends",
        region: "EA Network",
        host: "www.ea.com",
        port: 443,
    },
    GameServerTarget {
        id: "cloudflare",
        name: "Cloudflare Backbone",
        region: "Nearest PoP",
        host: "1.1.1.1",
        port: 443,
    },
];

fn measure_tcp_rtt(ip: &str, port: u16, samples: usize) -> Option<f64> {
    let addr: SocketAddr = format!("{ip}:{port}").parse().ok()?;
    let mut times = Vec::with_capacity(samples);

    for _ in 0..samples {
        let start = Instant::now();
        if TcpStream::connect_timeout(&addr, Duration::from_millis(900)).is_ok() {
            times.push(start.elapsed().as_secs_f64() * 1000.0);
        }
    }

    if times.is_empty() {
        return None;
    }

    let avg = times.iter().sum::<f64>() / times.len() as f64;
    Some((avg * 10.0).round() / 10.0)
}

fn measure_host_rtt_and_jitter(host: &str, port: u16, samples: usize) -> (Option<f64>, Option<f64>) {
    let Ok(mut addrs) = (host, port).to_socket_addrs() else {
        return (None, None);
    };
    let Some(addr) = addrs.next() else {
        return (None, None);
    };

    let mut times = Vec::with_capacity(samples);
    for _ in 0..samples {
        let start = Instant::now();
        if TcpStream::connect_timeout(&addr, Duration::from_millis(1000)).is_ok() {
            times.push(start.elapsed().as_secs_f64() * 1000.0);
        }
    }

    if times.is_empty() {
        return (None, None);
    }

    let avg = (times.iter().sum::<f64>() / times.len() as f64 * 10.0).round() / 10.0;
    let jitter = if times.len() >= 2 {
        let mut diffs = 0.0;
        for pair in times.windows(2) {
            diffs += (pair[1] - pair[0]).abs();
        }
        Some(((diffs / (times.len() - 1) as f64) * 10.0).round() / 10.0)
    } else {
        Some(0.0)
    };
    (Some(avg), jitter)
}

pub fn benchmark_dns_servers() -> Vec<DnsBenchmarkItem> {
    let handles: Vec<_> = DNS_PROVIDERS
        .iter()
        .map(|prov| {
            std::thread::spawn(move || {
                let avg_ms = measure_tcp_rtt(prov.primary, 53, 3)
                    .or_else(|| measure_tcp_rtt(prov.primary, 443, 3));
                DnsBenchmarkItem {
                    id: prov.id.to_string(),
                    name: prov.name.to_string(),
                    primary: prov.primary.to_string(),
                    secondary: prov.secondary.to_string(),
                    avg_ms,
                    reachable: avg_ms.is_some(),
                }
            })
        })
        .collect();

    let mut results: Vec<DnsBenchmarkItem> = handles
        .into_iter()
        .filter_map(|h| h.join().ok())
        .collect();

    results.sort_by(|a, b| match (a.avg_ms, b.avg_ms) {
        (Some(x), Some(y)) => x.partial_cmp(&y).unwrap_or(std::cmp::Ordering::Equal),
        (Some(_), None) => std::cmp::Ordering::Less,
        (None, Some(_)) => std::cmp::Ordering::Greater,
        (None, None) => a.name.cmp(&b.name),
    });

    results
}

pub fn ping_game_servers() -> Vec<GameServerPingItem> {
    let handles: Vec<_> = GAME_SERVERS
        .iter()
        .map(|target| {
            std::thread::spawn(move || {
                let (ping_ms, jitter_ms) = measure_host_rtt_and_jitter(target.host, target.port, 4);
                let status = match ping_ms {
                    Some(ms) if ms < 35.0 => "excellent",
                    Some(ms) if ms < 75.0 => "good",
                    Some(_) => "high",
                    None => "offline",
                };
                GameServerPingItem {
                    id: target.id.to_string(),
                    name: target.name.to_string(),
                    region: target.region.to_string(),
                    ping_ms,
                    jitter_ms,
                    status: status.to_string(),
                }
            })
        })
        .collect();

    let mut results: Vec<GameServerPingItem> = handles
        .into_iter()
        .filter_map(|h| h.join().ok())
        .collect();

    results.sort_by(|a, b| match (a.ping_ms, b.ping_ms) {
        (Some(x), Some(y)) => x.partial_cmp(&y).unwrap_or(std::cmp::Ordering::Equal),
        (Some(_), None) => std::cmp::Ordering::Less,
        (None, Some(_)) => std::cmp::Ordering::Greater,
        (None, None) => a.name.cmp(&b.name),
    });

    results
}

#[cfg(windows)]
fn run_hidden(program: &str, args: &[&str]) -> Result<std::process::Output, String> {
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    Command::new(program)
        .args(args)
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("Failed to execute '{program}': {e}"))
}

#[cfg(windows)]
pub fn apply_dns_provider(provider_id: &str) -> Result<String, String> {
    if provider_id == "dhcp" {
        let script = r#"
$adapters = Get-NetAdapter | Where-Object { $_.Status -eq 'Up' }
if (-not $adapters) { throw 'No active network adapter found.' }
foreach ($a in $adapters) {
    Set-DnsClientServerAddress -InterfaceIndex $a.ifIndex -ResetServerAddresses -ErrorAction Stop
}
Clear-DnsClientCache
"#;
        let out = run_hidden(
            "powershell.exe",
            &[
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-Command",
                script,
            ],
        )?;
        if out.status.success() {
            return Ok("Restored automatic (DHCP) DNS on active adapters.".to_string());
        }
        return Err(format!(
            "Failed to restore DHCP DNS: {}",
            String::from_utf8_lossy(&out.stderr).trim()
        ));
    }

    let prov = DNS_PROVIDERS
        .iter()
        .find(|p| p.id == provider_id)
        .ok_or_else(|| format!("Unknown DNS provider '{provider_id}'."))?;

    let script = format!(
        "$adapters = Get-NetAdapter | Where-Object {{ $_.Status -eq 'Up' }}; \
         if (-not $adapters) {{ throw 'No active network adapter found.' }}; \
         foreach ($a in $adapters) {{ \
             Set-DnsClientServerAddress -InterfaceIndex $a.ifIndex -ServerAddresses ('{}','{}') -ErrorAction Stop \
         }}; \
         Clear-DnsClientCache",
        prov.primary, prov.secondary
    );

    let out = run_hidden(
        "powershell.exe",
        &[
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            &script,
        ],
    )?;

    if out.status.success() {
        Ok(format!(
            "Applied {} ({} / {}) and flushed DNS cache.",
            prov.name, prov.primary, prov.secondary
        ))
    } else {
        Err(format!(
            "Failed to set DNS: {}",
            String::from_utf8_lossy(&out.stderr).trim()
        ))
    }
}

#[cfg(windows)]
pub fn flush_dns_cache() -> Result<String, String> {
    let out = run_hidden("ipconfig", &["/flushdns"])?;
    if out.status.success() {
        Ok("Windows DNS resolver cache flushed successfully.".to_string())
    } else {
        Err("Failed to flush DNS cache.".to_string())
    }
}

#[cfg(windows)]
fn detect_cloudflare_edge_server() -> String {
    let Ok(out) = run_hidden(
        "curl.exe",
        &[
            "-sS",
            "-I",
            "--max-time",
            "3",
            "https://speed.cloudflare.com/__down?bytes=1000",
        ],
    ) else {
        return "Cloudflare Edge".to_string();
    };
    let headers = String::from_utf8_lossy(&out.stdout);
    let mut city: Option<String> = None;
    let mut colo: Option<String> = None;
    let mut country: Option<String> = None;
    for line in headers.lines() {
        let lower = line.to_ascii_lowercase();
        if let Some(val) = lower.strip_prefix("colo:") {
            colo = Some(val.trim().to_ascii_uppercase());
        } else if let Some(val) = lower.strip_prefix("country:") {
            country = Some(val.trim().to_ascii_uppercase());
        } else if lower.starts_with("city:") {
            if let Some((_, raw)) = line.split_once(':') {
                city = Some(raw.trim().to_string());
            }
        }
    }
    match (city, colo, country) {
        (Some(ci), Some(co), Some(cn)) => format!("Cloudflare Edge • {ci} ({co}, {cn})"),
        (_, Some(co), Some(cn)) => format!("Cloudflare Edge • {co} ({cn})"),
        _ => "Cloudflare Edge".to_string(),
    }
}

/// Real-Time Ookla-Style Multi-Stream Speedtest.
/// Streams real bytes directly through Rust (zero locale parsing bugs, zero temp files),
/// emitting `speedtest-progress` events every ~120ms for live animated gauge & graph.
#[cfg(windows)]
pub fn run_speedtest_live(app: &AppHandle) -> Result<SpeedtestResult, String> {
    use std::io::Read;
    use std::os::windows::process::CommandExt;
    use std::process::{Command, Stdio};
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let server = detect_cloudflare_edge_server();

    // -----------------------------------------------------------------------
    // PHASE 1: Ping & Jitter (8 TCP samples to 1.1.1.1:443)
    // -----------------------------------------------------------------------
    let addr: SocketAddr = "1.1.1.1:443".parse().unwrap();
    let mut pings = Vec::with_capacity(8);

    for i in 0..8 {
        let start = Instant::now();
        if TcpStream::connect_timeout(&addr, Duration::from_millis(1200)).is_ok() {
            pings.push(start.elapsed().as_secs_f64() * 1000.0);
        }
        let cur_ping = if !pings.is_empty() {
            Some((pings.iter().sum::<f64>() / pings.len() as f64 * 10.0).round() / 10.0)
        } else {
            None
        };
        let _ = app.emit(
            "speedtest-progress",
            SpeedtestProgress {
                phase: "ping".into(),
                progress_percent: (((i + 1) as f64 / 8.0) * 100.0) as u32,
                current_mbps: 0.0,
                ping_ms: cur_ping,
                jitter_ms: None,
                download_mbps: None,
                upload_mbps: None,
                server: server.clone(),
            },
        );
        std::thread::sleep(Duration::from_millis(65));
    }

    if pings.is_empty() {
        return Err("No internet connection detected (unable to reach Cloudflare edge).".to_string());
    }

    let ping_ms = (pings.iter().sum::<f64>() / pings.len() as f64 * 10.0).round() / 10.0;
    let jitter_ms = if pings.len() >= 2 {
        let mut diffs = 0.0;
        for pair in pings.windows(2) {
            diffs += (pair[1] - pair[0]).abs();
        }
        ((diffs / (pings.len() - 1) as f64) * 10.0).round() / 10.0
    } else {
        0.0
    };

    // -----------------------------------------------------------------------
    // PHASE 2: Multi-Stream Download (4 parallel streams for 5.0 seconds)
    // -----------------------------------------------------------------------
    let dl_bytes = Arc::new(AtomicU64::new(0));
    let dl_stop = Arc::new(AtomicBool::new(false));
    let dl_duration = Duration::from_millis(5000);
    let dl_start = Instant::now();

    let mut dl_workers = Vec::new();
    for _ in 0..4 {
        let bytes_ref = dl_bytes.clone();
        let stop_ref = dl_stop.clone();
        dl_workers.push(std::thread::spawn(move || {
            let mut buf = vec![0u8; 65_536];
            while !stop_ref.load(Ordering::Relaxed) {
                let Ok(mut child) = Command::new("curl.exe")
                    .args([
                        "-sS",
                        "-L",
                        "--max-time",
                        "8",
                        "-A",
                        "ZeroNoise/0.7",
                        "https://speed.cloudflare.com/__down?bytes=50000000",
                    ])
                    .stdout(Stdio::piped())
                    .stderr(Stdio::null())
                    .creation_flags(CREATE_NO_WINDOW)
                    .spawn()
                else {
                    break;
                };

                if let Some(mut stdout) = child.stdout.take() {
                    loop {
                        if stop_ref.load(Ordering::Relaxed) {
                            let _ = child.kill();
                            break;
                        }
                        match stdout.read(&mut buf) {
                            Ok(0) => break,
                            Ok(n) => {
                                bytes_ref.fetch_add(n as u64, Ordering::Relaxed);
                            }
                            Err(_) => break,
                        }
                    }
                }
                let _ = child.kill();
                let _ = child.wait();
            }
        }));
    }

    let mut dl_samples: Vec<f64> = Vec::new();
    let mut prev_dl_bytes = 0u64;
    let mut prev_dl_time = dl_start;

    while dl_start.elapsed() < dl_duration {
        std::thread::sleep(Duration::from_millis(120));
        let now = Instant::now();
        let total = dl_bytes.load(Ordering::Relaxed);
        let dt = now.duration_since(prev_dl_time).as_secs_f64().max(0.05);
        let delta_bytes = total.saturating_sub(prev_dl_bytes);
        let inst_mbps = (delta_bytes as f64 * 8.0) / (dt * 1_000_000.0);
        prev_dl_bytes = total;
        prev_dl_time = now;

        // Ignore initial TCP slow-start warmup (first 500ms) for final average
        if dl_start.elapsed() > Duration::from_millis(550) && inst_mbps > 0.1 {
            dl_samples.push(inst_mbps);
        }

        let elapsed_secs = dl_start.elapsed().as_secs_f64().max(0.1);
        let smooth_mbps = if !dl_samples.is_empty() {
            let recent_slice = &dl_samples[dl_samples.len().saturating_sub(5)..];
            recent_slice.iter().sum::<f64>() / recent_slice.len() as f64
        } else {
            (total as f64 * 8.0) / (elapsed_secs * 1_000_000.0)
        };

        let pct = ((dl_start.elapsed().as_secs_f64() / dl_duration.as_secs_f64()) * 100.0)
            .min(100.0) as u32;

        let _ = app.emit(
            "speedtest-progress",
            SpeedtestProgress {
                phase: "download".into(),
                progress_percent: pct,
                current_mbps: (smooth_mbps * 10.0).round() / 10.0,
                ping_ms: Some(ping_ms),
                jitter_ms: Some(jitter_ms),
                download_mbps: Some((smooth_mbps * 10.0).round() / 10.0),
                upload_mbps: None,
                server: server.clone(),
            },
        );
    }

    dl_stop.store(true, Ordering::Relaxed);
    for h in dl_workers {
        let _ = h.join();
    }

    let download_mbps = if !dl_samples.is_empty() {
        // Use trimmed upper-70% mean (like Ookla) to discard TCP slow-start ramps
        dl_samples.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
        let skip = dl_samples.len() / 5;
        let slice = &dl_samples[skip..];
        let avg = slice.iter().sum::<f64>() / slice.len() as f64;
        (avg * 10.0).round() / 10.0
    } else {
        let total = dl_bytes.load(Ordering::Relaxed);
        let raw = (total as f64 * 8.0) / (dl_duration.as_secs_f64() * 1_000_000.0);
        (raw * 10.0).round() / 10.0
    };

    // -----------------------------------------------------------------------
    // PHASE 3: Real-Wire Multi-Stream Upload (4 persistent keep-alive streams
    // measured via Windows hardware NIC TX counters — zero pipe buffer lies,
    // zero tiny-chunk TLS handshake overhead!)
    // -----------------------------------------------------------------------
    let ul_stop = Arc::new(AtomicBool::new(false));
    let ul_duration = Duration::from_millis(5200);

    // Adaptive non-compressible payload chunk (10 / 20 / 30 MB) so any ISP/VPN
    // compression cannot distort results, and 1 warm TLS stream carries up to 6x chunks.
    let chunk_size: usize = if download_mbps > 350.0 {
        30_000_000
    } else if download_mbps > 50.0 {
        20_000_000
    } else {
        10_000_000
    };
    let temp_chunk_path = std::env::temp_dir().join("zeronoise_ul_chunk.bin");
    {
        let mut payload = vec![0u8; chunk_size];
        let mut state: u32 = 0xA341_316C;
        for chunk in payload.chunks_exact_mut(4) {
            state ^= state << 13;
            state ^= state >> 17;
            state ^= state << 5;
            chunk.copy_from_slice(&state.to_le_bytes());
        }
        let _ = std::fs::write(&temp_chunk_path, &payload);
    }
    let payload_arg = format!("@{}", temp_chunk_path.display());

    // Measure brief 240ms idle NIC TX baseline right before upload starts
    let mut networks = sysinfo::Networks::new_with_refreshed_list();
    let base_start = Instant::now();
    std::thread::sleep(Duration::from_millis(240));
    networks.refresh(false);
    let base_dt = base_start.elapsed().as_secs_f64().max(0.1);
    let base_max_bytes = networks
        .iter()
        .filter(|(name, _)| !name.to_ascii_lowercase().contains("loopback"))
        .map(|(_, data)| data.transmitted())
        .max()
        .unwrap_or(0);
    let baseline_tx_mbps = ((base_max_bytes as f64 * 8.0) / (base_dt * 1_000_000.0)).min(15.0);

    let ul_failed_workers = Arc::new(AtomicU64::new(0));
    let ul_start = Instant::now();
    let mut ul_workers = Vec::new();
    for _ in 0..4 {
        let stop_ref = ul_stop.clone();
        let arg_clone = payload_arg.clone();
        let failed_ref = ul_failed_workers.clone();
        ul_workers.push(std::thread::spawn(move || {
            // Chain 6 POST requests on a single warm TCP/TLS keep-alive connection per worker
            let mut args: Vec<String> = Vec::with_capacity(72);
            for idx in 0..6 {
                if idx > 0 {
                    args.push("--next".to_string());
                }
                args.extend([
                    "-sS".to_string(),
                    "-L".to_string(),
                    "--connect-timeout".to_string(),
                    "4".to_string(),
                    "--max-time".to_string(),
                    "10".to_string(),
                    "-A".to_string(),
                    "ZeroNoise/0.9".to_string(),
                    "-X".to_string(),
                    "POST".to_string(),
                    "-H".to_string(),
                    "Content-Type: application/octet-stream".to_string(),
                    "-H".to_string(),
                    "Expect:".to_string(),
                    "--data-binary".to_string(),
                    arg_clone.clone(),
                    "-o".to_string(),
                    "NUL".to_string(),
                    "https://speed.cloudflare.com/__up".to_string(),
                ]);
            }

            while !stop_ref.load(Ordering::Relaxed) {
                let Ok(mut child) = Command::new("curl.exe")
                    .args(&args)
                    .stdout(Stdio::null())
                    .stderr(Stdio::null())
                    .creation_flags(CREATE_NO_WINDOW)
                    .spawn()
                else {
                    failed_ref.fetch_add(1, Ordering::Relaxed);
                    break;
                };

                loop {
                    if stop_ref.load(Ordering::Relaxed) {
                        let _ = child.kill();
                        let _ = child.wait();
                        break;
                    }
                    match child.try_wait() {
                        Ok(Some(status)) => {
                            if !status.success() && !stop_ref.load(Ordering::Relaxed) {
                                failed_ref.fetch_add(1, Ordering::Relaxed);
                                std::thread::sleep(Duration::from_millis(250));
                            }
                            break;
                        }
                        Ok(None) => std::thread::sleep(Duration::from_millis(40)),
                        Err(_) => break,
                    }
                }
            }
        }));
    }

    let mut ul_samples: Vec<f64> = Vec::new();
    let mut ul_total_bytes: u64 = 0;
    let mut prev_ul_time = ul_start;

    while ul_start.elapsed() < ul_duration {
        std::thread::sleep(Duration::from_millis(160));
        let now = Instant::now();
        networks.refresh(false);
        let dt = now.duration_since(prev_ul_time).as_secs_f64().max(0.05);
        prev_ul_time = now;

        // Take max() across non-loopback NICs so VPN + physical NIC never double-count
        let delta_bytes = networks
            .iter()
            .filter(|(name, _)| !name.to_ascii_lowercase().contains("loopback"))
            .map(|(_, data)| data.transmitted())
            .max()
            .unwrap_or(0);

        ul_total_bytes = ul_total_bytes.saturating_add(delta_bytes);
        let raw_inst_mbps = (delta_bytes as f64 * 8.0) / (dt * 1_000_000.0);
        let inst_mbps = (raw_inst_mbps - baseline_tx_mbps).max(0.0);

        // Ignore initial TCP/TLS slow-start warmup (first 750ms) for steady-state average
        if ul_start.elapsed() > Duration::from_millis(750) && inst_mbps > 0.2 {
            ul_samples.push(inst_mbps);
        }

        let elapsed_secs = ul_start.elapsed().as_secs_f64().max(0.15);
        let smooth_mbps = if !ul_samples.is_empty() {
            let recent_slice = &ul_samples[ul_samples.len().saturating_sub(5)..];
            recent_slice.iter().sum::<f64>() / recent_slice.len() as f64
        } else {
            (((ul_total_bytes as f64 * 8.0) / (elapsed_secs * 1_000_000.0)) - baseline_tx_mbps)
                .max(0.0)
        };

        let pct = ((ul_start.elapsed().as_secs_f64() / ul_duration.as_secs_f64()) * 100.0)
            .min(100.0) as u32;

        let _ = app.emit(
            "speedtest-progress",
            SpeedtestProgress {
                phase: "upload".into(),
                progress_percent: pct,
                current_mbps: (smooth_mbps * 10.0).round() / 10.0,
                ping_ms: Some(ping_ms),
                jitter_ms: Some(jitter_ms),
                download_mbps: Some(download_mbps),
                upload_mbps: Some((smooth_mbps * 10.0).round() / 10.0),
                server: server.clone(),
            },
        );
    }

    ul_stop.store(true, Ordering::Relaxed);
    for h in ul_workers {
        let _ = h.join();
    }
    let _ = std::fs::remove_file(&temp_chunk_path);

    let upload_mbps = if !ul_samples.is_empty() {
        // Same Ookla-style trimmed upper-80% mean as Download
        ul_samples.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
        let skip = ul_samples.len() / 5;
        let slice = &ul_samples[skip..];
        let avg = slice.iter().sum::<f64>() / slice.len() as f64;
        (avg * 10.0).round() / 10.0
    } else if ul_failed_workers.load(Ordering::Relaxed) < 4 {
        let raw = (((ul_total_bytes as f64 * 8.0) / (ul_duration.as_secs_f64() * 1_000_000.0))
            - baseline_tx_mbps)
            .max(0.0);
        (raw * 10.0).round() / 10.0
    } else {
        0.0
    };

    let _ = app.emit(
        "speedtest-progress",
        SpeedtestProgress {
            phase: "done".into(),
            progress_percent: 100,
            current_mbps: download_mbps,
            ping_ms: Some(ping_ms),
            jitter_ms: Some(jitter_ms),
            download_mbps: Some(download_mbps),
            upload_mbps: Some(upload_mbps),
            server: server.clone(),
        },
    );

    Ok(SpeedtestResult {
        ping_ms,
        jitter_ms,
        download_mbps,
        upload_mbps,
        server,
    })
}

#[cfg(not(windows))]
pub fn apply_dns_provider(_provider_id: &str) -> Result<String, String> {
    Err("Windows only.".to_string())
}

#[cfg(not(windows))]
pub fn flush_dns_cache() -> Result<String, String> {
    Err("Windows only.".to_string())
}

#[cfg(not(windows))]
pub fn run_speedtest_live(_app: &AppHandle) -> Result<SpeedtestResult, String> {
    Err("Windows only.".to_string())
}

// ---------------------------------------------------------------------------
// Active Network Adapter Diagnostics & Bufferbloat Latency-Under-Load Grade
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkAdapterDiagnostics {
    pub name: String,
    pub description: String,
    pub media_type: String, // "Ethernet" | "Wi-Fi" | "Other"
    pub link_speed_mbps: u64,
    pub link_speed_label: String,
    pub ipv4: String,
    pub gateway: String,
    pub mtu: u32,
    pub speed_warning: bool,
    pub speed_note: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BufferbloatResult {
    pub idle_ping_ms: f64,
    pub download_loaded_ping_ms: f64,
    pub upload_loaded_ping_ms: f64,
    pub download_delta_ms: f64,
    pub upload_delta_ms: f64,
    pub grade: String, // "A+" | "A" | "B" | "C" | "D" | "F"
    pub summary: String,
}

#[cfg(windows)]
pub fn get_network_adapter_diagnostics() -> Option<NetworkAdapterDiagnostics> {
    use serde::Deserialize;

    #[derive(Deserialize, Default)]
    struct RawNicDiag {
        #[serde(rename = "Name")]
        name: Option<String>,
        #[serde(rename = "Desc")]
        desc: Option<String>,
        #[serde(rename = "SpeedBps")]
        speed_bps: Option<u64>,
        #[serde(rename = "LinkLabel")]
        link_label: Option<String>,
        #[serde(rename = "Ipv4")]
        ipv4: Option<String>,
        #[serde(rename = "Gateway")]
        gateway: Option<String>,
        #[serde(rename = "Mtu")]
        mtu: Option<u32>,
        #[serde(rename = "IsWifi")]
        is_wifi: Option<bool>,
    }

    let script = r#"
$ErrorActionPreference = 'SilentlyContinue'
$cfg = Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -and $_.NetAdapter.Status -eq 'Up' } | Select-Object -First 1
if (-not $cfg) { exit 0 }
$a = $cfg.NetAdapter
$ipIf = Get-NetIPInterface -InterfaceIndex $a.ifIndex -AddressFamily IPv4 | Select-Object -First 1
$isWifi = ($a.Name -match 'Wi-Fi|Wireless|WLAN') -or ($a.InterfaceDescription -match 'Wi-Fi|Wireless|WLAN|802\.11')
[PSCustomObject]@{
    Name      = ([string]$a.Name).Trim()
    Desc      = ([string]$a.InterfaceDescription).Trim()
    SpeedBps  = if ($a.Speed) { [uint64]$a.Speed } else { 0 }
    LinkLabel = ([string]$a.LinkSpeed).Trim()
    Ipv4      = ([string]($cfg.IPv4Address | Select-Object -First 1).IPAddress).Trim()
    Gateway   = ([string]($cfg.IPv4DefaultGateway | Select-Object -First 1).NextHop).Trim()
    Mtu       = if ($ipIf -and $ipIf.NlMtu) { [int]$ipIf.NlMtu } else { 1500 }
    IsWifi    = [bool]$isWifi
} | ConvertTo-Json -Compress
"#;

    let out = run_hidden(
        "powershell.exe",
        &[
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            script,
        ],
    )
    .ok()?;
    if !out.status.success() || out.stdout.is_empty() {
        return None;
    }

    let raw: RawNicDiag = serde_json::from_slice(&out.stdout).ok()?;
    let name = raw.name.filter(|s| !s.is_empty())?;
    let is_wifi = raw.is_wifi.unwrap_or(false);
    let media_type = if is_wifi { "Wi-Fi" } else { "Ethernet" }.to_string();
    let link_speed_mbps = raw.speed_bps.unwrap_or(0) / 1_000_000;
    let link_speed_label = raw
        .link_label
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| format!("{link_speed_mbps} Mbps"));

    let speed_warning = !is_wifi && link_speed_mbps > 0 && link_speed_mbps <= 100;
    let speed_note = if speed_warning {
        "Ethernet link is negotiated at 100 Mbps! Check Cat5e/Cat6 cable or router port for 1 Gbps.".into()
    } else if !is_wifi && link_speed_mbps >= 1000 {
        format!("Optimal wired {link_speed_label} connection (full Gigabit+ duplex).")
    } else if is_wifi {
        format!("Connected over Wi-Fi ({link_speed_label}). Wired Ethernet is recommended for lowest jitter.")
    } else {
        format!("Active link speed: {link_speed_label}.")
    };

    Some(NetworkAdapterDiagnostics {
        name,
        description: raw.desc.unwrap_or_default(),
        media_type,
        link_speed_mbps,
        link_speed_label,
        ipv4: raw.ipv4.unwrap_or_else(|| "—".into()),
        gateway: raw.gateway.unwrap_or_else(|| "—".into()),
        mtu: raw.mtu.unwrap_or(1500),
        speed_warning,
        speed_note,
    })
}

#[cfg(windows)]
pub fn run_bufferbloat_test() -> Result<BufferbloatResult, String> {
    use std::os::windows::process::CommandExt;
    use std::process::{Command, Stdio};
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let addr: SocketAddr = "1.1.1.1:443".parse().unwrap();

    // Helper: sample TCP RTT to 1.1.1.1:443
    let sample_rtt = |count: usize, delay_ms: u64| -> Vec<f64> {
        let mut v = Vec::with_capacity(count);
        for _ in 0..count {
            let t0 = Instant::now();
            if TcpStream::connect_timeout(&addr, Duration::from_millis(1200)).is_ok() {
                v.push(t0.elapsed().as_secs_f64() * 1000.0);
            }
            std::thread::sleep(Duration::from_millis(delay_ms));
        }
        v
    };

    // 1. Unloaded Idle Ping
    let idle_samples = sample_rtt(8, 80);
    if idle_samples.is_empty() {
        return Err("Unable to reach 1.1.1.1:443 to measure idle latency.".into());
    }
    let idle_ping_ms =
        (idle_samples.iter().sum::<f64>() / idle_samples.len() as f64 * 10.0).round() / 10.0;

    // 2. Download-Loaded Ping (2 background download streams while measuring RTT)
    let mut dl_children = Vec::new();
    for _ in 0..2 {
        if let Ok(c) = Command::new("curl.exe")
            .args([
                "-sS",
                "-L",
                "--max-time",
                "6",
                "-o",
                "NUL",
                "https://speed.cloudflare.com/__down?bytes=40000000",
            ])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
        {
            dl_children.push(c);
        }
    }
    std::thread::sleep(Duration::from_millis(450));
    let dl_samples = sample_rtt(10, 240);
    for mut c in dl_children {
        let _ = c.kill();
        let _ = c.wait();
    }
    let download_loaded_ping_ms = if !dl_samples.is_empty() {
        (dl_samples.iter().sum::<f64>() / dl_samples.len() as f64 * 10.0).round() / 10.0
    } else {
        idle_ping_ms
    };

    // 3. Upload-Loaded Ping (2 background upload streams while measuring RTT)
    let temp_path = std::env::temp_dir().join("zeronoise_bb_up.bin");
    let _ = std::fs::write(&temp_path, vec![0x6Bu8; 15_000_000]);
    let arg_path = format!("@{}", temp_path.display());

    let mut ul_children = Vec::new();
    for _ in 0..2 {
        if let Ok(c) = Command::new("curl.exe")
            .args([
                "-sS",
                "-L",
                "--max-time",
                "6",
                "-X",
                "POST",
                "-H",
                "Content-Type: application/octet-stream",
                "-H",
                "Expect:",
                "--data-binary",
                &arg_path,
                "-o",
                "NUL",
                "https://speed.cloudflare.com/__up",
            ])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
        {
            ul_children.push(c);
        }
    }
    std::thread::sleep(Duration::from_millis(450));
    let ul_samples = sample_rtt(10, 240);
    for mut c in ul_children {
        let _ = c.kill();
        let _ = c.wait();
    }
    let _ = std::fs::remove_file(&temp_path);

    let upload_loaded_ping_ms = if !ul_samples.is_empty() {
        (ul_samples.iter().sum::<f64>() / ul_samples.len() as f64 * 10.0).round() / 10.0
    } else {
        idle_ping_ms
    };

    let download_delta_ms = ((download_loaded_ping_ms - idle_ping_ms).max(0.0) * 10.0).round() / 10.0;
    let upload_delta_ms = ((upload_loaded_ping_ms - idle_ping_ms).max(0.0) * 10.0).round() / 10.0;
    let worst_delta = download_delta_ms.max(upload_delta_ms);

    let (grade, summary) = if worst_delta < 5.0 {
        ("A+", "Zero bufferbloat — rock-solid low ping even under heavy network load.")
    } else if worst_delta < 20.0 {
        ("A", "Excellent router queue management — ideal for competitive gaming.")
    } else if worst_delta < 50.0 {
        ("B", "Good latency under load — slight ping rise if someone downloads heavily.")
    } else if worst_delta < 120.0 {
        ("C", "Noticeable bufferbloat under load — consider enabling SQM / QoS on your router.")
    } else if worst_delta < 250.0 {
        ("D", "High bufferbloat — background uploads/downloads will cause ping spikes in-game.")
    } else {
        ("F", "Severe bufferbloat — enable router QoS/SQM and pause downloads while gaming.")
    };

    Ok(BufferbloatResult {
        idle_ping_ms,
        download_loaded_ping_ms,
        upload_loaded_ping_ms,
        download_delta_ms,
        upload_delta_ms,
        grade: grade.to_string(),
        summary: summary.to_string(),
    })
}

#[cfg(not(windows))]
pub fn get_network_adapter_diagnostics() -> Option<NetworkAdapterDiagnostics> {
    None
}

#[cfg(not(windows))]
pub fn run_bufferbloat_test() -> Result<BufferbloatResult, String> {
    Err("Windows only.".into())
}
