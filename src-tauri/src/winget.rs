//! Native Windows `winget` Apps & Gaming Runtimes Updater.
//! 100% Safe & Read-Only until user explicitly triggers an individual package upgrade.

use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WingetUpgradeItem {
    pub name: String,
    pub id: String,
    pub current_version: String,
    pub available_version: String,
    pub is_gaming_relevant: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WingetScanResult {
    pub available: bool,
    pub items: Vec<WingetUpgradeItem>,
    pub message: String,
}

fn is_gaming_keyword(name: &str, id: &str) -> bool {
    let joined = format!("{} {}", name, id).to_ascii_lowercase();
    [
        "discord",
        "steam",
        "epic",
        "riot",
        "obs",
        "nvidia",
        "amd",
        "vcredist",
        "visual c++",
        "directx",
        "vulkan",
        "7zip",
        "7-zip",
        "spotify",
        "chrome",
        "firefox",
        "brave",
        "edge",
        "logitech",
        "razer",
        "steelseries",
        "corsair",
        "msi",
        "hwinfo",
        "cpu-z",
        "gpu-z",
        "vlc",
    ]
    .iter()
    .any(|kw| joined.contains(kw))
}

#[cfg(windows)]
pub fn check_winget_upgrades() -> WingetScanResult {
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let out = Command::new("winget")
        .args([
            "upgrade",
            "--accept-source-agreements",
            "--disable-interactivity",
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output();

    let Ok(out) = out else {
        return WingetScanResult {
            available: false,
            items: Vec::new(),
            message: "Windows Package Manager (winget) is not installed on this PC.".into(),
        };
    };

    let raw = String::from_utf8_lossy(&out.stdout).replace('\r', "\n");
    let lines: Vec<&str> = raw.lines().collect();

    // Locate dashed separator line (`----...`) right beneath column headers
    let sep_idx = lines
        .iter()
        .position(|l| l.trim().len() >= 20 && l.trim().chars().all(|c| c == '-' || c == ' '));

    let Some(sep_pos) = sep_idx else {
        return WingetScanResult {
            available: true,
            items: Vec::new(),
            message: "All detected winget apps & runtimes are up to date!".into(),
        };
    };

    // Determine column start offsets from the header line right above separator
    let header = if sep_pos > 0 { lines[sep_pos - 1] } else { "" };
    let id_col = header.find("Id").or_else(|| header.find("ID"));
    let ver_col = header
        .find("Version")
        .or_else(|| header.find("Vers"));
    let avail_col = header
        .find("Available")
        .or_else(|| header.find("Dispon"));
    let src_col = header
        .find("Source")
        .or_else(|| header.find("Origem"));

    let mut items = Vec::new();
    for line in &lines[(sep_pos + 1)..] {
        let trimmed = line.trim();
        if trimmed.is_empty()
            || trimmed.contains("upgrades available")
            || trimmed.contains("atualiza")
            || trimmed.starts_with("The following")
        {
            continue;
        }

        let parsed = if let (Some(i_c), Some(v_c), Some(a_c)) = (id_col, ver_col, avail_col) {
            let chars: Vec<char> = line.chars().collect();
            if chars.len() > a_c + 1 {
                let slice = |start: usize, end: usize| -> String {
                    let s = start.min(chars.len());
                    let e = end.min(chars.len());
                    if s >= e {
                        String::new()
                    } else {
                        chars[s..e].iter().collect::<String>().trim().to_string()
                    }
                };
                let name = slice(0, i_c);
                let id = slice(i_c, v_c);
                let cur = slice(v_c, a_c);
                let avail_end = src_col.unwrap_or(chars.len());
                let avail = slice(a_c, avail_end);
                Some((name, id, cur, avail))
            } else {
                None
            }
        } else {
            // Fallback whitespace split (last columns: id, current, available, source)
            let parts: Vec<&str> = trimmed.split_whitespace().collect();
            if parts.len() >= 4 {
                let n = parts.len();
                let has_source = parts[n - 1].eq_ignore_ascii_case("winget")
                    || parts[n - 1].eq_ignore_ascii_case("msstore");
                let offset = if has_source { 1 } else { 0 };
                if n >= 4 + offset {
                    let avail = parts[n - 1 - offset].to_string();
                    let cur = parts[n - 2 - offset].to_string();
                    let id = parts[n - 3 - offset].to_string();
                    let name = parts[..(n - 3 - offset)].join(" ");
                    Some((name, id, cur, avail))
                } else {
                    None
                }
            } else {
                None
            }
        };

        if let Some((name, id, current_version, available_version)) = parsed {
            if !id.is_empty()
                && id.contains('.')
                && !available_version.is_empty()
                && !name.is_empty()
            {
                let is_gaming_relevant = is_gaming_keyword(&name, &id);
                items.push(WingetUpgradeItem {
                    name,
                    id,
                    current_version: if current_version.is_empty() {
                        "Installed".into()
                    } else {
                        current_version
                    },
                    available_version,
                    is_gaming_relevant,
                });
            }
        }
    }

    // Put gaming-relevant runtimes & apps first
    items.sort_by(|a, b| {
        b.is_gaming_relevant
            .cmp(&a.is_gaming_relevant)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });

    let msg = if items.is_empty() {
        "All detected apps & gaming runtimes are up to date!".into()
    } else {
        format!("Found {} package update(s) available via winget.", items.len())
    };

    WingetScanResult {
        available: true,
        items,
        message: msg,
    }
}

#[cfg(windows)]
pub fn upgrade_winget_package(package_id: &str) -> Result<String, String> {
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let clean_id = package_id.trim();
    if clean_id.is_empty()
        || !clean_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_' | '+'))
    {
        return Err("Invalid package identifier.".into());
    }

    let out = Command::new("winget")
        .args([
            "upgrade",
            "--id",
            clean_id,
            "--exact",
            "--silent",
            "--accept-package-agreements",
            "--accept-source-agreements",
            "--disable-interactivity",
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("Failed to launch winget: {e}"))?;

    if out.status.success() {
        Ok(format!("Successfully updated {clean_id}."))
    } else {
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
        let detail = if !stderr.is_empty() { stderr } else { stdout };
        Err(format!(
            "winget update for {clean_id} did not complete cleanly: {}",
            detail.lines().last().unwrap_or("unknown error")
        ))
    }
}

#[cfg(not(windows))]
pub fn check_winget_upgrades() -> WingetScanResult {
    WingetScanResult {
        available: false,
        items: Vec::new(),
        message: "winget is Windows-only.".into(),
    }
}

#[cfg(not(windows))]
pub fn upgrade_winget_package(_package_id: &str) -> Result<String, String> {
    Err("Windows only.".into())
}
