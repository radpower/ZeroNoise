//! Full PC Hardware Specs Inspector + RAM XMP/EXPO Speed Detector.
//! Cached in memory after first read (0% background CPU, 100% Anti-Cheat Safe).

use serde::{Deserialize, Serialize};
use std::sync::OnceLock;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HardwareRigSpecs {
    pub cpu_name: String,
    pub gpu_name: String,
    pub gpu_driver_version: String,
    pub motherboard: String,
    pub bios_version: String,
    pub os_name: String,
    pub ram_total_gb: f64,
    pub ram_speed_mhz: Option<u32>,
    pub ram_sticks: u32,
    pub ram_type: String, // "DDR4" | "DDR5" | "RAM"
    pub xmp_warning: bool,
    pub xmp_note: String,
}

static CACHED_SPECS: OnceLock<HardwareRigSpecs> = OnceLock::new();

#[cfg(windows)]
fn query_hardware_specs() -> HardwareRigSpecs {
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    #[derive(Deserialize, Default)]
    struct RawSpecs {
        #[serde(rename = "CpuName")]
        cpu_name: Option<String>,
        #[serde(rename = "GpuName")]
        gpu_name: Option<String>,
        #[serde(rename = "GpuDriver")]
        gpu_driver: Option<String>,
        #[serde(rename = "Motherboard")]
        motherboard: Option<String>,
        #[serde(rename = "Bios")]
        bios: Option<String>,
        #[serde(rename = "OsName")]
        os_name: Option<String>,
        #[serde(rename = "RamTotalGb")]
        ram_total_gb: Option<f64>,
        #[serde(rename = "RamSpeed")]
        ram_speed: Option<u32>,
        #[serde(rename = "RamSticks")]
        ram_sticks: Option<u32>,
        #[serde(rename = "RamSmType")]
        ram_sm_type: Option<u32>,
    }

    let script = r#"
$ErrorActionPreference = 'SilentlyContinue'
$cpu = (Get-CimInstance Win32_Processor | Select-Object -First 1).Name
$gpus = Get-CimInstance Win32_VideoController | Where-Object { $_.Name -notmatch 'Microsoft Basic' }
$gpu = ($gpus | Sort-Object -Property AdapterRAM -Descending | Select-Object -First 1)
$mb = Get-CimInstance Win32_BaseBoard | Select-Object -First 1
$bios = Get-CimInstance Win32_BIOS | Select-Object -First 1
$os = Get-CimInstance Win32_OperatingSystem | Select-Object -First 1
$mems = @(Get-CimInstance Win32_PhysicalMemory)
$totalBytes = ($mems | Measure-Object -Property Capacity -Sum).Sum
$speed = ($mems | Where-Object { $_.ConfiguredClockSpeed -gt 0 } | Select-Object -First 1).ConfiguredClockSpeed
if (-not $speed) { $speed = ($mems | Where-Object { $_.Speed -gt 0 } | Select-Object -First 1).Speed }
$smType = ($mems | Select-Object -First 1).SMBIOSMemoryType
[PSCustomObject]@{
    CpuName     = ([string]$cpu).Trim()
    GpuName     = ([string]$gpu.Name).Trim()
    GpuDriver   = ([string]$gpu.DriverVersion).Trim()
    Motherboard = (([string]$mb.Manufacturer + ' ' + [string]$mb.Product).Trim())
    Bios        = ([string]$bios.SMBIOSBIOSVersion).Trim()
    OsName      = (([string]$os.Caption + ' (Build ' + [string]$os.BuildNumber + ')').Trim())
    RamTotalGb  = [math]::Round(($totalBytes / 1GB), 1)
    RamSpeed    = if ($speed) { [int]$speed } else { $null }
    RamSticks   = $mems.Count
    RamSmType   = if ($smType) { [int]$smType } else { $null }
} | ConvertTo-Json -Compress
"#;

    let raw: RawSpecs = Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            script,
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()
        .filter(|o| o.status.success())
        .and_then(|o| serde_json::from_slice(&o.stdout).ok())
        .unwrap_or_default();

    let ram_speed_mhz = raw.ram_speed.filter(|&s| s >= 800);
    let ram_type = match raw.ram_sm_type {
        Some(34) => "DDR5",
        Some(26) => "DDR4",
        Some(24) => "DDR3",
        _ => match ram_speed_mhz {
            Some(s) if s >= 4400 => "DDR5",
            Some(s) if s >= 2100 => "DDR4",
            _ => "RAM",
        },
    }
    .to_string();

    let (xmp_warning, xmp_note) = match (ram_type.as_str(), ram_speed_mhz) {
        ("DDR4", Some(mhz)) if mhz <= 2133 => (
            true,
            format!("DDR4 running at base {mhz} MHz — check if XMP/DOCP is enabled in BIOS."),
        ),
        ("DDR5", Some(mhz)) if mhz <= 4800 => (
            true,
            format!("DDR5 running at JEDEC {mhz} MT/s — check if XMP/EXPO is enabled in BIOS."),
        ),
        (_, Some(mhz)) => (false, format!("{ram_type} running at {mhz} MHz (optimal).")),
        _ => (false, "RAM speed could not be read from SMBIOS.".to_string()),
    };

    HardwareRigSpecs {
        cpu_name: raw
            .cpu_name
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "Unknown CPU".to_string()),
        gpu_name: raw
            .gpu_name
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "Windows Display Adapter".to_string()),
        gpu_driver_version: raw
            .gpu_driver
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "Unknown".to_string()),
        motherboard: raw
            .motherboard
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "Unknown Motherboard".to_string()),
        bios_version: raw
            .bios
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "Unknown".to_string()),
        os_name: raw
            .os_name
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "Windows".to_string()),
        ram_total_gb: raw.ram_total_gb.unwrap_or(0.0),
        ram_speed_mhz,
        ram_sticks: raw.ram_sticks.unwrap_or(0),
        ram_type,
        xmp_warning,
        xmp_note,
    }
}

#[cfg(not(windows))]
fn query_hardware_specs() -> HardwareRigSpecs {
    HardwareRigSpecs {
        cpu_name: "Unknown CPU".into(),
        gpu_name: "Unknown GPU".into(),
        gpu_driver_version: "Unknown".into(),
        motherboard: "Unknown".into(),
        bios_version: "Unknown".into(),
        os_name: "Unknown".into(),
        ram_total_gb: 0.0,
        ram_speed_mhz: None,
        ram_sticks: 0,
        ram_type: "RAM".into(),
        xmp_warning: false,
        xmp_note: String::new(),
    }
}

pub fn get_hardware_rig_specs() -> HardwareRigSpecs {
    CACHED_SPECS.get_or_init(query_hardware_specs).clone()
}

fn escape_html(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

/// Exports a sleek standalone Dark OLED HTML PC Diagnostics Report to `%USERPROFILE%\Downloads\`
/// (respects Privacy Mode by omitting IPv4/Gateway when `privacy_mode` is true).
pub fn export_full_pc_report_html(
    latest_bench: Option<&crate::records::FullBenchmarkRecord>,
    privacy_mode: bool,
) -> Result<String, String> {
    let specs = get_hardware_rig_specs();
    let disks = crate::storage::list_physical_disk_health();
    let sec = crate::security::get_security_readiness();
    let nic = crate::network::get_network_adapter_diagnostics();

    let downloads = std::env::var("USERPROFILE")
        .map(|u| std::path::PathBuf::from(u).join("Downloads"))
        .unwrap_or_else(|_| std::env::temp_dir());
    let _ = std::fs::create_dir_all(&downloads);

    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let file_path = downloads.join(format!("ZeroNoise_PC_Report_{ts}.html"));

    let disk_rows: String = disks
        .iter()
        .map(|d| {
            let life = d
                .lifespan_remaining_percent
                .map(|l| format!("{l}%"))
                .unwrap_or_else(|| "N/A".into());
            let temp = d
                .temperature_c
                .map(|t| format!("{t}°C"))
                .unwrap_or_else(|| "—".into());
            format!(
                "<tr><td>{}</td><td>{} · {}</td><td>{:.0} GB</td><td>{}</td><td>{}</td></tr>",
                escape_html(&d.friendly_name),
                escape_html(&d.bus_type),
                escape_html(&d.media_type),
                d.size_gb,
                life,
                temp
            )
        })
        .collect();

    let ac_rows: String = sec
        .anti_cheats
        .iter()
        .map(|a| {
            format!(
                "<tr><td>{}</td><td>{}</td><td>{}</td></tr>",
                escape_html(&a.name),
                escape_html(&a.status.to_uppercase()),
                escape_html(&a.summary)
            )
        })
        .collect();

    let nic_html = if let Some(n) = nic {
        let ip = if privacy_mode { "•••.•••.•••.•••" } else { &n.ipv4 };
        format!(
            "<p><strong>{}</strong> ({}) · IP: <code>{}</code> · MTU: {} — {}</p>",
            escape_html(&n.name),
            escape_html(&n.link_speed_label),
            escape_html(ip),
            n.mtu,
            escape_html(&n.speed_note)
        )
    } else {
        "<p>No active network adapter detected.</p>".into()
    };

    let bench_html = if let Some(b) = latest_bench {
        format!(
            "<div class='grid'>
                <div class='kpi'><span>Overall Rig Score</span><strong>{} ({})</strong></div>
                <div class='kpi'><span>CPU Single / Multi</span><strong>{} / {}</strong></div>
                <div class='kpi'><span>RAM Copy / Latency</span><strong>{} GB/s · {} ns</strong></div>
                <div class='kpi'><span>GPU 3D Avg / 1% Low</span><strong>{} / {} FPS</strong></div>
             </div>",
            b.overall_score,
            escape_html(&b.tier),
            b.cpu_single_score,
            b.cpu_multi_score,
            b.ram_copy_gbs,
            b.ram_latency_ns,
            b.gpu_avg_fps,
            b.gpu_low1_fps
        )
    } else {
        "<p>No saved benchmark run yet.</p>".into()
    };

    let ram_clock = specs
        .ram_speed_mhz
        .map(|m| format!(" @ {m} MHz"))
        .unwrap_or_default();

    let html = format!(
        r#"<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>ZeroNoise PC Diagnostics Report</title>
<style>
body{{margin:0;padding:32px;background:#09090b;color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif}}
.wrap{{max-width:860px;margin:0 auto}}
h1{{margin:0 0 4px;font-size:24px;color:#34d399}}
.sub{{color:#a1a1aa;font-size:13px;margin-bottom:24px}}
.card{{background:#121217;border:1px solid #27272a;border-radius:14px;padding:18px 20px;margin-bottom:16px}}
h2{{margin:0 0 12px;font-size:15px;color:#e4e4e7}}
table{{width:100%;border-collapse:collapse;font-size:13px}}
td,th{{text-align:left;padding:8px 10px;border-bottom:1px solid #27272a}}
th{{color:#a1a1aa;font-weight:600;font-size:11px;text-transform:uppercase}}
.grid{{display:grid;grid-template-columns:repeat(2,1fr);gap:12px}}
.kpi{{background:#09090b;border:1px solid #27272a;border-radius:10px;padding:12px}}
.kpi span{{display:block;font-size:11px;color:#a1a1aa;text-transform:uppercase}}
.kpi strong{{font-size:18px;color:#34d399;font-family:monospace}}
</style></head><body><div class="wrap">
<h1>ZeroNoise PC Diagnostics Report</h1>
<div class="sub">Generated by ZeroNoise v1.2.0 · 100% Anti-Cheat Safe</div>
<div class="card"><h2>Hardware &amp; XMP Status</h2><table>
<tr><th>CPU</th><td>{}</td></tr>
<tr><th>GPU</th><td>{} (Driver {})</td></tr>
<tr><th>RAM</th><td>{:.0} GB {}{} ({} sticks) — {}</td></tr>
<tr><th>Motherboard</th><td>{} (BIOS {})</td></tr>
<tr><th>OS</th><td>{}</td></tr>
</table></div>
<div class="card"><h2>Latest Benchmark</h2>{}</div>
<div class="card"><h2>Storage Health (S.M.A.R.T.)</h2><table>
<tr><th>Drive</th><th>Type</th><th>Size</th><th>Health / Life</th><th>Temp</th></tr>{}
</table></div>
<div class="card"><h2>Anti-Cheat Readiness</h2><table>
<tr><th>Anti-Cheat</th><th>Status</th><th>Summary</th></tr>{}
</table></div>
<div class="card"><h2>Active Network</h2>{}</div>
</div></body></html>"#,
        escape_html(&specs.cpu_name),
        escape_html(&specs.gpu_name),
        escape_html(&specs.gpu_driver_version),
        specs.ram_total_gb,
        escape_html(&specs.ram_type),
        ram_clock,
        specs.ram_sticks,
        escape_html(&specs.xmp_note),
        escape_html(&specs.motherboard),
        escape_html(&specs.bios_version),
        escape_html(&specs.os_name),
        bench_html,
        disk_rows,
        ac_rows,
        nic_html
    );

    std::fs::write(&file_path, html)
        .map_err(|e| format!("Failed to save HTML report: {e}"))?;

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let _ = std::process::Command::new("explorer.exe")
            .arg(format!("/select,{}", file_path.display()))
            .creation_flags(0x0800_0000)
            .spawn();
    }

    Ok(file_path.to_string_lossy().to_string())
}
