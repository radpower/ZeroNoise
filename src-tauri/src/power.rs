//! Native Windows Power Plan & CPU Processor State Manager (`powercfg`).
//! 100% Anti-Cheat Safe & Reversible — uses built-in Windows powercfg CLI only.

use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PowerPlanInfo {
    pub guid: String,
    pub name: String,
    pub active: bool,
    pub kind: String, // "balanced" | "high" | "ultimate" | "saver" | "custom"
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PowerManagerState {
    pub plans: Vec<PowerPlanInfo>,
    pub active_guid: String,
    pub has_ultimate_plan: bool,
    pub cpu_min_ac_percent: u32,
    pub cpu_max_ac_percent: u32,
    pub cpu_profile: String, // "silent" | "balanced" | "max_performance"
}

#[cfg(windows)]
fn run_powercfg(args: &[&str]) -> Result<String, String> {
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let out = Command::new("powercfg")
        .args(args)
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("Failed to execute powercfg: {e}"))?;

    let stdout = String::from_utf8_lossy(&out.stdout).to_string();
    if out.status.success() {
        Ok(stdout)
    } else {
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        Err(if stderr.is_empty() {
            format!("powercfg exited with code {:?}", out.status.code())
        } else {
            stderr
        })
    }
}

#[cfg(windows)]
fn classify_plan(guid: &str, name: &str) -> String {
    let lower_guid = guid.to_ascii_lowercase();
    let lower_name = name.to_ascii_lowercase();
    if lower_name.contains("ultimate")
        || lower_name.contains("desempenho máximo")
        || lower_guid == "e9a42b02-d5df-448d-aa00-03f14749eb61"
    {
        "ultimate".into()
    } else if lower_guid == "8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c"
        || lower_name.contains("high performance")
        || lower_name.contains("elevado desempenho")
    {
        "high".into()
    } else if lower_guid == "a1841308-3541-4fab-bc81-f71556f20b4a"
        || lower_name.contains("power saver")
        || lower_name.contains("poupança")
    {
        "saver".into()
    } else if lower_guid == "381b4222-f694-41f0-9685-ff5bb260df2e"
        || lower_name.contains("balanced")
        || lower_name.contains("equilibrado")
    {
        "balanced".into()
    } else {
        "custom".into()
    }
}

#[cfg(windows)]
fn parse_ac_setting_percent(output: &str) -> Option<u32> {
    // Handles both English ("Current AC Power Setting Index: 0x00000064") and localized Windows
    for line in output.lines() {
        let trimmed = line.trim();
        let lower = trimmed.to_ascii_lowercase();
        if (lower.contains("ac ") || lower.contains("ca "))
            && trimmed.contains("0x")
        {
            if let Some(hex_part) = trimmed.split("0x").nth(1) {
                let digits: String = hex_part
                    .chars()
                    .take_while(|c| c.is_ascii_hexdigit())
                    .collect();
                if let Ok(val) = u32::from_str_radix(&digits, 16) {
                    return Some(val.min(100));
                }
            }
        }
    }
    None
}

#[cfg(windows)]
pub fn get_power_manager_state() -> PowerManagerState {
    let raw_list = run_powercfg(&["/list"]).unwrap_or_default();
    let mut plans = Vec::new();
    let mut active_guid = String::new();

    for line in raw_list.lines() {
        // Line pattern: Power Scheme GUID: <guid>  (<Name>) *
        if let Some(after_colon) = line.split(':').nth(1) {
            let trimmed = after_colon.trim();
            let mut parts = trimmed.splitn(2, ' ');
            let guid = parts.next().unwrap_or("").trim().to_string();
            if guid.len() != 36 || !guid.contains('-') {
                continue;
            }
            let rest = parts.next().unwrap_or("").trim();
            let active = rest.ends_with('*');
            let name = rest
                .trim_end_matches('*')
                .trim()
                .trim_start_matches('(')
                .trim_end_matches(')')
                .trim()
                .to_string();

            if active {
                active_guid = guid.clone();
            }
            let kind = classify_plan(&guid, &name);
            plans.push(PowerPlanInfo {
                guid,
                name: if name.is_empty() {
                    "Windows Power Plan".into()
                } else {
                    name
                },
                active,
                kind,
            });
        }
    }

    let has_ultimate_plan = plans.iter().any(|p| p.kind == "ultimate");

    let min_out = run_powercfg(&["/query", "SCHEME_CURRENT", "SUB_PROCESSOR", "PROCTHROTTLEMIN"])
        .unwrap_or_default();
    let max_out = run_powercfg(&["/query", "SCHEME_CURRENT", "SUB_PROCESSOR", "PROCTHROTTLEMAX"])
        .unwrap_or_default();

    let cpu_min_ac_percent = parse_ac_setting_percent(&min_out).unwrap_or(5);
    let cpu_max_ac_percent = parse_ac_setting_percent(&max_out).unwrap_or(100);

    let cpu_profile = if cpu_max_ac_percent <= 85 {
        "silent"
    } else if cpu_min_ac_percent >= 90 && cpu_max_ac_percent == 100 {
        "max_performance"
    } else {
        "balanced"
    }
    .to_string();

    PowerManagerState {
        plans,
        active_guid,
        has_ultimate_plan,
        cpu_min_ac_percent,
        cpu_max_ac_percent,
        cpu_profile,
    }
}

#[cfg(windows)]
pub fn set_active_power_plan(guid: &str) -> Result<PowerManagerState, String> {
    let clean = guid.trim();
    if clean.len() != 36 || !clean.chars().all(|c| c.is_ascii_hexdigit() || c == '-') {
        return Err("Invalid power plan GUID.".to_string());
    }
    run_powercfg(&["/setactive", clean])?;
    Ok(get_power_manager_state())
}

#[cfg(windows)]
pub fn unlock_ultimate_performance() -> Result<PowerManagerState, String> {
    let state = get_power_manager_state();
    if let Some(existing) = state.plans.iter().find(|p| p.kind == "ultimate") {
        run_powercfg(&["/setactive", &existing.guid])?;
        return Ok(get_power_manager_state());
    }
    let out = run_powercfg(&[
        "-duplicatescheme",
        "e9a42b02-d5df-448d-aa00-03f14749eb61",
    ])?;
    // Activate newly duplicated scheme if GUID is returned
    if let Some(after_colon) = out.split(':').nth(1) {
        let new_guid = after_colon
            .trim()
            .split_whitespace()
            .next()
            .unwrap_or("");
        if new_guid.len() == 36 {
            let _ = run_powercfg(&["/setactive", new_guid]);
        }
    }
    Ok(get_power_manager_state())
}

#[cfg(windows)]
pub fn set_cpu_power_profile(mode: &str) -> Result<PowerManagerState, String> {
    let (min_val, max_val) = match mode {
        "silent" => ("5", "80"),
        "balanced" => ("5", "100"),
        "max_performance" => ("100", "100"),
        _ => return Err(format!("Unknown CPU power profile '{mode}'.")),
    };

    run_powercfg(&[
        "/setacvalueindex",
        "SCHEME_CURRENT",
        "SUB_PROCESSOR",
        "PROCTHROTTLEMIN",
        min_val,
    ])?;
    run_powercfg(&[
        "/setacvalueindex",
        "SCHEME_CURRENT",
        "SUB_PROCESSOR",
        "PROCTHROTTLEMAX",
        max_val,
    ])?;
    run_powercfg(&["/setactive", "SCHEME_CURRENT"])?;

    Ok(get_power_manager_state())
}

#[cfg(not(windows))]
pub fn get_power_manager_state() -> PowerManagerState {
    PowerManagerState {
        plans: Vec::new(),
        active_guid: String::new(),
        has_ultimate_plan: false,
        cpu_min_ac_percent: 5,
        cpu_max_ac_percent: 100,
        cpu_profile: "balanced".into(),
    }
}

#[cfg(not(windows))]
pub fn set_active_power_plan(_guid: &str) -> Result<PowerManagerState, String> {
    Err("Windows only.".into())
}

#[cfg(not(windows))]
pub fn unlock_ultimate_performance() -> Result<PowerManagerState, String> {
    Err("Windows only.".into())
}

#[cfg(not(windows))]
pub fn set_cpu_power_profile(_mode: &str) -> Result<PowerManagerState, String> {
    Err("Windows only.".into())
}
