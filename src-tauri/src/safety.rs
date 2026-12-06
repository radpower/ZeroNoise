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
            return Some("Windows Kernel Process");
        }
        if id == std::process::id() {
            return Some("ZeroNoise Process");
        }
    }

    let normalized = normalize_process_name(name);

    if SELF_PROTECTED.contains(&normalized.as_str()) {
        return Some("ZeroNoise / WebView2 Runtime");
    }
    if WINDOWS_CORE_PROTECTED.contains(&normalized.as_str()) {
        return Some("Critical Windows Process");
    }
    if SECURITY_PROTECTED.contains(&normalized.as_str()) {
        return Some("Security / Windows Defender");
    }
    if DRIVER_PROTECTED.contains(&normalized.as_str()) {
        return Some("System Driver Service");
    }
    if ANTICHEAT_PROTECTED.contains(&normalized.as_str()) {
        return Some("Protected Anti-Cheat Engine");
    }

    if normalized.contains("anticheat")
        || normalized.contains("vanguard")
        || normalized.contains("battleye")
        || normalized.contains("easyanticheat")
    {
        return Some("Protected Anti-Cheat Engine");
    }

    None
}

/// Convenience predicate returning `true` when the process is protected.
pub fn is_protected_process(name: &str, pid: Option<u32>) -> bool {
    protection_reason(name, pid).is_some()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn protects_windows_core_and_anticheats() {
        assert!(is_protected_process("csrss.exe", None));
        assert!(is_protected_process("LSASS.EXE", None));
        assert!(is_protected_process("vgc.exe", None));
        assert!(is_protected_process("EasyAntiCheat_EOS.exe", None));
        assert!(is_protected_process("BEService.exe", None));
        assert!(is_protected_process("ZeroNoise.exe", None));
        assert!(is_protected_process("msedgewebview2.exe", None));
        assert!(is_protected_process("custom_anticheat_svc.exe", None));
        assert!(is_protected_process("anything.exe", Some(4)));
        assert!(is_protected_process("anything.exe", Some(std::process::id())));
    }

    #[test]
    fn allows_regular_background_apps() {
        assert!(!is_protected_process("chrome.exe", Some(12345)));
        assert!(!is_protected_process("discord.exe", Some(12346)));
        assert!(!is_protected_process("spotify.exe", Some(12347)));
    }
}
