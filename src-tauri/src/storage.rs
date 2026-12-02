//! Storage & SSD/NVMe Health Overview using `sysinfo::Disks`.
//! Warns when a drive exceeds 90% capacity (where SSDs suffer write slowdown & game stutter).

use serde::Serialize;
use sysinfo::{DiskKind, Disks};

const BYTES_PER_GB: f64 = 1024.0 * 1024.0 * 1024.0;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiskDriveInfo {
    pub mount_point: String,
    pub name: String,
    pub file_system: String,
    pub kind: String, // "SSD" | "HDD" | "Removable"
    pub total_gb: f64,
    pub used_gb: f64,
    pub free_gb: f64,
    pub used_percent: f64,
    pub low_space_warning: bool,
}

pub fn list_storage_drives() -> Vec<DiskDriveInfo> {
    let disks = Disks::new_with_refreshed_list();
    let mut out = Vec::new();

    for disk in disks.list() {
        let total = disk.total_space();
        if total == 0 {
            continue;
        }
        let available = disk.available_space();
        let used = total.saturating_sub(available);

        let total_gb = (total as f64 / BYTES_PER_GB * 10.0).round() / 10.0;
        let used_gb = (used as f64 / BYTES_PER_GB * 10.0).round() / 10.0;
        let free_gb = (available as f64 / BYTES_PER_GB * 10.0).round() / 10.0;
        let used_percent = ((used as f64 / total as f64) * 1000.0).round() / 10.0;

        let kind = if disk.is_removable() {
            "Removable"
        } else {
            match disk.kind() {
                DiskKind::SSD => "SSD / NVMe",
                DiskKind::HDD => "HDD",
                _ => "Drive",
            }
        };

        let mount = disk.mount_point().to_string_lossy().to_string();
        let label = disk.name().to_string_lossy().trim().to_string();
        let fs = disk.file_system().to_string_lossy().to_string();

        out.push(DiskDriveInfo {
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
            low_space_warning: used_percent >= 88.0,
        });
    }

    out.sort_by(|a, b| a.mount_point.cmp(&b.mount_point));
    out
}
