//! Safe Junk, Temp Files, and GPU Shader Cache Scanner & Cleaner.
//! Strictly skips files currently locked/in-use by running processes.

use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};

const BYTES_PER_MB: f64 = 1024.0 * 1024.0;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanCategoryInfo {
    pub id: String,
    pub title: String,
    pub description: String,
    pub size_mb: f64,
    pub file_count: usize,
    pub available: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanExecutionResult {
    pub freed_mb: f64,
    pub deleted_files: usize,
    pub skipped_files: usize,
    pub categories: Vec<CleanCategoryInfo>,
    pub message: String,
}

struct CleanTargetDef {
    id: &'static str,
    title: &'static str,
    description: &'static str,
    paths: Vec<PathBuf>,
}

fn build_clean_targets() -> Vec<CleanTargetDef> {
    let local_app_data = std::env::var("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_default();
    let app_data = std::env::var("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_default();
    let user_temp = std::env::temp_dir();

    let mut epic_caches = Vec::new();
    let epic_saved = local_app_data.join("EpicGamesLauncher").join("Saved");
    if let Ok(entries) = fs::read_dir(&epic_saved) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_dir() {
                if let Some(name) = p.file_name().and_then(|n| n.to_str()) {
                    if name.to_ascii_lowercase().starts_with("webcache") {
                        epic_caches.push(p);
                    }
                }
            }
        }
    }
    if epic_caches.is_empty() {
        epic_caches.push(epic_saved.join("webcache"));
    }

    vec![
        CleanTargetDef {
            id: "user_temp",
            title: "User Temp Files (%TEMP%)",
            description: "Temporary installer leftovers, logs, and app scratch files.",
            paths: vec![user_temp],
        },
        CleanTargetDef {
            id: "windows_temp",
            title: "Windows System Temp",
            description: "System-wide temporary files in C:\\Windows\\Temp.",
            paths: vec![PathBuf::from(r"C:\Windows\Temp")],
        },
        CleanTargetDef {
            id: "dx_shader_cache",
            title: "DirectX Shader Cache",
            description: "Compiled DirectX shader cache (safely rebuilt automatically when needed).",
            paths: vec![local_app_data.join("D3DSCache")],
        },
        CleanTargetDef {
            id: "nvidia_cache",
            title: "NVIDIA Shader Cache (DXCache / GLCache)",
            description: "Clears stale NVIDIA shader caches that can cause stutter after driver updates.",
            paths: vec![
                local_app_data.join("NVIDIA").join("DXCache"),
                local_app_data.join("NVIDIA").join("GLCache"),
            ],
        },
        CleanTargetDef {
            id: "amd_cache",
            title: "AMD Shader Cache (DxCache / GLCache)",
            description: "Clears stale AMD shader caches after Adrenalin driver updates.",
            paths: vec![
                local_app_data.join("AMD").join("DxCache"),
                local_app_data.join("AMD").join("GLCache"),
            ],
        },
        CleanTargetDef {
            id: "discord_cache",
            title: "Discord Media & GPU Cache",
            description: "Reclaims cached images/videos from Discord without logging you out.",
            paths: vec![
                app_data.join("discord").join("Cache").join("Cache_Data"),
                app_data.join("discord").join("Code Cache"),
                app_data.join("discord").join("GPUCache"),
            ],
        },
        CleanTargetDef {
            id: "steam_html_cache",
            title: "Steam Browser & Store Cache",
            description: "Clears Steam's embedded web cache (keeps all games & logins safe).",
            paths: vec![local_app_data.join("Steam").join("htmlcache")],
        },
        CleanTargetDef {
            id: "epic_webcache",
            title: "Epic Games Launcher WebCache",
            description: "Removes bloated Epic Store browser cache files safely.",
            paths: epic_caches,
        },
        CleanTargetDef {
            id: "crash_dumps",
            title: "Windows Crash Dumps & Minidumps",
            description: "Deletes old application crash dump files (.dmp) that waste disk space.",
            paths: vec![
                PathBuf::from(r"C:\Windows\Minidump"),
                local_app_data.join("CrashDumps"),
            ],
        },
        CleanTargetDef {
            id: "delivery_opt_cache",
            title: "Delivery Optimization Cache",
            description: "Cached Windows Update peer-to-peer chunks no longer needed.",
            paths: vec![PathBuf::from(
                r"C:\Windows\SoftwareDistribution\DeliveryOptimization\Cache",
            )],
        },
    ]
}

fn is_reparse_or_symlink(meta: &fs::Metadata) -> bool {
    if meta.file_type().is_symlink() {
        return true;
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x0400;
        if (meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT) != 0 {
            return true;
        }
    }
    false
}

fn measure_dir(dir: &Path) -> (u64, usize) {
    let mut bytes = 0u64;
    let mut files = 0usize;
    let mut stack = vec![dir.to_path_buf()];

    while let Some(current) = stack.pop() {
        let Ok(entries) = fs::read_dir(&current) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            let Ok(meta) = fs::symlink_metadata(&path) else {
                continue;
            };
            if is_reparse_or_symlink(&meta) {
                continue;
            }
            if meta.is_dir() {
                stack.push(path);
            } else if meta.is_file() {
                bytes = bytes.saturating_add(meta.len());
                files += 1;
            }
        }
    }

    (bytes, files)
}

fn clean_dir_contents(dir: &Path) -> (u64, usize, usize) {
    let mut freed_bytes = 0u64;
    let mut deleted = 0usize;
    let mut skipped = 0usize;

    let Ok(entries) = fs::read_dir(dir) else {
        return (0, 0, 0);
    };

    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(meta) = fs::symlink_metadata(&path) else {
            skipped += 1;
            continue;
        };

        // Never traverse or follow NTFS junctions / symlinks / reparse points
        if is_reparse_or_symlink(&meta) {
            skipped += 1;
            continue;
        }

        if meta.is_dir() {
            let (b, d, s) = clean_dir_contents(&path);
            freed_bytes = freed_bytes.saturating_add(b);
            deleted += d;
            skipped += s;
            let _ = fs::remove_dir(&path);
        } else if meta.is_file() {
            let len = meta.len();
            if fs::remove_file(&path).is_ok() {
                freed_bytes = freed_bytes.saturating_add(len);
                deleted += 1;
            } else {
                // File is locked/in-use — safely skip
                skipped += 1;
            }
        }
    }

    (freed_bytes, deleted, skipped)
}

pub fn scan_cleanable_junk() -> Vec<CleanCategoryInfo> {
    build_clean_targets()
        .into_iter()
        .map(|def| {
            let mut total_bytes = 0u64;
            let mut total_files = 0usize;
            let mut any_exists = false;

            for path in &def.paths {
                if path.exists() {
                    any_exists = true;
                    let (b, f) = measure_dir(path);
                    total_bytes = total_bytes.saturating_add(b);
                    total_files += f;
                }
            }

            CleanCategoryInfo {
                id: def.id.to_string(),
                title: def.title.to_string(),
                description: def.description.to_string(),
                size_mb: ((total_bytes as f64 / BYTES_PER_MB) * 10.0).round() / 10.0,
                file_count: total_files,
                available: any_exists,
            }
        })
        .collect()
}

pub fn run_safe_cleanup(category_ids: Vec<String>) -> Result<CleanExecutionResult, String> {
    if category_ids.is_empty() {
        return Err("Select at least one cleanup category first.".to_string());
    }

    let targets = build_clean_targets();
    let mut total_freed_bytes = 0u64;
    let mut total_deleted = 0usize;
    let mut total_skipped = 0usize;

    for def in targets {
        if !category_ids.iter().any(|id| id == def.id) {
            continue;
        }
        for path in &def.paths {
            if path.exists() {
                let (b, d, s) = clean_dir_contents(path);
                total_freed_bytes = total_freed_bytes.saturating_add(b);
                total_deleted += d;
                total_skipped += s;
            }
        }
    }

    let freed_mb = ((total_freed_bytes as f64 / BYTES_PER_MB) * 10.0).round() / 10.0;
    let categories = scan_cleanable_junk();
    let message = format!(
        "Cleaned {freed_mb:.1} MB ({total_deleted} files removed, {total_skipped} active files safely skipped)."
    );

    Ok(CleanExecutionResult {
        freed_mb,
        deleted_files: total_deleted,
        skipped_files: total_skipped,
        categories,
        message,
    })
}
