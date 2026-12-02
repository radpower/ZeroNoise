//! Network Optimizer, DNS Latency Benchmark, and Built-in Internet Speedtester.
//! 100% Anti-Cheat Safe — uses standard Windows DNS cmdlets & native curl speed checks.

use serde::Serialize;
use std::net::{SocketAddr, TcpStream};
use std::time::{Duration, Instant};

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

pub fn benchmark_dns_servers() -> Vec<DnsBenchmarkItem> {
    let handles: Vec<_> = DNS_PROVIDERS
        .iter()
        .map(|prov| {
            let id = prov.id.to_string();
            let name = prov.name.to_string();
            let primary = prov.primary.to_string();
            let secondary = prov.secondary.to_string();
            std::thread::spawn(move || {
                // Measure TCP port 53 (DNS) or fallback 443 RTT
                let avg_ms = measure_tcp_rtt(&primary, 53, 3)
                    .or_else(|| measure_tcp_rtt(&primary, 443, 3));
                DnsBenchmarkItem {
                    id,
                    name,
                    primary,
                    secondary,
                    reachable: avg_ms.is_some(),
                    avg_ms,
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

#[cfg(windows)]
fn run_hidden(program: &str, args: &[&str]) -> Result<std::process::Output, String> {
    use std::os::windows::process::CommandExt;
    use std::process::Command;

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    Command::new(program)
        .args(args)
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("Failed to run {program}: {e}"))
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

/// Runs a real Ping + Jitter + Download + Upload speedtest against Cloudflare's edge network
/// using Windows built-in `curl.exe` (zero extra binary size).
#[cfg(windows)]
pub fn run_speedtest() -> Result<SpeedtestResult, String> {
    use std::fs;

    // 1. Ping & Jitter (6 TCP samples to Cloudflare edge 1.1.1.1:443)
    let addr: SocketAddr = "1.1.1.1:443".parse().unwrap();
    let mut pings = Vec::with_capacity(6);
    for _ in 0..6 {
        let start = Instant::now();
        if TcpStream::connect_timeout(&addr, Duration::from_millis(1200)).is_ok() {
            pings.push(start.elapsed().as_secs_f64() * 1000.0);
        }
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

    // 2. Download Speed (12 MB payload from speed.cloudflare.com)
    let dl_out = run_hidden(
        "curl.exe",
        &[
            "-sS",
            "-L",
            "--max-time",
            "15",
            "-o",
            "NUL",
            "-w",
            "%{speed_download}",
            "https://speed.cloudflare.com/__down?bytes=12000000",
        ],
    )?;
    if !dl_out.status.success() {
        return Err("Download speedtest failed. Please check your internet connection.".to_string());
    }
    let dl_bytes_sec: f64 = String::from_utf8_lossy(&dl_out.stdout)
        .trim()
        .parse()
        .unwrap_or(0.0);
    let download_mbps = ((dl_bytes_sec * 8.0 / 1_000_000.0) * 10.0).round() / 10.0;

    // 3. Upload Speed (4 MB payload to speed.cloudflare.com/__up)
    let temp_payload = std::env::temp_dir().join("zeronoise_speedtest_up.bin");
    let payload_data = vec![0x5Au8; 4_000_000];
    fs::write(&temp_payload, &payload_data)
        .map_err(|e| format!("Failed to prepare upload buffer: {e}"))?;

    let payload_arg = format!("@{}", temp_payload.display());
    let ul_out = run_hidden(
        "curl.exe",
        &[
            "-sS",
            "-L",
            "--max-time",
            "15",
            "-o",
            "NUL",
            "-X",
            "POST",
            "--data-binary",
            &payload_arg,
            "-w",
            "%{speed_upload}",
            "https://speed.cloudflare.com/__up",
        ],
    );
    let _ = fs::remove_file(&temp_payload);

    let ul_bytes_sec: f64 = ul_out
        .ok()
        .filter(|o| o.status.success())
        .and_then(|o| String::from_utf8_lossy(&o.stdout).trim().parse::<f64>().ok())
        .unwrap_or(0.0);
    let upload_mbps = ((ul_bytes_sec * 8.0 / 1_000_000.0) * 10.0).round() / 10.0;

    Ok(SpeedtestResult {
        ping_ms,
        jitter_ms,
        download_mbps,
        upload_mbps,
        server: "Cloudflare Edge".to_string(),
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
pub fn run_speedtest() -> Result<SpeedtestResult, String> {
    Err("Windows only.".to_string())
}
