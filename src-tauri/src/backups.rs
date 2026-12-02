//! Local Game Config & Save Snapshot Backup Tool (100% Local ZIP Archives).
//! Auto-discovers CS2, VALORANT, Apex Legends, Rainbow Six Siege, and Fortnite configs,
//! plus supports adding any custom folder.

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfigBackupTarget {
    pub id: String,
    pub name: String,
    pub path: String,
    pub exists: bool,
    pub custom: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedBackupArchive {
    pub file_name: String,
    pub full_path: String,
    pub size_kb: f64,
    pub created_epoch: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfigBackupsOverview {
    pub backups_dir: String,
    pub targets: Vec<ConfigBackupTarget>,
    pub archives: Vec<SavedBackupArchive>,
}

fn backups_root_dir() -> PathBuf {
    let base = std::env::var("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|_| std::env::temp_dir());
    base.join("ZeroNoise").join("Backups")
}

fn custom_targets_file() -> PathBuf {
    backups_root_dir().join("custom_targets.json")
}

fn load_custom_targets() -> Vec<ConfigBackupTarget> {
    fs::read_to_string(custom_targets_file())
        .ok()
        .and_then(|raw| serde_json::from_str::<Vec<ConfigBackupTarget>>(&raw).ok())
        .unwrap_or_default()
}

fn save_custom_targets(targets: &[ConfigBackupTarget]) {
    let dir = backups_root_dir();
    let _ = fs::create_dir_all(&dir);
    if let Ok(json) = serde_json::to_string_pretty(targets) {
        let _ = fs::write(custom_targets_file(), json);
    }
}

fn discover_builtin_targets() -> Vec<ConfigBackupTarget> {
    let user_profile = std::env::var("USERPROFILE").map(PathBuf::from).unwrap_or_default();
    let local_app = std::env::var("LOCALAPPDATA").map(PathBuf::from).unwrap_or_default();
    let docs = user_profile.join("Documents");

    let mut candidates: Vec<(&str, &str, PathBuf)> = vec![
        (
            "cs2-cfg",
            "Counter-Strike 2 (cfg)",
            PathBuf::from(r"C:\Program Files (x86)\Steam\steamapps\common\Counter-Strike Global Offensive\game\csgo\cfg"),
        ),
        (
            "valorant-cfg",
            "VALORANT (Config)",
            local_app.join("VALORANT").join("Saved").join("Config"),
        ),
        (
            "apex-cfg",
            "Apex Legends (Local Config)",
            user_profile.join("Saved Games").join("Respawn").join("Apex").join("local"),
        ),
        (
            "fortnite-cfg",
            "Fortnite (Config)",
            local_app.join("FortniteGame").join("Saved").join("Config").join("WindowsClient"),
        ),
        (
            "r6-cfg",
            "Rainbow Six Siege (Config)",
            docs.join("My Games").join("Rainbow Six - Siege"),
        ),
    ];

    // Also include Steam userdata folder if present
    let steam_userdata = PathBuf::from(r"C:\Program Files (x86)\Steam\userdata");
    if steam_userdata.exists() {
        if let Ok(entries) = fs::read_dir(&steam_userdata) {
            if let Some(first_user) = entries.flatten().find(|e| e.path().is_dir()) {
                let cs2_user_cfg = first_user.path().join("730").join("local").join("cfg");
                if cs2_user_cfg.exists() {
                    candidates.push(("cs2-userdata", "CS2 Userdata (Binds & Video)", cs2_user_cfg));
                }
            }
        }
    }

    candidates
        .into_iter()
        .map(|(id, name, path)| ConfigBackupTarget {
            id: id.to_string(),
            name: name.to_string(),
            exists: path.exists(),
            path: path.to_string_lossy().to_string(),
            custom: false,
        })
        .collect()
}

pub fn list_config_backups() -> ConfigBackupsOverview {
    let dir = backups_root_dir();
    let _ = fs::create_dir_all(&dir);

    let mut targets = discover_builtin_targets();
    for mut custom in load_custom_targets() {
        custom.exists = Path::new(&custom.path).exists();
        custom.custom = true;
        targets.push(custom);
    }

    let mut archives = Vec::new();
    if let Ok(entries) = fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.extension().and_then(|e| e.to_str()) != Some("zip") {
                continue;
            }
            let Ok(meta) = entry.metadata() else { continue };
            let size_kb = (meta.len() as f64 / 1024.0 * 10.0).round() / 10.0;
            let created_epoch = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_secs())
                .unwrap_or(0);
            let file_name = path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("backup.zip")
                .to_string();

            archives.push(SavedBackupArchive {
                file_name,
                full_path: path.to_string_lossy().to_string(),
                size_kb,
                created_epoch,
            });
        }
    }

    archives.sort_by(|a, b| b.created_epoch.cmp(&a.created_epoch));

    ConfigBackupsOverview {
        backups_dir: dir.to_string_lossy().to_string(),
        targets,
        archives,
    }
}

#[cfg(windows)]
pub fn create_config_backup(target_id: &str) -> Result<ConfigBackupsOverview, String> {
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let overview = list_config_backups();
    let target = overview
        .targets
        .into_iter()
        .find(|t| t.id == target_id)
        .ok_or_else(|| "Selected backup target not found.".to_string())?;

    if !Path::new(&target.path).exists() {
        return Err(format!("Config folder '{}' does not exist on this PC.", target.path));
    }

    let dir = backups_root_dir();
    let _ = fs::create_dir_all(&dir);

    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let safe_slug: String = target
        .id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-')
        .collect();
    let zip_path = dir.join(format!("{safe_slug}-{stamp}.zip"));

    let src_escaped = target.path.replace('\'', "''");
    let dst_escaped = zip_path.to_string_lossy().replace('\'', "''");
    let script = format!(
        "Compress-Archive -Path '{src_escaped}\\*' -DestinationPath '{dst_escaped}' -Force -ErrorAction Stop"
    );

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
        .map_err(|e| format!("Failed to compress backup archive: {e}"))?;

    if !out.status.success() {
        return Err(format!(
            "Backup failed: {}",
            String::from_utf8_lossy(&out.stderr).trim()
        ));
    }

    Ok(list_config_backups())
}

#[cfg(windows)]
pub fn add_custom_backup_folder() -> Result<Option<ConfigBackupsOverview>, String> {
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let script = r#"
Add-Type -AssemblyName System.Windows.Forms
$dlg = New-Object System.Windows.Forms.FolderBrowserDialog
$dlg.Description = 'ZeroNoise — Select Game Config or Save Folder to Backup'
if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
    Write-Output $dlg.SelectedPath
}
"#;

    let out = Command::new("powershell.exe")
        .args(["-NoProfile", "-STA", "-ExecutionPolicy", "Bypass", "-Command", script])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("Could not open folder picker: {e}"))?;

    let chosen = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if chosen.is_empty() {
        return Ok(None);
    }

    let folder_name = Path::new(&chosen)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("Custom Config")
        .to_string();

    let mut customs = load_custom_targets();
    let slug: String = folder_name
        .to_ascii_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect();
    let id = format!("custom-{slug}-{}", customs.len() + 1);
    customs.push(ConfigBackupTarget {
        id,
        name: folder_name,
        path: chosen,
        exists: true,
        custom: true,
    });
    save_custom_targets(&customs);

    Ok(Some(list_config_backups()))
}

pub fn delete_backup_archive(file_name: &str) -> Result<ConfigBackupsOverview, String> {
    if file_name.contains('/') || file_name.contains('\\') || file_name.contains("..") {
        return Err("Invalid backup filename.".to_string());
    }
    let path = backups_root_dir().join(file_name);
    if path.exists() {
        fs::remove_file(&path).map_err(|e| format!("Failed to delete backup: {e}"))?;
    }
    Ok(list_config_backups())
}

#[cfg(windows)]
pub fn open_backups_folder() -> Result<(), String> {
    let dir = backups_root_dir();
    let _ = fs::create_dir_all(&dir);
    std::process::Command::new("explorer.exe")
        .arg(dir)
        .spawn()
        .map_err(|e| format!("Failed to open backups folder: {e}"))?;
    Ok(())
}

#[cfg(not(windows))]
pub fn create_config_backup(_target_id: &str) -> Result<ConfigBackupsOverview, String> {
    Err("Windows only.".to_string())
}

#[cfg(not(windows))]
pub fn add_custom_backup_folder() -> Result<Option<ConfigBackupsOverview>, String> {
    Err("Windows only.".to_string())
}

#[cfg(not(windows))]
pub fn open_backups_folder() -> Result<(), String> {
    Err("Windows only.".to_string())
}
