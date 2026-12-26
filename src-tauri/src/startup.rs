//! Windows Startup Apps Manager using official `StartupApproved\Run` flags
//! (non-destructive & 100% reversible, identical to Windows Task Manager).

use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StartupAppEntry {
    pub id: String,
    pub name: String,
    pub command: String,
    pub scope: String, // "user" | "machine"
    pub enabled: bool,
    pub is_protected: bool,
}

#[cfg(windows)]
mod win_startup {
    use super::StartupAppEntry;
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, REG_BINARY};
    use winreg::{RegKey, RegValue, HKEY};

    const RUN_SUBKEY: &str = r"SOFTWARE\Microsoft\Windows\CurrentVersion\Run";
    const APPROVED_SUBKEY: &str =
        r"SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run";

    fn is_protected_startup(name: &str, command: &str) -> bool {
        let lower_n = name.to_ascii_lowercase();
        let lower_c = command.to_ascii_lowercase();
        lower_n.contains("zeronoise")
            || lower_n.contains("securityhealth")
            || lower_n.contains("defender")
            || lower_n.contains("vanguard")
            || lower_c.contains("vgtray.exe")
            || lower_c.contains("securityhealthsystray.exe")
    }

    fn read_approved_enabled(root: HKEY, name: &str) -> bool {
        let hive = RegKey::predef(root);
        let Ok(approved) = hive.open_subkey(APPROVED_SUBKEY) else {
            return true;
        };
        let Ok(raw) = approved.get_raw_value(name) else {
            return true;
        };
        // First byte 0x02 or 0x06 = enabled; 0x03 or 0x01 or odd = disabled
        match raw.bytes.first() {
            Some(&b) => b % 2 == 0,
            None => true,
        }
    }

    fn collect_scope(root: HKEY, scope: &str, out: &mut Vec<StartupAppEntry>) {
        let hive = RegKey::predef(root);
        let Ok(run_key) = hive.open_subkey(RUN_SUBKEY) else {
            return;
        };

        for value_res in run_key.enum_values() {
            let Ok((name, val)) = value_res else {
                continue;
            };
            let command = String::from_utf8_lossy(&val.bytes)
                .trim_matches(char::from(0))
                .to_string();
            // Fallback to proper string read when UTF-16
            let cmd_str = run_key
                .get_value::<String, _>(&name)
                .unwrap_or(command);

            let is_protected = is_protected_startup(&name, &cmd_str);
            let enabled = read_approved_enabled(root, &name);

            out.push(StartupAppEntry {
                id: format!("{scope}:{name}"),
                name,
                command: cmd_str,
                scope: scope.to_string(),
                enabled,
                is_protected,
            });
        }
    }

    pub fn list_startup_apps() -> Vec<StartupAppEntry> {
        let mut items = Vec::new();
        collect_scope(HKEY_CURRENT_USER, "user", &mut items);
        collect_scope(HKEY_LOCAL_MACHINE, "machine", &mut items);
        items.sort_by(|a, b| a.name.to_ascii_lowercase().cmp(&b.name.to_ascii_lowercase()));
        items
    }

    pub fn set_startup_app_enabled(
        scope: &str,
        name: &str,
        enable: bool,
    ) -> Result<Vec<StartupAppEntry>, String> {
        let root = match scope {
            "user" => HKEY_CURRENT_USER,
            "machine" => HKEY_LOCAL_MACHINE,
            _ => return Err("Invalid startup scope.".to_string()),
        };

        let hive = RegKey::predef(root);
        let command_str = hive
            .open_subkey(RUN_SUBKEY)
            .ok()
            .and_then(|run_key| run_key.get_value::<String, _>(name).ok())
            .unwrap_or_default();

        if is_protected_startup(name, &command_str) {
            return Err(format!(
                "'{name}' is protected by Safety Lock and cannot be modified."
            ));
        }

        let (approved, _) = hive
            .create_subkey(APPROVED_SUBKEY)
            .map_err(|e| format!("Failed to open StartupApproved Registry key: {e}"))?;

        let mut bytes = [0u8; 12];
        bytes[0] = if enable { 0x02 } else { 0x03 };

        let reg_val = RegValue {
            bytes: bytes.to_vec(),
            vtype: REG_BINARY,
        };

        approved
            .set_raw_value(name, &reg_val)
            .map_err(|e| format!("Failed to update startup state for '{name}': {e}"))?;

        Ok(list_startup_apps())
    }
}

#[cfg(not(windows))]
mod win_startup {
    use super::StartupAppEntry;
    pub fn list_startup_apps() -> Vec<StartupAppEntry> {
        Vec::new()
    }
    pub fn set_startup_app_enabled(
        _scope: &str,
        _name: &str,
        _enable: bool,
    ) -> Result<Vec<StartupAppEntry>, String> {
        Err("Startup manager is only available on Windows.".to_string())
    }
}

pub use win_startup::{list_startup_apps, set_startup_app_enabled};
