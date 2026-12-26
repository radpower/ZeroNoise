//! Read-only Anti-Cheat & Security Readiness Checker + Hardware ID Viewer.
//! 100% Anti-Cheat Safe: strictly read-only WMI/CIM, PnP, and Registry queries.
//! Never modifies SMBIOS, TPM, registry security keys, or hardware identifiers.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SecurityCheckItem {
    pub id: String,
    pub name: String,
    pub status: String, // "enabled" | "disabled" | "supported" | "unknown"
    pub value: String,
    pub detail: String,
    pub guidance: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AntiCheatCompatItem {
    pub id: String,
    pub name: String,
    pub games: String,
    pub status: String, // "ready" | "warning" | "missing"
    pub summary: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HardwareIdEntry {
    pub label: String,
    pub category: String, // "System" | "Board & BIOS" | "Storage" | "Network"
    pub value: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SecurityReadinessReport {
    pub is_windows_11: bool,
    pub uefi_mode: bool,
    pub checks: Vec<SecurityCheckItem>,
    pub anti_cheats: Vec<AntiCheatCompatItem>,
    pub hardware_ids: Vec<HardwareIdEntry>,
}

#[cfg(windows)]
pub fn get_security_readiness() -> SecurityReadinessReport {
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    #[derive(Deserialize, Default)]
    struct RawDiskId {
        #[serde(rename = "Model")]
        model: Option<String>,
        #[serde(rename = "Serial")]
        serial: Option<String>,
    }

    #[derive(Deserialize, Default)]
    struct RawNicId {
        #[serde(rename = "Name")]
        name: Option<String>,
        #[serde(rename = "Mac")]
        mac: Option<String>,
    }

    #[derive(Deserialize, Default)]
    struct RawReport {
        #[serde(rename = "OsBuild")]
        os_build: Option<u32>,
        #[serde(rename = "TpmPresent")]
        tpm_present: Option<bool>,
        #[serde(rename = "TpmReady")]
        tpm_ready: Option<bool>,
        #[serde(rename = "TpmSpec")]
        tpm_spec: Option<String>,
        #[serde(rename = "PnpTpmName")]
        pnp_tpm_name: Option<String>,
        #[serde(rename = "PnpTpmOk")]
        pnp_tpm_ok: Option<bool>,
        #[serde(rename = "SecureBootReg")]
        secure_boot_reg: Option<i32>,
        #[serde(rename = "SecureBootCmd")]
        secure_boot_cmd: Option<bool>,
        #[serde(rename = "VbsStatus")]
        vbs_status: Option<u32>,
        #[serde(rename = "SecRunning")]
        sec_running: Option<Vec<u32>>,
        #[serde(rename = "AvailProps")]
        avail_props: Option<Vec<u32>>,
        #[serde(rename = "HvciReg")]
        hvci_reg: Option<i32>,
        #[serde(rename = "SystemUuid")]
        system_uuid: Option<String>,
        #[serde(rename = "MbProduct")]
        mb_product: Option<String>,
        #[serde(rename = "MbSerial")]
        mb_serial: Option<String>,
        #[serde(rename = "BiosVersion")]
        bios_version: Option<String>,
        #[serde(rename = "BiosSerial")]
        bios_serial: Option<String>,
        #[serde(rename = "CpuId")]
        cpu_id: Option<String>,
        #[serde(rename = "Disks")]
        disks: Option<Vec<RawDiskId>>,
        #[serde(rename = "Nics")]
        nics: Option<Vec<RawNicId>>,
    }

    let script = r#"
$ErrorActionPreference = 'SilentlyContinue'
$os = Get-CimInstance Win32_OperatingSystem | Select-Object -First 1
$osBuild = 0
if ($os -and $os.BuildNumber) { [int]::TryParse([string]$os.BuildNumber, [ref]$osBuild) | Out-Null }

$tpm = Get-Tpm
$tpmCim = Get-CimInstance -Namespace root\cimv2\security\microsofttpm -ClassName Win32_Tpm | Select-Object -First 1
$pnpTpm = Get-PnpDevice -Class SecurityDevices | Where-Object { $_.FriendlyName -match 'Trusted Platform Module|TPM' } | Select-Object -First 1

$sbRegVal = $null
$sbKey = Get-ItemProperty -Path 'HKLM:\SYSTEM\CurrentControlSet\Control\SecureBoot\State' -Name 'UEFISecureBootEnabled' -ErrorAction SilentlyContinue
if ($null -ne $sbKey -and $null -ne $sbKey.UEFISecureBootEnabled) { $sbRegVal = [int]$sbKey.UEFISecureBootEnabled }

$sbCmd = $null
try { $sbCmd = [bool](Confirm-SecureBootUEFI) } catch {}

$dg = Get-CimInstance -Namespace root\microsoft\windows\deviceguard -ClassName Win32_DeviceGuard | Select-Object -First 1
$hvciKey = Get-ItemProperty -Path 'HKLM:\SYSTEM\CurrentControlSet\Control\DeviceGuard\Scenarios\HypervisorEnforcedCodeIntegrity' -Name 'Enabled' -ErrorAction SilentlyContinue
$hvciRegVal = if ($null -ne $hvciKey -and $null -ne $hvciKey.Enabled) { [int]$hvciKey.Enabled } else { $null }

$csProd = Get-CimInstance Win32_ComputerSystemProduct | Select-Object -First 1
$mb = Get-CimInstance Win32_BaseBoard | Select-Object -First 1
$bios = Get-CimInstance Win32_BIOS | Select-Object -First 1
$cpu = Get-CimInstance Win32_Processor | Select-Object -First 1

$disks = @(Get-CimInstance Win32_DiskDrive | ForEach-Object {
    [PSCustomObject]@{
        Model  = ([string]$_.Model).Trim()
        Serial = ([string]$_.SerialNumber).Trim()
    }
})

$nics = @(Get-CimInstance Win32_NetworkAdapterConfiguration | Where-Object { $_.IPEnabled -and $_.MACAddress } | ForEach-Object {
    [PSCustomObject]@{
        Name = ([string]$_.Description).Trim()
        Mac  = ([string]$_.MACAddress).Trim()
    }
})

$secRun = @()
if ($dg -and $dg.SecurityServicesRunning) { $secRun = @($dg.SecurityServicesRunning | ForEach-Object { [int]$_ }) }
$availP = @()
if ($dg -and $dg.AvailableSecurityProperties) { $availP = @($dg.AvailableSecurityProperties | ForEach-Object { [int]$_ }) }

[PSCustomObject]@{
    OsBuild       = $osBuild
    TpmPresent    = if ($tpm) { [bool]$tpm.TpmPresent } else { $null }
    TpmReady      = if ($tpm) { [bool]$tpm.TpmReady } else { $null }
    TpmSpec       = if ($tpmCim) { ([string]$tpmCim.SpecVersion).Trim() } else { '' }
    PnpTpmName    = if ($pnpTpm) { ([string]$pnpTpm.FriendlyName).Trim() } else { '' }
    PnpTpmOk      = if ($pnpTpm) { $pnpTpm.Status -eq 'OK' } else { $false }
    SecureBootReg = $sbRegVal
    SecureBootCmd = $sbCmd
    VbsStatus     = if ($dg) { [int]$dg.VirtualizationBasedSecurityStatus } else { $null }
    SecRunning    = $secRun
    AvailProps    = $availP
    HvciReg       = $hvciRegVal
    SystemUuid    = if ($csProd) { ([string]$csProd.UUID).Trim() } else { '' }
    MbProduct     = if ($mb) { (([string]$mb.Manufacturer + ' ' + [string]$mb.Product).Trim()) } else { '' }
    MbSerial      = if ($mb) { ([string]$mb.SerialNumber).Trim() } else { '' }
    BiosVersion   = if ($bios) { ([string]$bios.SMBIOSBIOSVersion).Trim() } else { '' }
    BiosSerial    = if ($bios) { ([string]$bios.SerialNumber).Trim() } else { '' }
    CpuId         = if ($cpu) { ([string]$cpu.ProcessorId).Trim() } else { '' }
    Disks         = $disks
    Nics          = $nics
} | ConvertTo-Json -Depth 4 -Compress
"#;

    let raw: RawReport = Command::new("powershell.exe")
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

    let is_windows_11 = raw.os_build.unwrap_or(0) >= 22000;

    // 1. TPM 2.0 detection (combines Get-Tpm/Win32_Tpm when elevated + PnP SecurityDevices fallback when standard user)
    let pnp_name = raw.pnp_tpm_name.clone().unwrap_or_default();
    let tpm_spec = raw.tpm_spec.clone().unwrap_or_default();
    let pnp_is_20 = raw.pnp_tpm_ok.unwrap_or(false) && pnp_name.contains("2.0");
    let spec_is_20 = tpm_spec.starts_with("2.0");
    let tpm_20_ok = (raw.tpm_present.unwrap_or(false) && raw.tpm_ready.unwrap_or(false) && (spec_is_20 || pnp_is_20 || tpm_spec.is_empty()))
        || pnp_is_20;
    let tpm_present_any = raw.tpm_present.unwrap_or(false) || raw.pnp_tpm_ok.unwrap_or(false);

    let tpm_check = if tpm_20_ok {
        let label = if !tpm_spec.is_empty() {
            format!("TPM {}", tpm_spec.split(',').next().unwrap_or("2.0").trim())
        } else if !pnp_name.is_empty() {
            "TPM 2.0 Ready".to_string()
        } else {
            "TPM 2.0 Enabled".to_string()
        };
        SecurityCheckItem {
            id: "tpm".into(),
            name: "TPM 2.0 (fTPM / PTT)".into(),
            status: "enabled".into(),
            value: label,
            detail: if !pnp_name.is_empty() {
                format!("Hardware device detected: {pnp_name}.")
            } else {
                "Trusted Platform Module 2.0 is active and ready.".into()
            },
            guidance: None,
        }
    } else if tpm_present_any {
        SecurityCheckItem {
            id: "tpm".into(),
            name: "TPM 2.0 (fTPM / PTT)".into(),
            status: "disabled".into(),
            value: if !tpm_spec.is_empty() {
                format!("TPM {tpm_spec} (Not Ready)")
            } else {
                "TPM Not Ready".into()
            },
            detail: "A TPM device was found but is not initialized or is older than 2.0.".into(),
            guidance: Some("Open BIOS -> Security -> Enable AMD fTPM or Intel PTT (TPM 2.0).".into()),
        }
    } else {
        SecurityCheckItem {
            id: "tpm".into(),
            name: "TPM 2.0 (fTPM / PTT)".into(),
            status: "disabled".into(),
            value: "Disabled / Missing".into(),
            detail: "No active TPM 2.0 device detected by Windows.".into(),
            guidance: Some("Enable AMD fTPM or Intel PTT in your motherboard BIOS settings.".into()),
        }
    };

    // 2. Secure Boot detection (Registry works both elevated & standard; Confirm-SecureBootUEFI confirms)
    let uefi_mode = raw.secure_boot_reg.is_some() || raw.secure_boot_cmd.is_some();
    let secure_boot_on = raw.secure_boot_cmd.unwrap_or(false) || raw.secure_boot_reg == Some(1);
    let secure_boot_check = if secure_boot_on {
        SecurityCheckItem {
            id: "secure_boot".into(),
            name: "UEFI Secure Boot".into(),
            status: "enabled".into(),
            value: "Enabled (UEFI)".into(),
            detail: "Bootloader cryptographic verification is active.".into(),
            guidance: None,
        }
    } else if uefi_mode {
        SecurityCheckItem {
            id: "secure_boot".into(),
            name: "UEFI Secure Boot".into(),
            status: "disabled".into(),
            value: "Disabled".into(),
            detail: "System boots in UEFI mode, but Secure Boot is currently off.".into(),
            guidance: Some("In BIOS -> Boot -> Secure Boot, set OS Type to 'Windows UEFI mode' and restore factory keys.".into()),
        }
    } else {
        SecurityCheckItem {
            id: "secure_boot".into(),
            name: "UEFI Secure Boot".into(),
            status: "disabled".into(),
            value: "Legacy BIOS / Unsupported".into(),
            detail: "Secure Boot registry state is unavailable (CSM / Legacy BIOS mode).".into(),
            guidance: Some("Disable CSM in BIOS and convert the OS drive to GPT/UEFI to enable Secure Boot.".into()),
        }
    };

    // 3. HVCI / Memory Integrity
    let sec_running = raw.sec_running.unwrap_or_default();
    let avail_props = raw.avail_props.unwrap_or_default();
    let hvci_running = sec_running.contains(&2);
    let hvci_configured = raw.hvci_reg == Some(1);
    let hvci_check = if hvci_running {
        SecurityCheckItem {
            id: "hvci".into(),
            name: "HVCI (Memory Integrity)".into(),
            status: "enabled".into(),
            value: "Running".into(),
            detail: "Kernel-mode code integrity protection is actively enforced.".into(),
            guidance: None,
        }
    } else if hvci_configured {
        SecurityCheckItem {
            id: "hvci".into(),
            name: "HVCI (Memory Integrity)".into(),
            status: "supported".into(),
            value: "Pending Reboot".into(),
            detail: "Memory Integrity is enabled in settings and awaiting a Windows restart.".into(),
            guidance: Some("Restart your PC so Windows activates HVCI cleanly.".into()),
        }
    } else {
        SecurityCheckItem {
            id: "hvci".into(),
            name: "HVCI (Memory Integrity)".into(),
            status: "disabled".into(),
            value: "Off (Max FPS Mode)".into(),
            detail: "Memory Integrity is disabled. Slightly higher FPS in some games, but Vanguard/FACEIT may ask for it on certain accounts.".into(),
            guidance: Some("To enable: Windows Security -> Device Security -> Core Isolation -> Memory Integrity.".into()),
        }
    };

    // 4. VBS (Virtualization-Based Security)
    let vbs_status = raw.vbs_status.unwrap_or(0);
    let vbs_running = vbs_status == 2;
    let vbs_check = if vbs_running {
        SecurityCheckItem {
            id: "vbs".into(),
            name: "VBS (Virtualization Security)".into(),
            status: "enabled".into(),
            value: "Running".into(),
            detail: "Hardware virtualization isolation is active (required when HVCI is enabled).".into(),
            guidance: None,
        }
    } else if vbs_status == 1 {
        SecurityCheckItem {
            id: "vbs".into(),
            name: "VBS (Virtualization Security)".into(),
            status: "supported".into(),
            value: "Configured (Idle)".into(),
            detail: "VBS is configured but not currently enforcing isolation.".into(),
            guidance: None,
        }
    } else {
        SecurityCheckItem {
            id: "vbs".into(),
            name: "VBS (Virtualization Security)".into(),
            status: "disabled".into(),
            value: "Off (Low Overhead)".into(),
            detail: "VBS is off — lowest CPU/memory overhead for pure gaming performance.".into(),
            guidance: Some("Enable SVM (AMD) or VT-x (Intel) in BIOS if you plan to turn on Core Isolation / HVCI.".into()),
        }
    };

    // 5. DMA Protection / IOMMU Hardware Support (Win32_DeviceGuard AvailableSecurityProperties contains 3)
    let dma_supported = avail_props.contains(&3);
    let dma_check = if dma_supported {
        SecurityCheckItem {
            id: "dma".into(),
            name: "DMA Protection / IOMMU".into(),
            status: "supported".into(),
            value: "Hardware Ready".into(),
            detail: "Motherboard & CPU report DMA Protection capability to Windows Device Guard.".into(),
            guidance: None,
        }
    } else {
        SecurityCheckItem {
            id: "dma".into(),
            name: "DMA Protection / IOMMU".into(),
            status: "disabled".into(),
            value: "Not Reported".into(),
            detail: "IOMMU / VT-d DMA protection is not currently exposed by BIOS.".into(),
            guidance: Some("Optional: enable IOMMU (AMD) or VT-d (Intel) in BIOS for strict FACEIT/tournament setups.".into()),
        }
    };

    // Anti-Cheat Compatibility Matrix
    let vanguard = if tpm_20_ok && secure_boot_on && hvci_running {
        AntiCheatCompatItem {
            id: "vanguard".into(),
            name: "Riot Vanguard".into(),
            games: "VALORANT · League of Legends".into(),
            status: "ready".into(),
            summary: "All requirements met (TPM 2.0, Secure Boot & HVCI active).".into(),
        }
    } else if tpm_20_ok && secure_boot_on {
        AntiCheatCompatItem {
            id: "vanguard".into(),
            name: "Riot Vanguard".into(),
            games: "VALORANT · League of Legends".into(),
            status: if is_windows_11 { "warning".into() } else { "ready".into() },
            summary: if is_windows_11 {
                "TPM 2.0 & Secure Boot OK. Enable HVCI (Memory Integrity) if VAN9005/HVCI warning appears.".into()
            } else {
                "TPM 2.0 & Secure Boot OK for Windows 10.".into()
            },
        }
    } else {
        let mut missing = Vec::new();
        if !tpm_20_ok {
            missing.push("TPM 2.0");
        }
        if !secure_boot_on {
            missing.push("Secure Boot");
        }
        AntiCheatCompatItem {
            id: "vanguard".into(),
            name: "Riot Vanguard".into(),
            games: "VALORANT · League of Legends".into(),
            status: "missing".into(),
            summary: format!("Missing required BIOS feature(s): {}.", missing.join(" & ")),
        }
    };

    let faceit = if tpm_20_ok && secure_boot_on && dma_supported {
        AntiCheatCompatItem {
            id: "faceit".into(),
            name: "FACEIT Anti-Cheat".into(),
            games: "Counter-Strike 2 Competitive".into(),
            status: "ready".into(),
            summary: "TPM 2.0, Secure Boot & DMA Protection hardware ready.".into(),
        }
    } else if tpm_20_ok && secure_boot_on {
        AntiCheatCompatItem {
            id: "faceit".into(),
            name: "FACEIT Anti-Cheat".into(),
            games: "Counter-Strike 2 Competitive".into(),
            status: "warning".into(),
            summary: "TPM 2.0 & Secure Boot OK. Enable IOMMU/VT-d in BIOS if FACEIT prompts for DMA protection.".into(),
        }
    } else {
        AntiCheatCompatItem {
            id: "faceit".into(),
            name: "FACEIT Anti-Cheat".into(),
            games: "Counter-Strike 2 Competitive".into(),
            status: "missing".into(),
            summary: "Requires both TPM 2.0 and UEFI Secure Boot enabled in BIOS.".into(),
        }
    };

    let ricochet = if tpm_20_ok && secure_boot_on {
        AntiCheatCompatItem {
            id: "ricochet".into(),
            name: "RICOCHET Anti-Cheat".into(),
            games: "Call of Duty · Warzone Ranked".into(),
            status: "ready".into(),
            summary: "TPM 2.0 and Secure Boot verified for Ranked Play.".into(),
        }
    } else {
        AntiCheatCompatItem {
            id: "ricochet".into(),
            name: "RICOCHET Anti-Cheat".into(),
            games: "Call of Duty · Warzone Ranked".into(),
            status: "missing".into(),
            summary: "Call of Duty requires TPM 2.0 and Secure Boot enabled.".into(),
        }
    };

    let eac_be = AntiCheatCompatItem {
        id: "eac_be".into(),
        name: "EAC & BattlEye".into(),
        games: "Fortnite · Apex · R6 Siege · Rust".into(),
        status: "ready".into(),
        summary: if vbs_running {
            "Compatible (VBS/HVCI active — slightly safer, small FPS overhead).".into()
        } else {
            "Compatible (VBS off — optimal lowest latency & maximum FPS).".into()
        },
    };

    // Read-Only Hardware IDs (for warranty / RMA / support diagnostics)
    let mut hardware_ids = Vec::new();
    let push_if = |list: &mut Vec<HardwareIdEntry>, label: &str, category: &str, val: Option<&str>| {
        if let Some(s) = val {
            let trimmed = s.trim();
            if !trimmed.is_empty() {
                list.push(HardwareIdEntry {
                    label: label.to_string(),
                    category: category.to_string(),
                    value: trimmed.to_string(),
                });
            }
        }
    };

    push_if(&mut hardware_ids, "System UUID", "System", raw.system_uuid.as_deref());
    push_if(&mut hardware_ids, "CPU Processor ID", "System", raw.cpu_id.as_deref());
    push_if(&mut hardware_ids, "Motherboard Model", "Board & BIOS", raw.mb_product.as_deref());
    push_if(&mut hardware_ids, "Motherboard Serial", "Board & BIOS", raw.mb_serial.as_deref());
    push_if(&mut hardware_ids, "BIOS Version", "Board & BIOS", raw.bios_version.as_deref());
    push_if(&mut hardware_ids, "BIOS Serial", "Board & BIOS", raw.bios_serial.as_deref());

    if let Some(disks) = raw.disks {
        for (idx, d) in disks.into_iter().enumerate() {
            let model = d.model.unwrap_or_else(|| format!("Disk #{}", idx + 1));
            let serial = d.serial.unwrap_or_default();
            if !serial.is_empty() {
                hardware_ids.push(HardwareIdEntry {
                    label: format!("Disk {} ({})", idx + 1, model),
                    category: "Storage".into(),
                    value: serial,
                });
            }
        }
    }

    if let Some(nics) = raw.nics {
        for (idx, n) in nics.into_iter().enumerate() {
            let name = n.name.unwrap_or_else(|| format!("Adapter #{}", idx + 1));
            let mac = n.mac.unwrap_or_default();
            if !mac.is_empty() {
                hardware_ids.push(HardwareIdEntry {
                    label: format!("NIC MAC ({})", name),
                    category: "Network".into(),
                    value: mac,
                });
            }
        }
    }

    SecurityReadinessReport {
        is_windows_11,
        uefi_mode,
        checks: vec![tpm_check, secure_boot_check, hvci_check, vbs_check, dma_check],
        anti_cheats: vec![vanguard, faceit, ricochet, eac_be],
        hardware_ids,
    }
}

#[cfg(not(windows))]
pub fn get_security_readiness() -> SecurityReadinessReport {
    SecurityReadinessReport {
        is_windows_11: false,
        uefi_mode: false,
        checks: Vec::new(),
        anti_cheats: Vec::new(),
        hardware_ids: Vec::new(),
    }
}

// ---------------------------------------------------------------------------
// GPU Driver & Windows Crash Event Log Viewer (Read-Only, Last 14 Days)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CrashEventEntry {
    pub timestamp: String,
    pub category: String, // "gpu_tdr" | "app_crash" | "bsod_power"
    pub source: String,
    pub event_id: u32,
    pub level: String, // "critical" | "error" | "warning"
    pub summary: String,
    pub detail: String,
}

#[cfg(windows)]
pub fn list_recent_crash_events() -> Vec<CrashEventEntry> {
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    #[derive(Deserialize)]
    struct RawCrashEvent {
        #[serde(rename = "Time")]
        time: Option<String>,
        #[serde(rename = "Category")]
        category: Option<String>,
        #[serde(rename = "Source")]
        source: Option<String>,
        #[serde(rename = "Id")]
        id: Option<u32>,
        #[serde(rename = "Level")]
        level: Option<String>,
        #[serde(rename = "Message")]
        message: Option<String>,
    }

    let script = r#"
$ErrorActionPreference = 'SilentlyContinue'
$since = (Get-Date).AddDays(-14)
$items = @()

$sysEvents = Get-WinEvent -FilterHashtable @{
    LogName = 'System'
    Id = @(4101, 41, 1001)
    StartTime = $since
} -MaxEvents 25

foreach ($e in $sysEvents) {
    $prov = [string]$e.ProviderName
    $cat = if ($e.Id -eq 4101 -or $prov -match 'Display|nvlddmkm|amdkmdag|amdwddmg|igfx') {
        'gpu_tdr'
    } elseif ($e.Id -eq 41 -or ($e.Id -eq 1001 -and $prov -match 'BugCheck|WER')) {
        'bsod_power'
    } else {
        continue
    }
    $lvl = if ($e.Id -eq 41 -or $e.Id -eq 1001) { 'critical' } else { 'warning' }
    $items += [PSCustomObject]@{
        Time     = $e.TimeCreated.ToString('yyyy-MM-dd HH:mm')
        Category = $cat
        Source   = $prov
        Id       = [int]$e.Id
        Level    = $lvl
        Message  = ([string]$e.Message)
    }
}

$appEvents = Get-WinEvent -FilterHashtable @{
    LogName = 'Application'
    Id = @(1000, 1002)
    StartTime = $since
} -MaxEvents 20

foreach ($e in $appEvents) {
    $items += [PSCustomObject]@{
        Time     = $e.TimeCreated.ToString('yyyy-MM-dd HH:mm')
        Category = 'app_crash'
        Source   = [string]$e.ProviderName
        Id       = [int]$e.Id
        Level    = 'error'
        Message  = ([string]$e.Message)
    }
}

$sorted = @($items | Sort-Object -Property Time -Descending | Select-Object -First 25)
if ($sorted.Count -eq 0) { '[]' } else { ConvertTo-Json -InputObject @($sorted) -Depth 3 -Compress }
"#;

    let out = Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            script,
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output();

    let Ok(out) = out else {
        return Vec::new();
    };
    if !out.status.success() {
        return Vec::new();
    }

    let raw_list: Vec<RawCrashEvent> = serde_json::from_slice(&out.stdout).unwrap_or_default();
    raw_list
        .into_iter()
        .map(|raw| {
            let category = raw.category.unwrap_or_else(|| "app_crash".into());
            let source = raw.source.unwrap_or_else(|| "Windows".into());
            let event_id = raw.id.unwrap_or(0);
            let level = raw.level.unwrap_or_else(|| "error".into());
            let msg = raw
                .message
                .unwrap_or_default()
                .replace('\r', " ")
                .replace('\n', " ");
            let compact: String = msg.split_whitespace().collect::<Vec<_>>().join(" ");
            let detail = if compact.chars().count() > 260 {
                format!("{}...", compact.chars().take(260).collect::<String>())
            } else {
                compact.clone()
            };

            let summary = match category.as_str() {
                "gpu_tdr" => format!("GPU Driver Timeout / Recovery (Event {event_id})"),
                "bsod_power" => {
                    if event_id == 41 {
                        "Unexpected Reboot / Power Loss (Kernel-Power 41)".into()
                    } else {
                        "Windows BugCheck / Blue Screen (Event 1001)".into()
                    }
                }
                _ => {
                    // Try to extract the faulting executable name from Event 1000/1002 message
                    let exe_guess = compact
                        .split_whitespace()
                        .find(|tok| {
                            let clean = tok.trim_matches(|c: char| !c.is_alphanumeric() && c != '.' && c != '_' && c != '-');
                            clean.to_ascii_lowercase().ends_with(".exe")
                        })
                        .map(|tok| tok.trim_matches(|c: char| !c.is_alphanumeric() && c != '.' && c != '_' && c != '-'));
                    match exe_guess {
                        Some(exe) if event_id == 1002 => format!("{exe} stopped responding (Hang)"),
                        Some(exe) => format!("{exe} crashed (Application Error)"),
                        None if event_id == 1002 => "Application Hang (Event 1002)".into(),
                        None => "Application Crash (Event 1000)".into(),
                    }
                }
            };

            CrashEventEntry {
                timestamp: raw.time.unwrap_or_else(|| "Unknown".into()),
                category,
                source,
                event_id,
                level,
                summary,
                detail,
            }
        })
        .collect()
}

#[cfg(not(windows))]
pub fn list_recent_crash_events() -> Vec<CrashEventEntry> {
    Vec::new()
}
