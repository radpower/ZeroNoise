//! Storage Space Monitor, Real S.M.A.R.T. / NVMe Physical Disk Health & Lifespan Cycles,
//! and Safe Windows SSD TRIM (`Optimize-Volume -ReTrim`).
//! 100% Anti-Cheat Safe: uses native Windows Storage & WMI S.M.A.R.T. APIs (zero kernel drivers).

use serde::{Deserialize, Serialize};
use sysinfo::Disks;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiskDriveInfo {
    pub mount_point: String,
    pub name: String,
    pub file_system: String,
    pub kind: String, // "SSD" | "HDD" | "Removable" | "Unknown"
    pub total_gb: f64,
    pub used_gb: f64,
    pub free_gb: f64,
    pub used_percent: f32,
    pub low_space_warning: bool,
    pub is_ssd: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PhysicalDiskHealth {
    pub friendly_name: String,
    pub media_type: String, // "SSD" | "HDD" | "NVMe" | "Unspecified"
    pub bus_type: String,   // "NVMe" | "SATA" | "USB" | ...
    pub health_status: String,
    pub size_gb: f64,
    pub wear_percent: Option<u32>,
    pub lifespan_remaining_percent: Option<u32>,
    pub temperature_c: Option<i32>,
    pub power_on_hours: Option<u64>,
    pub read_errors: Option<u64>,
    pub write_errors: Option<u64>,
    pub smart_source: String, // "S.M.A.R.T." | "NVMe Health" | "Windows Storage"
}

fn round1(v: f64) -> f64 {
    (v * 10.0).round() / 10.0
}

pub fn list_storage_drives() -> Vec<DiskDriveInfo> {
    let disks = Disks::new_with_refreshed_list();
    let mut drives: Vec<DiskDriveInfo> = disks
        .iter()
        .filter_map(|d| {
            let total = d.total_space();
            if total == 0 {
                return None;
            }
            let avail = d.available_space();
            let used = total.saturating_sub(avail);

            let total_gb = round1(total as f64 / 1_073_741_824.0);
            let free_gb = round1(avail as f64 / 1_073_741_824.0);
            let used_gb = round1(used as f64 / 1_073_741_824.0);
            let used_percent = ((used as f64 / total as f64) * 1000.0).round() as f32 / 10.0;

            let kind = match d.kind() {
                sysinfo::DiskKind::SSD => "SSD",
                sysinfo::DiskKind::HDD => "HDD",
                sysinfo::DiskKind::Unknown(_) => {
                    if d.is_removable() {
                        "Removable"
                    } else {
                        "Unknown"
                    }
                }
            };

            let mount = d.mount_point().to_string_lossy().to_string();
            let label = d.name().to_string_lossy().trim().to_string();
            let fs = d.file_system().to_string_lossy().to_string();
            let low_space_warning = free_gb < 25.0 || used_percent >= 90.0;
            let is_ssd = kind == "SSD";

            Some(DiskDriveInfo {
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
                low_space_warning,
                is_ssd,
            })
        })
        .collect();

    drives.sort_by(|a, b| a.mount_point.cmp(&b.mount_point));
    drives
}

/// Reads real S.M.A.R.T. attributes from WMI `MSStorageDriver_FailurePredictData` (matching CrystalDiskInfo
/// attributes 0xE7 SSD Life Left, 0xCA Lifetime Used, 0xA9 Remaining Life, 0xE9 Media Wearout,
/// 0xB1/0xAD Wear Leveling, 0xC2 Temp, 0x09 Power-On Hours, 0x05/0xC5/0xC6 HDD Sectors)
/// and combines them with NVMe `Get-StorageReliabilityCounter`.
/// Never fabricates 100% from an unpopulated SATA `Wear == 0` field!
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
        #[serde(rename = "Lifespan")]
        lifespan: Option<i64>,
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
        #[serde(rename = "Source")]
        source: Option<String>,
    }

    let script = r#"
$ErrorActionPreference = 'SilentlyContinue'

# Build map of Win32_DiskDrive index -> normalized PNPDeviceID prefix for accurate SMART matching
$pnpByIdx = @{}
foreach ($wd in @(Get-CimInstance Win32_DiskDrive)) {
    if ($null -ne $wd.Index -and $wd.PNPDeviceID) {
        $pnpByIdx[[string]$wd.Index] = ([string]$wd.PNPDeviceID).ToUpperInvariant()
    }
}

# Read raw 512-byte S.M.A.R.T. vendor tables from WMI (requires Admin; ZeroNoise runs elevated)
$smartList = @()
foreach ($sp in @(Get-CimInstance -Namespace root\wmi -ClassName MSStorageDriver_FailurePredictData)) {
    $v = $sp.VendorSpecific
    if (-not $v -or $v.Length -lt 362) { continue }
    $attrs = @{}
    for ($i = 2; $i -le ($v.Length - 12); $i += 12) {
        $id = [int]$v[$i]
        if ($id -eq 0) { continue }
        $cur = [int]$v[$i + 3]
        $worst = [int]$v[$i + 4]
        $raw = [uint64]$v[$i + 5] + ([uint64]$v[$i + 6] -shl 8) + ([uint64]$v[$i + 7] -shl 16) + ([uint64]$v[$i + 8] -shl 24)
        $attrs[$id] = [PSCustomObject]@{ Cur = $cur; Worst = $worst; Raw = $raw; RawLow = [int]$v[$i + 5] }
    }
    $smartList += [PSCustomObject]@{
        Instance = ([string]$sp.InstanceName).ToUpperInvariant()
        Attrs    = $attrs
    }
}

$disks = @(Get-PhysicalDisk)
$results = @()

foreach ($d in $disks) {
    $devId = [string]$d.DeviceId
    $bus = [string]$d.BusType
    $media = [string]$d.MediaType
    $isNvme = ($bus -eq 'NVMe')
    $isHdd = ($media -eq 'HDD')

    $rel = $d | Get-StorageReliabilityCounter

    # Match WMI SMART entry by PNPDeviceID prefix
    $smart = $null
    $pnp = $pnpByIdx[$devId]
    if ($pnp -and $smartList.Count -gt 0) {
        foreach ($s in $smartList) {
            if ($s.Instance.StartsWith($pnp) -or $s.Instance.Contains($pnp)) {
                $smart = $s
                break
            }
        }
    }

    $lifespan = $null
    $wear = $null
    $temp = $null
    $poh = $null
    $rErr = $null
    $wErr = $null
    $source = 'Windows Storage'

    # 1. Prefer raw S.M.A.R.T. attributes when available (matches CrystalDiskInfo on SATA SSDs & HDDs!)
    if ($smart -and $smart.Attrs.Count -gt 0) {
        $a = $smart.Attrs
        $source = 'S.M.A.R.T.'

        if (-not $isHdd) {
            # SSD Remaining Lifespan % priority order (CrystalDiskInfo standard):
            # 231 (0xE7) SSD Life Left (Kingston A400/KC, Corsair, SanDisk, WD, Intel)
            # 202 (0xCA) Percent Lifetime Used (Crucial MX/BX)
            # 169 (0xA9) Remaining Lifetime % (Phison/ADATA/Patriot)
            # 233 (0xE9) Media Wearout Indicator (Intel/Kingston/Crucial)
            # 177 (0xB1) Wear Leveling Count (Samsung SATA EVO/PRO)
            # 173 (0xAD) Wear Leveling Count (WD/Micron)
            if ($a.ContainsKey(231)) {
                $val = $a[231].Cur
                if ($val -ge 1 -and $val -le 100) { $lifespan = $val }
                elseif ($a[231].RawLow -ge 1 -and $a[231].RawLow -le 100) { $lifespan = $a[231].RawLow }
            } elseif ($a.ContainsKey(202)) {
                $used = [int]($a[202].Raw -band 0xFF)
                if ($a[202].Cur -ge 1 -and $a[202].Cur -le 100) { $lifespan = $a[202].Cur }
                elseif ($used -ge 0 -and $used -le 100) { $lifespan = 100 - $used }
            } elseif ($a.ContainsKey(169)) {
                $val = $a[169].Cur
                if ($val -ge 1 -and $val -le 100) { $lifespan = $val }
            } elseif ($a.ContainsKey(233)) {
                $val = $a[233].Cur
                if ($val -ge 1 -and $val -le 100) { $lifespan = $val }
            } elseif ($a.ContainsKey(177)) {
                $val = $a[177].Cur
                if ($val -ge 1 -and $val -le 100) { $lifespan = $val }
            } elseif ($a.ContainsKey(173)) {
                $val = $a[173].Cur
                if ($val -ge 1 -and $val -le 100) { $lifespan = $val }
            }
            if ($null -ne $lifespan) {
                $wear = [math]::Max(0, [math]::Min(100, 100 - $lifespan))
            }
        } else {
            # HDD Health % based on Reallocated (0x05), Pending (0xC5), Uncorrectable (0xC6)
            $realloc = if ($a.ContainsKey(5)) { [int]$a[5].Raw } else { 0 }
            $pending = if ($a.ContainsKey(197)) { [int]$a[197].Raw } else { 0 }
            $uncorr  = if ($a.ContainsKey(198)) { [int]$a[198].Raw } else { 0 }
            $badTotal = $realloc + $pending + $uncorr
            $hddHealth = [math]::Max(0, 100 - ($realloc * 2) - ($pending * 5) - ($uncorr * 5))
            $lifespan = $hddHealth
            $wear = 100 - $hddHealth
            if ($badTotal -gt 0) { $rErr = [long]$badTotal }
        }

        # Temperature (0xC2 = 194 or 0xBE = 190)
        if ($a.ContainsKey(194) -and $a[194].RawLow -gt 5 -and $a[194].RawLow -lt 110) {
            $temp = $a[194].RawLow
        } elseif ($a.ContainsKey(190) -and $a[190].RawLow -gt 5 -and $a[190].RawLow -lt 110) {
            $temp = $a[190].RawLow
        }

        # Power-On Hours (0x09 = 9)
        if ($a.ContainsKey(9) -and $a[9].Raw -gt 0 -and $a[9].Raw -lt 500000) {
            $poh = [long]$a[9].Raw
        }
    }

    # 2. Fill missing telemetry from Windows StorageReliabilityCounter
    # IMPORTANT: Only trust $rel.Wear == 0 on NVMe drives (stornvme maps real NVMe PercentageUsed).
    # On SATA drives where SMART wasn't read, $rel.Wear == 0 is unpopulated — only accept > 0!
    if ($rel) {
        if ($null -eq $lifespan -and $null -ne $rel.Wear -and $rel.Wear -ge 0 -and $rel.Wear -le 100) {
            if ($isNvme -or [int]$rel.Wear -gt 0) {
                $wear = [int]$rel.Wear
                $lifespan = 100 - $wear
                if ($isNvme) { $source = 'NVMe Health' }
            }
        }
        if ($null -eq $temp -and $null -ne $rel.Temperature -and $rel.Temperature -gt 5 -and $rel.Temperature -lt 115) {
            $temp = [int]$rel.Temperature
        }
        if ($null -eq $poh -and $null -ne $rel.PowerOnHours -and $rel.PowerOnHours -gt 0) {
            $poh = [long]$rel.PowerOnHours
        }
        if ($null -eq $rErr -and $null -ne $rel.ReadErrorsUncorrected) {
            $rErr = [long]$rel.ReadErrorsUncorrected
        }
        if ($null -eq $wErr -and $null -ne $rel.WriteErrorsUncorrected) {
            $wErr = [long]$rel.WriteErrorsUncorrected
        }
    }

    $results += [PSCustomObject]@{
        FriendlyName = [string]$d.FriendlyName
        MediaType    = $media
        BusType      = $bus
        HealthStatus = [string]$d.HealthStatus
        SizeGb       = [math]::Round(($d.Size / 1GB), 1)
        Lifespan     = $lifespan
        Wear         = $wear
        Temperature  = $temp
        PowerOnHours = $poh
        ReadErrors   = $rErr
        WriteErrors  = $wErr
        Source       = $source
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
            let lifespan_remaining_percent = d
                .lifespan
                .and_then(|v| u32::try_from(v).ok())
                .map(|v| v.min(100));
            let wear_percent = d
                .wear
                .and_then(|v| u32::try_from(v).ok())
                .map(|v| v.min(100))
                .or_else(|| lifespan_remaining_percent.map(|l| 100u32.saturating_sub(l)));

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
                smart_source: d.source.unwrap_or_else(|| "Windows Storage".to_string()),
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
        .map_err(|e| format!("Failed to invoke Optimize-Volume: {e}"))?;

    if out.status.success() {
        Ok(format!("SSD TRIM completed cleanly on drive {letter}:\\."))
    } else {
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        Err(if stderr.is_empty() {
            format!("TRIM failed on drive {letter}:\\ (requires Administrator).")
        } else {
            format!("TRIM failed on {letter}:\\: {stderr}")
        })
    }
}

#[cfg(not(windows))]
pub fn list_physical_disk_health() -> Vec<PhysicalDiskHealth> {
    Vec::new()
}

#[cfg(not(windows))]
pub fn run_ssd_retrim(_drive_letter: &str) -> Result<String, String> {
    Err("Windows only.".to_string())
}
