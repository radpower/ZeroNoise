//! Storage Space Overview + Native Windows S.M.A.R.T. Disk Health & Lifespan Cycles
//! + Safe SSD TRIM (`Optimize-Volume -ReTrim`).
//! Uses official Windows Storage Management CIM (`MSFT_PhysicalDisk` + `MSFT_StorageReliabilityCounter`)
//! — zero third-party kernel drivers, 100% Anti-Cheat Safe.

use serde::{Deserialize, Serialize};
use sysinfo::{DiskKind, Disks};

const BYTES_PER_GB: f64 = 1024.0 * 1024.0 * 1024.0;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiskDriveInfo {
    pub mount_point: String,
    pub name: String,
    pub file_system: String,
    pub kind: String,
    pub total_gb: f64,
    pub used_gb: f64,
    pub free_gb: f64,
    pub used_percent: f64,
    pub low_space_warning: bool,
    pub is_ssd: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PhysicalDiskHealth {
    pub friendly_name: String,
    pub media_type: String,
    pub bus_type: String,
    pub health_status: String,
    pub size_gb: f64,
    pub wear_percent: Option<u32>,
    pub lifespan_remaining_percent: Option<u32>,
    pub temperature_c: Option<i32>,
    pub power_on_hours: Option<u64>,
    pub read_errors: Option<u64>,
    pub write_errors: Option<u64>,
}

pub fn list_storage_drives() -> Vec<DiskDriveInfo> {
    let disks = Disks::new_with_refreshed_list();
    let mut out = Vec::new();

    for disk in disks.list() {
        let total = disk.total_space();
        if total == 0 {
            continue;
        }
        let available = disk.available_space();
        let used = total.saturating_sub(available);

        let total_gb = (total as f64 / BYTES_PER_GB * 10.0).round() / 10.0;
        let used_gb = (used as f64 / BYTES_PER_GB * 10.0).round() / 10.0;
        let free_gb = (available as f64 / BYTES_PER_GB * 10.0).round() / 10.0;
        let used_percent = ((used as f64 / total as f64) * 1000.0).round() / 10.0;

        let is_ssd = matches!(disk.kind(), DiskKind::SSD) && !disk.is_removable();
        let kind = if disk.is_removable() {
            "Removable"
        } else {
            match disk.kind() {
                DiskKind::SSD => "SSD / NVMe",
                DiskKind::HDD => "HDD",
                _ => "Drive",
            }
        };

        let mount = disk.mount_point().to_string_lossy().to_string();
        let label = disk.name().to_string_lossy().trim().to_string();
        let fs = disk.file_system().to_string_lossy().to_string();

        out.push(DiskDriveInfo {
            mount_point: mount,
            name: if label.is_empty() {
                "Local Disk".to_string()
            } else {
                label
            },
            file_system: fs,
            kind: kind.to_string(),
            total_gb,
            used_gb,
            free_gb,
            used_percent,
            low_space_warning: used_percent >= 88.0,
            is_ssd,
        });
    }

    out.sort_by(|a, b| a.mount_point.cmp(&b.mount_point));
    out
}

#[cfg(windows)]
pub fn list_physical_disk_health() -> Vec<PhysicalDiskHealth> {
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    #[derive(Deserialize)]
    struct RawDisk {
        #[serde(rename = "FriendlyName")]
        friendly_name: Option<String>,
        #[serde(rename = "MediaType")]
        media_type: Option<String>,
        #[serde(rename = "BusType")]
        bus_type: Option<String>,
        #[serde(rename = "HealthStatus")]
        health_status: Option<String>,
        #[serde(rename = "SizeGb")]
        size_gb: Option<f64>,
        #[serde(rename = "Wear")]
        wear: Option<i64>,
        #[serde(rename = "Temperature")]
        temperature: Option<i64>,
        #[serde(rename = "PowerOnHours")]
        power_on_hours: Option<i64>,
        #[serde(rename = "ReadErrors")]
        read_errors: Option<i64>,
        #[serde(rename = "WriteErrors")]
        write_errors: Option<i64>,
    }

    let script = r#"
$ErrorActionPreference = 'SilentlyContinue'
$disks = Get-PhysicalDisk
$results = @()
foreach ($d in $disks) {
    $rel = $d | Get-StorageReliabilityCounter
    $wear = $null
    $temp = $null
    $poh = $null
    $rErr = $null
    $wErr = $null
    if ($rel) {
        if ($null -ne $rel.Wear -and $rel.Wear -ge 0 -and $rel.Wear -le 100) { $wear = [int]$rel.Wear }
        if ($null -ne $rel.Temperature -and $rel.Temperature -gt 0 -and $rel.Temperature -lt 120) { $temp = [int]$rel.Temperature }
        if ($null -ne $rel.PowerOnHours -and $rel.PowerOnHours -ge 0) { $poh = [long]$rel.PowerOnHours }
        if ($null -ne $rel.ReadErrorsUncorrected) { $rErr = [long]$rel.ReadErrorsUncorrected }
        if ($null -ne $rel.WriteErrorsUncorrected) { $wErr = [long]$rel.WriteErrorsUncorrected }
    }
    $results += [PSCustomObject]@{
        FriendlyName = [string]$d.FriendlyName
        MediaType    = [string]$d.MediaType
        BusType      = [string]$d.BusType
        HealthStatus = [string]$d.HealthStatus
        SizeGb       = [math]::Round(($d.Size / 1GB), 1)
        Wear         = $wear
        Temperature  = $temp
        PowerOnHours = $poh
        ReadErrors   = $rErr
        WriteErrors  = $wErr
    }
}
if ($results.Count -eq 0) { '[]' } else { ConvertTo-Json -InputObject @($results) -Compress }
"#;

    let Ok(out) = Command::new("powershell.exe")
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
    else {
        return Vec::new();
    };

    if !out.status.success() {
        return Vec::new();
    }

    let raw = String::from_utf8_lossy(&out.stdout).trim().to_string();
    let parsed: Vec<RawDisk> = serde_json::from_str(&raw).unwrap_or_default();

    parsed
        .into_iter()
        .map(|d| {
            let wear_percent = d.wear.and_then(|w| u32::try_from(w).ok()).map(|w| w.min(100));
            let lifespan_remaining_percent = wear_percent.map(|w| 100u32.saturating_sub(w));
            PhysicalDiskHealth {
                friendly_name: d
                    .friendly_name
                    .filter(|s| !s.trim().is_empty())
                    .unwrap_or_else(|| "Physical Disk".to_string()),
                media_type: d.media_type.unwrap_or_else(|| "SSD".to_string()),
                bus_type: d.bus_type.unwrap_or_else(|| "SATA".to_string()),
                health_status: d.health_status.unwrap_or_else(|| "Healthy".to_string()),
                size_gb: d.size_gb.unwrap_or(0.0),
                wear_percent,
                lifespan_remaining_percent,
                temperature_c: d.temperature.map(|t| t as i32),
                power_on_hours: d.power_on_hours.and_then(|p| u64::try_from(p).ok()),
                read_errors: d.read_errors.and_then(|e| u64::try_from(e).ok()),
                write_errors: d.write_errors.and_then(|e| u64::try_from(e).ok()),
            }
        })
        .collect()
}

#[cfg(windows)]
pub fn run_ssd_retrim(drive_letter: &str) -> Result<String, String> {
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let letter = drive_letter
        .trim()
        .chars()
        .next()
        .filter(|c| c.is_ascii_alphabetic())
        .ok_or_else(|| "Invalid drive letter.".to_string())?
        .to_ascii_uppercase();

    let script = format!("Optimize-Volume -DriveLetter {letter} -ReTrim -ErrorAction Stop");
    let out = Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            &script,
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("Failed to run TRIM optimization: {e}"))?;

    if out.status.success() {
        Ok(format!("SSD TRIM optimization completed on drive {letter}:\\."))
    } else {
        Err(format!(
            "TRIM optimization failed on {letter}:\\ — {}",
            String::from_utf8_lossy(&out.stderr).trim()
        ))
    }
}

#[cfg(not(windows))]
pub fn list_physical_disk_health() -> Vec<PhysicalDiskHealth> {
    Vec::new()
}

#[cfg(not(windows))]
pub fn run_ssd_retrim(_drive_letter: &str) -> Result<String, String> {
    Err("SSD TRIM is only available on Windows.".to_string())
}
