//! Local Game Config & Save Snapshot Backup & 1-Click Restore Tool (100% Local ZIP Archives).
//! Auto-discovers CS2, VALORANT, Apex Legends, Rainbow Six Siege, and Fortnite configs,
//! supports adding any custom folder, and creates an automatic pre-restore safety snapshot
//! before restoring any archive.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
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
    pub target_id: Option<String>,
    pub target_name: Option<String>,
    pub can_restore: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfigBackupsOverview {
    pub backups_dir: String,
    pub targets: Vec<ConfigBackupTarget>,
    pub archives: Vec<SavedBackupArchive>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreBackupResult {
    pub restored_to: String,
    pub safety_backup_file: Option<String>,
    pub overview: ConfigBackupsOverview,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackupManifestEntry {
    target_id: String,
    target_name: String,
    target_path: String,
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

fn manifest_file() -> PathBuf {
    backups_root_dir().join("backups_manifest.json")
}

fn load_manifest() -> HashMap<String, BackupManifestEntry> {
    fs::read_to_string(manifest_file())
        .ok()
        .and_then(|raw| serde_json::from_str::<HashMap<String, BackupManifestEntry>>(&raw).ok())
        .unwrap_or_default()
}

fn save_manifest(map: &HashMap<String, BackupManifestEntry>) {
    let dir = backups_root_dir();
    let _ = fs::create_dir_all(&dir);
    if let Ok(json) = serde_json::to_string_pretty(map) {
        let _ = fs::write(manifest_file(), json);
    }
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

pub(crate) fn is_safe_archive_filename(file_name: &str) -> bool {
    !file_name.is_empty()
        && !file_name.starts_with('.')
        && !file_name.contains('/')
        && !file_name.contains('\\')
        && !file_name.contains(':')
        && !file_name.contains("..")
        && !file_name.contains('\0')
        && file_name.ends_with(".zip")
}

fn is_safe_restore_destination(dest: &Path) -> Result<(), String> {
    let raw = dest.to_string_lossy().replace('/', "\\");
    let trimmed = raw.trim().trim_end_matches('\\');
    if trimmed.len() < 4 || !trimmed.contains(':') || trimmed.starts_with(r"\\") || trimmed.contains("..") {
        return Err("Refusing to restore into an invalid or root path.".to_string());
    }
    let normalized = fs::canonicalize(dest)
        .map(|p| {
            p.to_string_lossy()
                .trim_start_matches(r"\\?\")
                .trim_end_matches('\\')
                .to_ascii_lowercase()
        })
        .unwrap_or_else(|_| trimmed.to_ascii_lowercase());

    let forbidden_prefixes = [
        r"c:\windows",
        r"c:\program files\windowsapps",
        r"c:\programdata\microsoft\windows",
        r"c:\system volume information",
    ];
    if forbidden_prefixes
        .iter()
        .any(|p| normalized == *p || normalized.starts_with(&format!(r"{p}\")))
    {
        return Err("Refusing to restore backup into a protected Windows system folder.".to_string());
    }
    let forbidden_exact = [
        r"c:\program files",
        r"c:\program files (x86)",
        r"c:\programdata",
        r"c:\users",
    ];
    if forbidden_exact.iter().any(|p| normalized == *p) {
        return Err("Refusing to restore backup into a top-level system folder.".to_string());
    }
    Ok(())
}

fn sanitize_slug(id: &str) -> String {
    id.chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-')
        .collect()
}

fn infer_target_from_filename<'a>(
    file_name: &str,
    targets: &'a [ConfigBackupTarget],
) -> Option<&'a ConfigBackupTarget> {
    let lower = file_name.to_ascii_lowercase();
    let trimmed = lower.strip_prefix("pre-restore-").unwrap_or(&lower);
    targets.iter().find(|t| {
        let slug = sanitize_slug(&t.id).to_ascii_lowercase();
        !slug.is_empty() && trimmed.starts_with(&format!("{slug}-"))
    })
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

    let manifest = load_manifest();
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

            let (target_id, target_name, can_restore) = if let Some(entry) = manifest.get(&file_name)
            {
                (
                    Some(entry.target_id.clone()),
                    Some(entry.target_name.clone()),
                    !entry.target_path.trim().is_empty(),
                )
            } else if let Some(inferred) = infer_target_from_filename(&file_name, &targets) {
                (
                    Some(inferred.id.clone()),
                    Some(inferred.name.clone()),
                    true,
                )
            } else {
                (None, None, false)
            };

            archives.push(SavedBackupArchive {
                file_name,
                full_path: path.to_string_lossy().to_string(),
                size_kb,
                created_epoch,
                target_id,
                target_name,
                can_restore,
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
fn compress_folder_to_zip(source_dir: &str, zip_path: &Path) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let src_escaped = source_dir.replace('\'', "''");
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
    Ok(())
}

#[cfg(windows)]
pub fn create_config_backup(target_id: &str) -> Result<ConfigBackupsOverview, String> {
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
    let safe_slug = sanitize_slug(&target.id);
    let file_name = format!("{safe_slug}-{stamp}.zip");
    let zip_path = dir.join(&file_name);

    compress_folder_to_zip(&target.path, &zip_path)?;

    let mut manifest = load_manifest();
    manifest.insert(
        file_name,
        BackupManifestEntry {
            target_id: target.id,
            target_name: target.name,
            target_path: target.path,
        },
    );
    save_manifest(&manifest);

    Ok(list_config_backups())
}

#[cfg(windows)]
pub fn restore_config_backup(file_name: &str) -> Result<RestoreBackupResult, String> {
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    if !is_safe_archive_filename(file_name) {
        return Err("Invalid backup archive filename.".to_string());
    }

    let dir = backups_root_dir();
    let zip_path = dir.join(file_name);
    if !zip_path.exists() {
        return Err(format!("Backup archive '{file_name}' not found."));
    }

    let overview = list_config_backups();
    let manifest = load_manifest();
    let (target_id, target_name, dest_path) = if let Some(entry) = manifest.get(file_name) {
        (
            entry.target_id.clone(),
            entry.target_name.clone(),
            entry.target_path.clone(),
        )
    } else if let Some(inferred) = infer_target_from_filename(file_name, &overview.targets) {
        (
            inferred.id.clone(),
            inferred.name.clone(),
            inferred.path.clone(),
        )
    } else {
        return Err(
            "Could not determine original config folder for this archive. Open the folder to extract manually."
                .to_string(),
        );
    };

    // Validate restore destination before touching the filesystem
    let dest = Path::new(&dest_path);
    is_safe_restore_destination(dest)?;

    // Create an automatic pre-restore safety snapshot if the destination currently has files
    let mut safety_backup_file: Option<String> = None;
    if dest.exists() {
        let has_files = fs::read_dir(dest)
            .ok()
            .and_then(|mut it| it.next())
            .is_some();
        if has_files {
            let stamp = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_secs())
                .unwrap_or(0);
            let safe_slug = sanitize_slug(&target_id);
            let safety_name = format!("pre-restore-{safe_slug}-{stamp}.zip");
            let safety_zip = dir.join(&safety_name);
            if compress_folder_to_zip(&dest_path, &safety_zip).is_ok() {
                let mut m = load_manifest();
                m.insert(
                    safety_name.clone(),
                    BackupManifestEntry {
                        target_id: target_id.clone(),
                        target_name: format!("{target_name} (Pre-Restore)"),
                        target_path: dest_path.clone(),
                    },
                );
                save_manifest(&m);
                safety_backup_file = Some(safety_name);
            }
        }
    } else {
        fs::create_dir_all(dest)
            .map_err(|e| format!("Could not create destination folder '{dest_path}': {e}"))?;
    }

    let zip_escaped = zip_path.to_string_lossy().replace('\'', "''");
    let dst_escaped = dest_path.replace('\'', "''");
    // Extract safely with Zip-Slip protection: verify every entry resolves inside DestinationPath
    let script = format!(
        r#"
Add-Type -AssemblyName System.IO.Compression.FileSystem
$destRoot = [System.IO.Path]::GetFullPath('{dst_escaped}')
if (-not $destRoot.EndsWith([System.IO.Path]::DirectorySeparatorChar)) {{
    $destRoot = $destRoot + [System.IO.Path]::DirectorySeparatorChar
}}
$archive = [System.IO.Compression.ZipFile]::OpenRead('{zip_escaped}')
try {{
    foreach ($entry in $archive.Entries) {{
        $targetPath = [System.IO.Path]::GetFullPath((Join-Path $destRoot $entry.FullName))
        if (-not $targetPath.StartsWith($destRoot, [System.StringComparison]::OrdinalIgnoreCase)) {{
            throw "Blocked unsafe archive entry (path traversal): $($entry.FullName)"
        }}
        if ([string]::IsNullOrEmpty($entry.Name)) {{
            [System.IO.Directory]::CreateDirectory($targetPath) | Out-Null
        }} else {{
            $parentDir = [System.IO.Path]::GetDirectoryName($targetPath)
            if ($parentDir) {{ [System.IO.Directory]::CreateDirectory($parentDir) | Out-Null }}
            [System.IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $targetPath, $true)
        }}
    }}
}} finally {{
    $archive.Dispose()
}}
"#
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
        .map_err(|e| format!("Failed to restore backup archive: {e}"))?;

    if !out.status.success() {
        return Err(format!(
            "Restore failed: {}",
            String::from_utf8_lossy(&out.stderr).trim()
        ));
    }

    Ok(RestoreBackupResult {
        restored_to: dest_path,
        safety_backup_file,
        overview: list_config_backups(),
    })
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
    if !is_safe_archive_filename(file_name) {
        return Err("Invalid backup filename.".to_string());
    }
    let path = backups_root_dir().join(file_name);
    if path.exists() {
        fs::remove_file(&path).map_err(|e| format!("Failed to delete backup: {e}"))?;
    }
    let mut manifest = load_manifest();
    if manifest.remove(file_name).is_some() {
        save_manifest(&manifest);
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
pub fn restore_config_backup(_file_name: &str) -> Result<RestoreBackupResult, String> {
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_archive_filenames_against_traversal() {
        assert!(is_safe_archive_filename("cs2-cfg-1700000000.zip"));
        assert!(!is_safe_archive_filename("../evil.zip"));
        assert!(!is_safe_archive_filename("sub/file.zip"));
        assert!(!is_safe_archive_filename("sub\\file.zip"));
        assert!(!is_safe_archive_filename("not-a-zip.txt"));
        assert!(!is_safe_archive_filename(""));
    }

    #[test]
    fn infers_target_from_slug_prefix() {
        let targets = vec![ConfigBackupTarget {
            id: "cs2-cfg".into(),
            name: "Counter-Strike 2 (cfg)".into(),
            path: r"C:\Games\CS2\cfg".into(),
            exists: true,
            custom: false,
        }];
        let matched = infer_target_from_filename("cs2-cfg-1710000000.zip", &targets);
        assert!(matched.is_some());
        assert_eq!(matched.unwrap().id, "cs2-cfg");

        let pre = infer_target_from_filename("pre-restore-cs2-cfg-1710000000.zip", &targets);
        assert!(pre.is_some());
        assert_eq!(pre.unwrap().id, "cs2-cfg");
    }
}
