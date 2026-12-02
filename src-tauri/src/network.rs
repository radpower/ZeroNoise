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
    use std::io::{Read, Write};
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
    // PHASE 3: Multi-Stream Upload (3 parallel POST streams for 4.5 seconds)
    // -----------------------------------------------------------------------
    let ul_bytes = Arc::new(AtomicU64::new(0));
    let ul_stop = Arc::new(AtomicBool::new(false));
    let ul_duration = Duration::from_millis(4500);
    let ul_start = Instant::now();

    let mut ul_workers = Vec::new();
    for _ in 0..3 {
        let bytes_ref = ul_bytes.clone();
        let stop_ref = ul_stop.clone();
        ul_workers.push(std::thread::spawn(move || {
            let chunk = vec![0x5Au8; 65_536];
            while !stop_ref.load(Ordering::Relaxed) {
                let Ok(mut child) = Command::new("curl.exe")
                    .args([
                        "-sS",
                        "-L",
                        "--max-time",
                        "7",
                        "-X",
                        "POST",
                        "-H",
                        "Content-Type: application/octet-stream",
                        "-H",
                        "Expect:",
                        "--data-binary",
                        "@-",
                        "-o",
                        "NUL",
                        "https://speed.cloudflare.com/__up",
                    ])
                    .stdin(Stdio::piped())
                    .stdout(Stdio::null())
                    .stderr(Stdio::null())
                    .creation_flags(CREATE_NO_WINDOW)
                    .spawn()
                else {
                    break;
                };

                if let Some(mut stdin) = child.stdin.take() {
                    let mut sent_this_req = 0usize;
                    while !stop_ref.load(Ordering::Relaxed) && sent_this_req < 8_000_000 {
                        match stdin.write_all(&chunk) {
                            Ok(()) => {
                                sent_this_req += chunk.len();
                                bytes_ref.fetch_add(chunk.len() as u64, Ordering::Relaxed);
                            }
                            Err(_) => break,
                        }
                    }
                    drop(stdin);
                }
                let _ = child.kill();
                let _ = child.wait();
            }
        }));
    }

    let mut ul_samples: Vec<f64> = Vec::new();
    let mut prev_ul_bytes = 0u64;
    let mut prev_ul_time = ul_start;

    while ul_start.elapsed() < ul_duration {
        std::thread::sleep(Duration::from_millis(120));
        let now = Instant::now();
        let total = ul_bytes.load(Ordering::Relaxed);
        let dt = now.duration_since(prev_ul_time).as_secs_f64().max(0.05);
        let delta_bytes = total.saturating_sub(prev_ul_bytes);
        let inst_mbps = (delta_bytes as f64 * 8.0) / (dt * 1_000_000.0);
        prev_ul_bytes = total;
        prev_ul_time = now;

        if ul_start.elapsed() > Duration::from_millis(550) && inst_mbps > 0.1 {
            ul_samples.push(inst_mbps);
        }

        let elapsed_secs = ul_start.elapsed().as_secs_f64().max(0.1);
        let smooth_mbps = if !ul_samples.is_empty() {
            let recent_slice = &ul_samples[ul_samples.len().saturating_sub(5)..];
            recent_slice.iter().sum::<f64>() / recent_slice.len() as f64
        } else {
            (total as f64 * 8.0) / (elapsed_secs * 1_000_000.0)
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

    let upload_mbps = if !ul_samples.is_empty() {
        ul_samples.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
        let skip = ul_samples.len() / 5;
        let slice = &ul_samples[skip..];
        let avg = slice.iter().sum::<f64>() / slice.len() as f64;
        (avg * 10.0).round() / 10.0
    } else {
        let total = ul_bytes.load(Ordering::Relaxed);
        let raw = (total as f64 * 8.0) / (ul_duration.as_secs_f64() * 1_000_000.0);
        (raw * 10.0).round() / 10.0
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
