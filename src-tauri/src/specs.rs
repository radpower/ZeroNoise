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
