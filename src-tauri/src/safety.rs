//! Safety Lock: hard-coded protection list preventing suspension or interference
//! with critical Windows processes, security services, core drivers, anti-cheats,
//! and ZeroNoise itself.

const WINDOWS_CORE_PROTECTED: &[&str] = &[
    "system",
    "system idle process",
    "idle",
    "registry",
    "memory compression",
    "secure system",
    "vmmem",
    "vmmemwsl",
    "ntoskrnl.exe",
    "smss.exe",
    "csrss.exe",
    "wininit.exe",
    "services.exe",
    "lsass.exe",
    "lsaiso.exe",
    "winlogon.exe",
    "svchost.exe",
    "dwm.exe",
    "explorer.exe",
    "fontdrvhost.exe",
    "sihost.exe",
    "taskhostw.exe",
    "ctfmon.exe",
    "conhost.exe",
    "dllhost.exe",
    "runtimebroker.exe",
    "audiodg.exe",
    "spoolsv.exe",
    "wudfhost.exe",
    "dashost.exe",
    "wlanext.exe",
    "startmenuexperiencehost.exe",
    "shellexperiencehost.exe",
    "textinputhost.exe",
    "lockapp.exe",
    "logonui.exe",
    "winresume.exe",
    "werfault.exe",
    "wmiprvse.exe",
    "msdtc.exe",
    "lsm.exe",
    "applicationframehost.exe",
];

const SECURITY_PROTECTED: &[&str] = &[
    "msmpeng.exe",
    "mpdefendercoreservice.exe",
    "nissrv.exe",
    "securityhealthservice.exe",
    "securityhealthsystray.exe",
    "sgrmbroker.exe",
    "smartscreen.exe",
    "antimalware service executable",
];

const DRIVER_PROTECTED: &[&str] = &[
    "nvdisplay.container.exe",
    "nvoawrappercache.exe",
    "amdrsserv.exe",
    "atiesrxx.exe",
    "atieclxx.exe",
    "igfxem.exe",
    "igfxtray.exe",
    "rtkauduservice64.exe",
    "ravbg64.exe",
];

const ANTICHEAT_PROTECTED: &[&str] = &[
    // Riot Vanguard
    "vgk.exe",
    "vgc.exe",
    "vgtray.exe",
    // Easy Anti-Cheat
    "easyanticheat.exe",
    "easyanticheat_eos.exe",
    // BattlEye
    "beservice.exe",
    "bedaisy.exe",
    "beclient.exe",
    "beclient_x64.exe",
    // FACEIT / Esportal / ESEA
    "faceitservice.exe",
    "faceitclient.exe",
    "esportalclient.exe",
    "eseaclient.exe",
    // EA AntiCheat
    "eaaanticheat.gameservice.exe",
    "eaaanticheat.gameservicelauncher.exe",
    "eaanticheat.gameservice.exe",
    "eaanticheat.gameservicelauncher.exe",
    // PunkBuster / Others
    "punkbstra.exe",
    "punkbstrb.exe",
    "ricochet.exe",
    "xhunter1.exe",
    "mhyprot2.exe",
    "equ8_anticheat.exe",
    "gameguard.des",
    "ggproc.exe",
];

const SELF_PROTECTED: &[&str] = &[
    "zeronoise.exe",
    "msedgewebview2.exe",
];

/// Normalizes a process name for case-insensitive matching.
pub fn normalize_process_name(name: &str) -> String {
    name.trim().to_ascii_lowercase()
}

/// Returns `Some(reason)` if the process is protected by the Safety Lock and MUST NOT
/// be suspended under any circumstance.
pub fn protection_reason(name: &str, pid: Option<u32>) -> Option<&'static str> {
    if let Some(id) = pid {
        if id <= 4 {
            return Some("Processo do Kernel do Windows");
        }
        if id == std::process::id() {
            return Some("Processo atual do ZeroNoise");
        }
    }

    let normalized = normalize_process_name(name);

    if SELF_PROTECTED.contains(&normalized.as_str()) {
        return Some("ZeroNoise / WebView2 Runtime");
    }
    if WINDOWS_CORE_PROTECTED.contains(&normalized.as_str()) {
        return Some("Processo crítico do Windows");
    }
    if SECURITY_PROTECTED.contains(&normalized.as_str()) {
        return Some("Segurança / Windows Defender");
    }
    if DRIVER_PROTECTED.contains(&normalized.as_str()) {
        return Some("Serviço de driver de sistema");
    }
    if ANTICHEAT_PROTECTED.contains(&normalized.as_str()) {
        return Some("Sistema Anti-Cheat protegido");
    }

    // Heuristic catch-all for anti-cheat binaries not explicitly enumerated
    if normalized.contains("anticheat")
        || normalized.contains("vanguard")
        || normalized.contains("battleye")
        || normalized.contains("easyanticheat")
    {
        return Some("Sistema Anti-Cheat protegido");
    }

    None
}

/// Convenience predicate returning `true` when the process is protected.
pub fn is_protected_process(name: &str, pid: Option<u32>) -> bool {
    protection_reason(name, pid).is_some()
}
