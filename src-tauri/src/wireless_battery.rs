//! Native Windows Wireless Device Battery Monitor & Dynamic Taskbar Tray Indicator.
//!
//! Zero PowerShell overhead — uses native Win32 APIs:
//! 1. Bluetooth / BLE (GATT & HFP) via `cfgmgr32.dll` (`DEVPKEY_Bluetooth_Battery`)
//! 2. Xbox / XInput Wireless Controllers via `xinput1_4.dll` (`XInputGetBatteryInformation`)
//! 3. 2.4GHz Gaming Peripherals via `setupapi.dll` + `hid.dll`:
//!    - Logitech HID++ 2.0 (Lightspeed / Bolt / Unifying receivers & direct wireless)
//!    - Sony DualSense / DualShock 4 wireless HID battery reports
//!    - Standard HID Battery Strength (`UsagePage 0x06 / Usage 0x20`)
//!
//! Renders a crisp 32x32 RGBA percentage badge dynamically in memory for a dedicated
//! Windows System Tray icon (`zeronoise-wireless-battery-tray`).

use crate::profiles::WirelessBatterySettings;
use serde::Serialize;
use std::collections::HashMap;
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::image::Image;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Emitter, Manager};

pub const BATTERY_TRAY_ID: &str = "zeronoise-wireless-battery-tray";
const ICON_SIZE: u32 = 32;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WirelessBatteryDevice {
    pub id: String,
    pub name: String,
    pub category: String,
    pub transport: String,
    pub battery_percent: u8,
    pub is_charging: bool,
    pub is_low: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WirelessBatterySnapshot {
    pub enabled: bool,
    pub show_taskbar_badge: bool,
    pub devices: Vec<WirelessBatteryDevice>,
    pub active_device_id: Option<String>,
    pub pinned_device_id: Option<String>,
    pub low_battery_threshold: u8,
    pub poll_interval_secs: u64,
    pub hide_when_empty: bool,
    pub last_updated_epoch: u64,
}

struct ControllerInner {
    settings: WirelessBatterySettings,
    devices: Vec<WirelessBatteryDevice>,
    last_updated_epoch: u64,
    force_refresh: bool,
    shutdown: bool,
}

pub struct WirelessBatteryController {
    inner: Mutex<ControllerInner>,
    wakeup: Condvar,
}

impl WirelessBatteryController {
    pub fn new(settings: WirelessBatterySettings) -> Self {
        Self {
            inner: Mutex::new(ControllerInner {
                settings,
                devices: Vec::new(),
                last_updated_epoch: 0,
                force_refresh: true,
                shutdown: false,
            }),
            wakeup: Condvar::new(),
        }
    }

    pub fn update_settings(&self, settings: WirelessBatterySettings) {
        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        guard.settings = settings;
        guard.force_refresh = true;
        self.wakeup.notify_all();
    }

    pub fn set_pinned_device(&self, pinned_id: Option<String>) -> WirelessBatterySettings {
        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        guard.settings.pinned_device_id = pinned_id;
        guard.force_refresh = true;
        let updated = guard.settings.clone();
        self.wakeup.notify_all();
        updated
    }

    pub fn trigger_refresh(&self) {
        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        guard.force_refresh = true;
        self.wakeup.notify_all();
    }

    pub fn shutdown(&self) {
        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        guard.shutdown = true;
        self.wakeup.notify_all();
    }

    pub fn snapshot(&self) -> WirelessBatterySnapshot {
        let guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        build_snapshot(&guard.settings, &guard.devices, guard.last_updated_epoch)
    }

    pub fn scan_now(&self, app: &AppHandle) -> WirelessBatterySnapshot {
        let settings = {
            let guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            guard.settings.clone()
        };
        let devices = scan_all_wireless_devices(settings.low_battery_threshold);
        let now = now_epoch_secs();
        let snap = {
            let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            guard.devices = devices;
            guard.last_updated_epoch = now;
            guard.force_refresh = false;
            build_snapshot(&guard.settings, &guard.devices, now)
        };
        sync_battery_tray_icon(app, &snap);
        sync_battery_bar_window(app, &snap);
        let _ = app.emit("wireless-battery-updated", &snap);
        snap
    }
}

pub fn start_wireless_battery_watcher<F, G>(
    app: AppHandle,
    controller: Arc<WirelessBatteryController>,
    on_open_main: F,
    on_pin_device: G,
) where
    F: Fn(&AppHandle) + Send + Sync + 'static,
    G: Fn(&AppHandle, Option<String>) + Send + Sync + 'static,
{
    let open_cb = Arc::new(on_open_main);
    let pin_cb = Arc::new(on_pin_device);

    // Ensure tray icon & taskbar badge are initialized on startup according to saved preferences.
    let initial_snap = controller.snapshot();
    if initial_snap.enabled && !initial_snap.hide_when_empty {
        ensure_battery_tray_created(&app, &initial_snap, open_cb.clone(), pin_cb.clone());
    }
    sync_battery_bar_window(&app, &initial_snap);

    let _ = std::thread::Builder::new()
        .name("zeronoise-wireless-battery".into())
        .spawn(move || {
            let mut last_scan = std::time::Instant::now()
                .checked_sub(Duration::from_secs(3600))
                .unwrap_or_else(std::time::Instant::now);
            let mut last_full_discovery = std::time::Instant::now();

            loop {
                let (settings, should_shutdown, forced, has_devices) = {
                    let mut guard = controller.inner.lock().unwrap_or_else(|e| e.into_inner());
                    if guard.shutdown {
                        break;
                    }
                    if !guard.force_refresh {
                        if !guard.settings.enabled {
                            guard = controller
                                .wakeup
                                .wait(guard)
                                .unwrap_or_else(|e| e.into_inner());
                        } else {
                            // Lightweight 250ms tick for instant fullscreen/borderless auto-hide
                            // (<0.05ms Win32 Z-order check, zero flicker, ~0% CPU).
                            let (g, _) = controller
                                .wakeup
                                .wait_timeout(guard, Duration::from_millis(250))
                                .unwrap_or_else(|e| e.into_inner());
                            guard = g;
                        }
                    }
                    let shut = guard.shutdown;
                    let force = guard.force_refresh;
                    let any_dev = !guard.devices.is_empty();
                    guard.force_refresh = false;
                    (guard.settings.clone(), shut, force, any_dev)
                };

                if should_shutdown {
                    break;
                }

                if !settings.enabled {
                    let snap = {
                        let guard = controller.inner.lock().unwrap_or_else(|e| e.into_inner());
                        build_snapshot(&guard.settings, &guard.devices, guard.last_updated_epoch)
                    };
                    hide_battery_tray_icon(&app);
                    sync_battery_bar_window(&app, &snap);
                    let _ = app.emit("wireless-battery-updated", &snap);
                    continue;
                }

                // When wireless devices are active, poll every 2s for instant charging/unplugging updates
                // (takes ~15ms with non-battery PID cache). Re-discover new devices every 30s or on Rescan.
                if forced || last_full_discovery.elapsed() >= Duration::from_secs(30) {
                    #[cfg(windows)]
                    win_collect::clear_non_battery_hid_cache();
                    last_full_discovery = std::time::Instant::now();
                }

                let configured_interval = Duration::from_secs(settings.poll_interval_secs.clamp(2, 300));
                let effective_interval = if has_devices {
                    configured_interval.min(Duration::from_secs(2))
                } else {
                    configured_interval.min(Duration::from_secs(10))
                };
                let should_scan = forced || last_scan.elapsed() >= effective_interval;

                if should_scan {
                    last_scan = std::time::Instant::now();
                    let devices = scan_all_wireless_devices(settings.low_battery_threshold);
                    let now = now_epoch_secs();
                    let (snap, changed) = {
                        let mut guard = controller.inner.lock().unwrap_or_else(|e| e.into_inner());
                        let diff = guard.devices != devices;
                        guard.devices = devices;
                        guard.last_updated_epoch = now;
                        (
                            build_snapshot(&guard.settings, &guard.devices, now),
                            diff || forced,
                        )
                    };

                    if changed {
                        if snap.hide_when_empty && snap.devices.is_empty() {
                            hide_battery_tray_icon(&app);
                        } else {
                            ensure_battery_tray_created(&app, &snap, open_cb.clone(), pin_cb.clone());
                            sync_battery_tray_icon(&app, &snap);
                        }
                        let _ = app.emit("wireless-battery-updated", &snap);
                    }
                    sync_battery_bar_window(&app, &snap);
                } else {
                    // Lightweight taskbar Z-order / fullscreen auto-hide tick (only touches window on state change)
                    let snap = controller.snapshot();
                    sync_battery_bar_window(&app, &snap);
                }
            }
        });
}

fn now_epoch_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

pub fn select_active_device<'a>(
    devices: &'a [WirelessBatteryDevice],
    pinned_device_id: Option<&str>,
) -> Option<&'a WirelessBatteryDevice> {
    if devices.is_empty() {
        return None;
    }
    if let Some(pin) = pinned_device_id {
        if let Some(found) = devices.iter().find(|d| d.id == pin) {
            return Some(found);
        }
    }
    // Auto mode: show the device with the lowest battery so you never get caught off guard.
    devices
        .iter()
        .min_by_key(|d| (d.battery_percent, d.name.as_str()))
}

fn build_snapshot(
    settings: &WirelessBatterySettings,
    devices: &[WirelessBatteryDevice],
    last_updated_epoch: u64,
) -> WirelessBatterySnapshot {
    let threshold = settings.low_battery_threshold.clamp(5, 50);
    let updated_devices: Vec<WirelessBatteryDevice> = devices
        .iter()
        .cloned()
        .map(|mut d| {
            d.is_low = !d.is_charging && d.battery_percent <= threshold;
            d
        })
        .collect();
    let active_device_id =
        select_active_device(&updated_devices, settings.pinned_device_id.as_deref())
            .map(|d| d.id.clone());

    WirelessBatterySnapshot {
        enabled: settings.enabled,
        show_taskbar_badge: settings.show_taskbar_badge,
        devices: updated_devices,
        active_device_id,
        pinned_device_id: settings.pinned_device_id.clone(),
        low_battery_threshold: threshold,
        poll_interval_secs: settings.poll_interval_secs.clamp(3, 300),
        hide_when_empty: settings.hide_when_empty,
        last_updated_epoch,
    }
}

fn build_tray_tooltip(snap: &WirelessBatterySnapshot) -> String {
    if snap.devices.is_empty() {
        return "ZeroNoise Wireless Battery\nNo wireless devices detected".to_string();
    }
    let mut lines = Vec::with_capacity(snap.devices.len() + 1);
    lines.push("ZeroNoise Wireless Battery".to_string());
    for dev in &snap.devices {
        let charge_str = if dev.is_charging { " ⚡" } else { "" };
        let low_str = if dev.is_low { " [LOW]" } else { "" };
        let star = if snap.active_device_id.as_deref() == Some(dev.id.as_str()) {
            "★ "
        } else {
            ""
        };
        lines.push(format!(
            "{}{}: {}%{}{} ({})",
            star, dev.name, dev.battery_percent, charge_str, low_str, dev.transport
        ));
    }
    // Windows NOTIFYICONDATAW szTip max is 127 chars; keep it clean and within limit.
    let joined = lines.join("\n");
    if joined.chars().count() <= 125 {
        joined
    } else {
        joined.chars().take(122).collect::<String>() + "..."
    }
}

fn build_tray_menu(app: &AppHandle, snap: &WirelessBatterySnapshot) -> tauri::Result<Menu<tauri::Wry>> {
    let header_text = if snap.devices.is_empty() {
        "Wireless Battery — No devices".to_string()
    } else {
        format!("Wireless Battery ({} detected)", snap.devices.len())
    };
    let header = MenuItem::with_id(app, "wb_header", header_text, false, None::<&str>)?;

    let auto_prefix = if snap.pinned_device_id.is_none() {
        "✓ "
    } else {
        "   "
    };
    let auto_item = MenuItem::with_id(
        app,
        "wb_auto",
        format!("{}Auto (Lowest Battery)", auto_prefix),
        true,
        None::<&str>,
    )?;

    let mut device_items: Vec<MenuItem<tauri::Wry>> = Vec::new();
    for dev in &snap.devices {
        let is_pinned = snap.pinned_device_id.as_deref() == Some(dev.id.as_str());
        let prefix = if is_pinned { "✓ " } else { "   " };
        let charge = if dev.is_charging { " ⚡" } else { "" };
        let low = if dev.is_low { " !" } else { "" };
        let label = format!(
            "{}{} — {}%{}{} ({})",
            prefix, dev.name, dev.battery_percent, charge, low, dev.transport
        );
        let id = format!("wb_pin:{}", dev.id);
        device_items.push(MenuItem::with_id(app, id, label, true, None::<&str>)?);
    }

    let sep1 = PredefinedMenuItem::separator(app)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let refresh_item = MenuItem::with_id(app, "wb_refresh", "Refresh Now", true, None::<&str>)?;
    let open_item = MenuItem::with_id(app, "wb_open", "Open ZeroNoise", true, None::<&str>)?;

    let mut refs: Vec<&dyn tauri::menu::IsMenuItem<tauri::Wry>> = Vec::new();
    refs.push(&header);
    refs.push(&sep1);
    refs.push(&auto_item);
    for item in &device_items {
        refs.push(item);
    }
    refs.push(&sep2);
    refs.push(&refresh_item);
    refs.push(&open_item);

    Menu::with_items(app, &refs)
}

fn ensure_battery_tray_created<F, G>(
    app: &AppHandle,
    snap: &WirelessBatterySnapshot,
    on_open_main: Arc<F>,
    on_pin_device: Arc<G>,
) where
    F: Fn(&AppHandle) + Send + Sync + 'static,
    G: Fn(&AppHandle, Option<String>) + Send + Sync + 'static,
{
    if let Some(existing) = app.tray_by_id(BATTERY_TRAY_ID) {
        let _ = existing.set_visible(true);
        return;
    }

    let active = select_active_device(&snap.devices, snap.pinned_device_id.as_deref());
    let icon = render_battery_tray_icon(
        active.map(|d| (d.battery_percent, d.is_charging)),
        snap.low_battery_threshold,
    );
    let tooltip = build_tray_tooltip(snap);
    let Ok(menu) = build_tray_menu(app, snap) else {
        return;
    };

    let _ = TrayIconBuilder::with_id(BATTERY_TRAY_ID)
        .icon(icon)
        .tooltip(tooltip)
        .menu(&menu)
        .show_menu_on_left_click(true)
        .on_menu_event(move |app_handle, event| {
            let id = event.id.as_ref();
            if id == "wb_open" {
                on_open_main(app_handle);
            } else if id == "wb_refresh" {
                if let Some(ctrl) = app_handle.try_state::<Arc<WirelessBatteryController>>() {
                    ctrl.trigger_refresh();
                }
            } else if id == "wb_auto" {
                on_pin_device(app_handle, None);
            } else if let Some(dev_id) = id.strip_prefix("wb_pin:") {
                on_pin_device(app_handle, Some(dev_id.to_string()));
            }
        })
        .build(app);
}

fn sync_battery_tray_icon(app: &AppHandle, snap: &WirelessBatterySnapshot) {
    let Some(tray) = app.tray_by_id(BATTERY_TRAY_ID) else {
        return;
    };
    if !snap.enabled || (snap.hide_when_empty && snap.devices.is_empty()) {
        let _ = tray.set_visible(false);
        return;
    }
    let _ = tray.set_visible(true);
    let active = select_active_device(&snap.devices, snap.pinned_device_id.as_deref());
    let icon = render_battery_tray_icon(
        active.map(|d| (d.battery_percent, d.is_charging)),
        snap.low_battery_threshold,
    );
    let _ = tray.set_icon(Some(icon));
    let _ = tray.set_tooltip(Some(build_tray_tooltip(snap)));
    if let Ok(menu) = build_tray_menu(app, snap) {
        let _ = tray.set_menu(Some(menu));
    }
}

fn hide_battery_tray_icon(app: &AppHandle) {
    if let Some(tray) = app.tray_by_id(BATTERY_TRAY_ID) {
        let _ = tray.set_visible(false);
    }
}

/// Docks the transparent `battery_bar` micro-pill directly over the Windows 11 taskbar
/// immediately to the left of `TrayNotifyWnd` (`^`), and automatically hides it whenever
/// any fullscreen video or game is active on the primary monitor.
pub fn sync_battery_bar_window(app: &AppHandle, snap: &WirelessBatterySnapshot) {
    let Some(win) = app.get_webview_window("battery_bar") else {
        return;
    };

    let should_show =
        snap.enabled && snap.show_taskbar_badge && !(snap.hide_when_empty && snap.devices.is_empty());

    if !should_show {
        let _ = win.hide();
        return;
    }

    // Compute compact logical width based on how many devices we show (up to 3 badges side-by-side)
    let visible_count = snap.devices.len().clamp(1, 3);
    let logical_w: f64 = if snap.devices.is_empty() {
        66.0
    } else {
        (visible_count as f64) * 90.0 + 10.0
    };
    let logical_h: f64 = 36.0;

    #[cfg(windows)]
    {
        if win_collect::is_fullscreen_covering_taskbar(&win) {
            win_collect::hide_battery_bar_if_visible(&win);
            return;
        }
        win_collect::dock_window_over_taskbar(&win, logical_w, logical_h);
    }

    #[cfg(not(windows))]
    {
        let _ = win.set_size(tauri::LogicalSize::new(logical_w, logical_h));
        let _ = win.show();
    }
}

pub fn detach_battery_bar_on_exit(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("battery_bar") {
        let _ = win.hide();
    }
}

// ============================================================================
// Dynamic 32x32 RGBA Battery Percentage Tray Icon Renderer
// ============================================================================

/// 5x7 crisp bitmap font for digits 0-9 and '-'. Each row uses the lower 5 bits (MSB left).
fn glyph_5x7(ch: char) -> [u8; 7] {
    match ch {
        '0' => [0b01110, 0b10001, 0b10011, 0b10101, 0b11001, 0b10001, 0b01110],
        '1' => [0b00100, 0b01100, 0b00100, 0b00100, 0b00100, 0b00100, 0b01110],
        '2' => [0b01110, 0b10001, 0b00001, 0b00110, 0b01000, 0b10000, 0b11111],
        '3' => [0b11110, 0b00001, 0b00001, 0b01110, 0b00001, 0b00001, 0b11110],
        '4' => [0b00010, 0b00110, 0b01010, 0b10010, 0b11111, 0b00010, 0b00010],
        '5' => [0b11111, 0b10000, 0b11110, 0b00001, 0b00001, 0b10001, 0b01110],
        '6' => [0b01110, 0b10000, 0b11110, 0b10001, 0b10001, 0b10001, 0b01110],
        '7' => [0b11111, 0b00001, 0b00010, 0b00100, 0b01000, 0b01000, 0b01000],
        '8' => [0b01110, 0b10001, 0b10001, 0b01110, 0b10001, 0b10001, 0b01110],
        '9' => [0b01110, 0b10001, 0b10001, 0b01111, 0b00001, 0b00001, 0b01110],
        '-' => [0b00000, 0b00000, 0b00000, 0b11111, 0b00000, 0b00000, 0b00000],
        _ => [0; 7],
    }
}

fn set_pixel(buf: &mut [u8], x: i32, y: i32, rgba: [u8; 4]) {
    if x < 0 || y < 0 || x >= ICON_SIZE as i32 || y >= ICON_SIZE as i32 {
        return;
    }
    let idx = ((y as u32 * ICON_SIZE + x as u32) * 4) as usize;
    buf[idx] = rgba[0];
    buf[idx + 1] = rgba[1];
    buf[idx + 2] = rgba[2];
    buf[idx + 3] = rgba[3];
}

fn fill_rounded_rect(
    buf: &mut [u8],
    x0: i32,
    y0: i32,
    x1: i32,
    y1: i32,
    radius: i32,
    rgba: [u8; 4],
) {
    for y in y0..=y1 {
        for x in x0..=x1 {
            let dx = if x < x0 + radius {
                x0 + radius - x
            } else if x > x1 - radius {
                x - (x1 - radius)
            } else {
                0
            };
            let dy = if y < y0 + radius {
                y0 + radius - y
            } else if y > y1 - radius {
                y - (y1 - radius)
            } else {
                0
            };
            if dx * dx + dy * dy <= radius * radius + 1 {
                set_pixel(buf, x, y, rgba);
            }
        }
    }
}

fn draw_text_scaled(
    buf: &mut [u8],
    text: &str,
    center_x: i32,
    top_y: i32,
    scale_x: i32,
    scale_y: i32,
    spacing: i32,
    rgba: [u8; 4],
) {
    let chars: Vec<char> = text.chars().collect();
    if chars.is_empty() {
        return;
    }
    let char_w = 5 * scale_x;
    let total_w = chars.len() as i32 * char_w + (chars.len() as i32 - 1) * spacing;
    let mut cursor_x = center_x - total_w / 2;

    for ch in chars {
        let glyph = glyph_5x7(ch);
        for (row_idx, row_bits) in glyph.iter().enumerate() {
            for col in 0..5 {
                if (row_bits & (1 << (4 - col))) != 0 {
                    for sy in 0..scale_y {
                        for sx in 0..scale_x {
                            set_pixel(
                                buf,
                                cursor_x + col * scale_x + sx,
                                top_y + row_idx as i32 * scale_y + sy,
                                rgba,
                            );
                        }
                    }
                }
            }
        }
        cursor_x += char_w + spacing;
    }
}

/// Renders a crisp 32x32 RGBA tray icon showing the battery percentage and a color-coded bar.
pub fn render_battery_tray_icon(
    battery: Option<(u8, bool)>,
    low_threshold: u8,
) -> Image<'static> {
    let mut buf = vec![0u8; (ICON_SIZE * ICON_SIZE * 4) as usize];

    let (accent, text_color, label, fill_pct) = match battery {
        None => (
            [148, 163, 184, 255], // Slate-400
            [203, 213, 225, 255],
            "--".to_string(),
            0u8,
        ),
        Some((pct, charging)) => {
            let clamped = pct.min(100);
            let accent = if charging {
                [34, 211, 238, 255] // Cyan-400
            } else if clamped <= low_threshold {
                [239, 68, 68, 255] // Red-500
            } else if clamped < 50 {
                [245, 158, 11, 255] // Amber-500
            } else {
                [16, 185, 129, 255] // Emerald-500
            };
            let text_col = if clamped <= low_threshold && !charging {
                [254, 202, 202, 255] // Soft red-white for urgent glanceability
            } else {
                [250, 250, 250, 255] // Crisp white
            };
            (accent, text_col, clamped.to_string(), clamped)
        }
    };

    // Clean borderless Windows 11 Fluent icon: transparent canvas, crisp digits + sleek bottom bar
    // Draw percentage digits in upper region (y = 3..17)
    if label.len() >= 3 {
        // "100": 3 chars * 5px + 2 * 2px spacing = 19px wide, scale_y = 2 (14px tall)
        draw_text_scaled(&mut buf, &label, 16, 4, 1, 2, 2, text_color);
    } else {
        // 1-2 digits or "--": 2x2 bold crisp digits (each 10x14, total 22px wide)
        draw_text_scaled(&mut buf, &label, 16, 4, 2, 2, 2, text_color);
    }

    // Sleek minimal battery bar along bottom (x = 3..28, y = 23..27)
    let bar_x0 = 3;
    let bar_x1 = 28;
    let bar_w = bar_x1 - bar_x0 + 1;
    fill_rounded_rect(&mut buf, bar_x0, 23, bar_x1, 27, 2, [255, 255, 255, 42]);
    if fill_pct > 0 {
        let filled_w = ((bar_w as f32 * (fill_pct as f32 / 100.0)).round() as i32).clamp(3, bar_w);
        fill_rounded_rect(
            &mut buf,
            bar_x0,
            23,
            bar_x0 + filled_w - 1,
            27,
            2,
            accent,
        );
    }

    Image::new_owned(buf, ICON_SIZE, ICON_SIZE)
}

// ============================================================================
// Device Name & Category Helpers
// ============================================================================

pub fn clean_bluetooth_name(raw: &str) -> String {
    let mut s = raw.trim().to_string();
    let suffixes = [
        " Hands-Free AG Audio",
        " Hands-Free",
        " Avrcp Transport",
        " Stereo",
        " LE Audio",
        " Bluetooth",
        " HID Device",
        " GATT Service",
    ];
    for suf in suffixes {
        if let Some(stripped) = s.strip_suffix(suf) {
            if stripped.trim().len() >= 2 {
                s = stripped.trim().to_string();
            }
        }
    }
    s
}

pub fn categorize_device_name(name: &str) -> String {
    let low = name.to_lowercase();
    if low.contains("mouse")
        || low.contains("superlight")
        || low.contains("g305")
        || low.contains("g502")
        || low.contains("g pro")
        || low.contains("mx master")
        || low.contains("mx anywhere")
        || low.contains("deathadder")
        || low.contains("viper")
        || low.contains("basilisk")
        || low.contains("aerox")
        || low.contains("pulsar")
        || low.contains("lamzu")
        || low.contains("model o")
        || low.contains("finalmouse")
        || low.contains("scimitar")
        || low.contains("naga")
        || low.contains("rival")
    {
        "Mouse".to_string()
    } else if low.contains("keyboard")
        || low.contains("keychron")
        || low.contains("g915")
        || low.contains("mx keys")
        || low.contains("mx mechanical")
        || low.contains("blackwidow")
        || low.contains("apex pro")
        || low.contains("wooting")
        || low.contains("anne pro")
        || low.contains("nuphy")
    {
        "Keyboard".to_string()
    } else if low.contains("xbox")
        || low.contains("dualsense")
        || low.contains("dualshock")
        || low.contains("controller")
        || low.contains("gamepad")
        || low.contains("joy-con")
        || low.contains("pro controller")
        || low.contains("8bitdo")
    {
        "Controller".to_string()
    } else if low.contains("airpod")
        || low.contains("earbud")
        || low.contains("buds")
        || low.contains("wf-1000")
        || low.contains("freebuds")
    {
        "Earbuds".to_string()
    } else if low.contains("headset")
        || low.contains("headphone")
        || low.contains("arctis")
        || low.contains("cloud")
        || low.contains("kraken")
        || low.contains("blackshark")
        || low.contains("virtuoso")
        || low.contains("barracuda")
        || low.contains("astro")
        || low.contains("pro x")
        || low.contains("g733")
        || low.contains("g435")
        || low.contains("wh-1000")
        || low.contains("bose")
        || low.contains("jbl")
        || low.contains("sennheiser")
        || low.contains("audio")
    {
        "Headset".to_string()
    } else {
        "Other".to_string()
    }
}

/// Parses Logitech HID++ 2.0 `0x1004` (Unified Battery) response bytes [4..7].
pub fn parse_hidpp_unified_battery(params: &[u8]) -> Option<(u8, bool)> {
    if params.len() < 3 {
        return None;
    }
    let soc = params[0];
    let level_flags = params[1];
    let charging_status = params[2];
    let is_charging = matches!(charging_status, 1 | 2 | 3);

    let pct = if soc <= 100 && soc > 0 {
        soc
    } else if (level_flags & 0x08) != 0 {
        95
    } else if (level_flags & 0x04) != 0 {
        60
    } else if (level_flags & 0x02) != 0 {
        25
    } else if (level_flags & 0x01) != 0 {
        10
    } else if soc == 0 && is_charging {
        5
    } else {
        return None;
    };
    Some((pct.min(100), is_charging))
}

/// Converts Logitech Li-Po headset battery voltage (mV) to 0..=100% using a calibrated curve
/// matching Logitech G HUB / HeadsetControl for PRO X Wireless, G733, G535, G935, etc.
pub fn voltage_mv_to_percent(mv: u16) -> u8 {
    const CURVE: &[(u16, u8)] = &[
        (3450, 0),
        (3560, 5),
        (3620, 15),
        (3665, 22),
        (3695, 28),
        (3735, 35),
        (3770, 42),
        (3805, 50),
        (3850, 60),
        (3910, 70),
        (3975, 80),
        (4055, 90),
        (4150, 100),
    ];
    if mv <= CURVE[0].0 {
        return 0;
    }
    if mv >= CURVE[CURVE.len() - 1].0 {
        return 100;
    }
    for pair in CURVE.windows(2) {
        let (v0, p0) = pair[0];
        let (v1, p1) = pair[1];
        if mv >= v0 && mv <= v1 {
            let frac = (mv - v0) as f32 / (v1 - v0) as f32;
            return (p0 as f32 + frac * (p1 - p0) as f32).round().clamp(0.0, 100.0) as u8;
        }
    }
    50
}

/// Calibrated USB-C charging voltage curve for Logitech PRO X Wireless (`0x1F20`, `status == 0x03`).
/// Under active USB-C charging, terminal voltage rises ~330–360 mV above open-circuit resting voltage
/// (e.g., 4032 mV while charging corresponds to ~23% SoC in Logitech G HUB).
pub fn voltage_mv_to_percent_charging(mv: u16) -> u8 {
    const CURVE: &[(u16, u8)] = &[
        (3850, 0),
        (3940, 10),
        (4025, 22),
        (4032, 23),
        (4075, 35),
        (4115, 50),
        (4150, 68),
        (4178, 85),
        (4195, 95),
        (4210, 100),
    ];
    if mv <= CURVE[0].0 {
        return 0;
    }
    if mv >= CURVE[CURVE.len() - 1].0 {
        return 100;
    }
    for pair in CURVE.windows(2) {
        let (v0, p0) = pair[0];
        let (v1, p1) = pair[1];
        if mv >= v0 && mv <= v1 {
            let frac = (mv - v0) as f32 / (v1 - v0) as f32;
            return (p0 as f32 + frac * (p1 - p0) as f32).round().clamp(0.0, 100.0) as u8;
        }
    }
    50
}

/// Parses Logitech HID++ 2.0 `0x1F20` (ADC Measurement, used by PRO X Wireless / G733 / G535 / G935)
/// response bytes [4..7].
pub fn parse_hidpp_adc_battery(params: &[u8]) -> Option<(u8, bool)> {
    if params.len() < 3 {
        return None;
    }
    let mv = u16::from_be_bytes([params[0], params[1]]);
    let status = params[2];
    // status 0x00 or mv < 2500 indicates headset is powered off / disconnected from dongle
    if status == 0x00 || mv < 2500 || mv > 4600 {
        return None;
    }
    let is_charging = status == 0x03 || status == 0x02;
    let pct = if is_charging {
        voltage_mv_to_percent_charging(mv)
    } else {
        voltage_mv_to_percent(mv)
    };
    Some((pct, is_charging))
}

/// Parses Logitech HID++ 2.0 `0x1001` (Battery Voltage) response bytes [4..7].
pub fn parse_hidpp_voltage_battery(params: &[u8]) -> Option<(u8, bool)> {
    if params.len() < 3 {
        return None;
    }
    let mv = u16::from_be_bytes([params[0], params[1]]);
    if !(2500..=4600).contains(&mv) {
        return None;
    }
    let flags = params[2];
    let is_charging = (flags & 0x80) != 0;
    Some((voltage_mv_to_percent(mv), is_charging))
}

/// Parses Logitech HID++ 2.0 `0x1000` (Battery Status) response bytes [4..7].
pub fn parse_hidpp_battery_status(params: &[u8]) -> Option<(u8, bool)> {
    if params.len() < 3 {
        return None;
    }
    let level = params[0];
    let status = params[2];
    if level > 100 {
        return None;
    }
    let is_charging = matches!(status, 1 | 2 | 3 | 4);
    Some((level, is_charging))
}

/// Parses Sony DualSense / DualShock 4 raw HID battery byte.
pub fn parse_sony_battery_byte(byte: u8) -> (u8, bool) {
    let level_nibble = byte & 0x0F;
    let status_nibble = (byte >> 4) & 0x0F;
    let is_charging = status_nibble == 0x01;
    let pct = if status_nibble == 0x02 {
        100
    } else {
        ((level_nibble.min(10) as u16 * 10) + 5).min(100) as u8
    };
    (pct, is_charging)
}

/// Entry mirrored directly from Logitech G HUB's local `settings.db` / `settings.db-wal`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LgHubBatteryEntry {
    pub slug: String,
    pub battery_percent: u8,
    pub is_charging: bool,
    pub time: String,
}

/// Scans raw bytes from G HUB's `settings.db` / `settings.db-wal` for `"battery/<slug>/percentage"`
/// JSON blocks and returns the entry with the latest ISO-8601 `time` for each device slug.
pub fn parse_lghub_battery_entries(data: &[u8]) -> HashMap<String, LgHubBatteryEntry> {
    let mut latest: HashMap<String, LgHubBatteryEntry> = HashMap::new();
    let needle = b"\"battery/";
    let mut pos = 0usize;

    while pos + needle.len() < data.len() {
        let Some(rel) = data[pos..]
            .windows(needle.len())
            .position(|w| w == needle)
        else {
            break;
        };
        let start = pos + rel;
        pos = start + needle.len();

        // Find end of key: "/percentage""
        let search_end = (pos + 96).min(data.len());
        let Ok(key_slice) = std::str::from_utf8(&data[pos..search_end]) else {
            continue;
        };
        let Some(pct_idx) = key_slice.find("/percentage\"") else {
            continue;
        };
        let slug = key_slice[..pct_idx].trim().to_ascii_lowercase();
        if slug.is_empty() || slug.contains('/') || slug.contains('"') {
            continue;
        }

        // Find the JSON object '{ ... }' right after the key
        let after_key = pos + pct_idx + "/percentage\"".len();
        let obj_limit = (after_key + 320).min(data.len());
        let obj_bytes = &data[after_key..obj_limit];
        let Some(brace_open) = obj_bytes.iter().position(|&b| b == b'{') else {
            continue;
        };
        let Some(brace_close_rel) = obj_bytes[brace_open..].iter().position(|&b| b == b'}') else {
            continue;
        };
        let json_bytes = &obj_bytes[brace_open..=brace_open + brace_close_rel];
        let Ok(val) = serde_json::from_slice::<serde_json::Value>(json_bytes) else {
            continue;
        };

        let Some(pct_f) = val.get("percentage").and_then(|v| v.as_f64()) else {
            continue;
        };
        let pct = pct_f.round().clamp(0.0, 100.0) as u8;
        let is_charging = val
            .get("isCharging")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        let time = val
            .get("time")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();

        let should_replace = match latest.get(&slug) {
            None => true,
            Some(prev) => time >= prev.time,
        };
        if should_replace {
            latest.insert(
                slug.clone(),
                LgHubBatteryEntry {
                    slug,
                    battery_percent: pct,
                    is_charging,
                    time,
                },
            );
        }
    }

    latest
}

fn lghub_slug_matches_device_name(slug: &str, device_name: &str) -> bool {
    let norm_slug: String = slug
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .map(|c| c.to_ascii_lowercase())
        .collect();
    let norm_name: String = device_name
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .map(|c| c.to_ascii_lowercase())
        .collect();
    if norm_slug.is_empty() || norm_name.is_empty() {
        return false;
    }
    if norm_name.contains(&norm_slug) || norm_slug.contains(&norm_name) {
        return true;
    }
    // Token check: e.g. "PRO X Wireless Gaming Headset" vs "proxwirelessheadset"
    let tokens: Vec<String> = device_name
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|t| !t.is_empty())
        .map(|t| t.to_ascii_lowercase())
        .filter(|t| !matches!(t.as_str(), "gaming" | "logitech" | "g" | "lightspeed"))
        .collect();
    if tokens.is_empty() {
        return false;
    }
    let matched = tokens.iter().filter(|t| norm_slug.contains(t.as_str())).count();
    matched * 2 >= tokens.len()
}

/// Parses an ISO-8601 UTC timestamp (`YYYY-MM-DDTHH:MM:SSZ`) into Unix epoch seconds.
pub fn parse_iso8601_utc_epoch(ts: &str) -> Option<u64> {
    let bytes = ts.as_bytes();
    if bytes.len() < 19 || bytes[4] != b'-' || bytes[7] != b'-' || bytes[10] != b'T' {
        return None;
    }
    let year: i64 = ts.get(0..4)?.parse().ok()?;
    let month: u32 = ts.get(5..7)?.parse().ok()?;
    let day: u32 = ts.get(8..10)?.parse().ok()?;
    let hour: u64 = ts.get(11..13)?.parse().ok()?;
    let min: u64 = ts.get(14..16)?.parse().ok()?;
    let sec: u64 = ts.get(17..19)?.parse().ok()?;
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) || hour > 23 || min > 59 || sec > 59
    {
        return None;
    }
    // Howard Hinnant's civil-from-days inverse algorithm (exact for all Gregorian dates)
    let y = if month <= 2 { year - 1 } else { year };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = (y - era * 400) as u64;
    let m = month as u64;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + (day as u64) - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days_since_epoch = era * 146_097 + (doe as i64) - 719_468;
    if days_since_epoch < 0 {
        return None;
    }
    Some((days_since_epoch as u64) * 86_400 + hour * 3_600 + min * 60 + sec)
}

#[cfg(windows)]
fn read_lghub_battery_mirror() -> HashMap<String, LgHubBatteryEntry> {
    use std::io::Read;
    use std::os::windows::fs::OpenOptionsExt;
    use std::sync::OnceLock;

    type CacheKey = (u64, u64, u64, u64); // (db_len, db_mtime, wal_len, wal_mtime)
    static CACHE: OnceLock<Mutex<Option<(CacheKey, HashMap<String, LgHubBatteryEntry>)>>> =
        OnceLock::new();

    let Ok(local_app_data) = std::env::var("LOCALAPPDATA") else {
        return HashMap::new();
    };
    let dir = std::path::PathBuf::from(local_app_data).join("LGHUB");
    let db_path = dir.join("settings.db");
    let wal_path = dir.join("settings.db-wal");

    let file_sig = |p: &std::path::Path| -> (u64, u64) {
        std::fs::metadata(p)
            .map(|m| {
                let mt = m
                    .modified()
                    .ok()
                    .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                    .map(|d| d.as_secs())
                    .unwrap_or(0);
                (m.len(), mt)
            })
            .unwrap_or((0, 0))
    };

    let (db_len, db_mt) = file_sig(&db_path);
    let (wal_len, wal_mt) = file_sig(&wal_path);
    if db_len == 0 && wal_len == 0 {
        return HashMap::new();
    }
    let key: CacheKey = (db_len, db_mt, wal_len, wal_mt);

    let cache_mutex = CACHE.get_or_init(|| Mutex::new(None));
    if let Ok(guard) = cache_mutex.lock() {
        if let Some((cached_key, cached_map)) = guard.as_ref() {
            if *cached_key == key {
                return cached_map.clone();
            }
        }
    }

    let mut merged: HashMap<String, LgHubBatteryEntry> = HashMap::new();
    for path in [&db_path, &wal_path] {
        let Ok(mut file) = std::fs::OpenOptions::new()
            .read(true)
            .share_mode(0x7)
            .open(path)
        else {
            continue;
        };
        let mut buf = Vec::new();
        if file.read_to_end(&mut buf).is_ok() && !buf.is_empty() {
            for (slug, entry) in parse_lghub_battery_entries(&buf) {
                let should_replace = match merged.get(&slug) {
                    None => true,
                    Some(prev) => entry.time >= prev.time,
                };
                if should_replace {
                    merged.insert(slug, entry);
                }
            }
        }
    }

    if let Ok(mut guard) = cache_mutex.lock() {
        *guard = Some((key, merged.clone()));
    }
    merged
}

/// Entry mirrored from Razer Synapse 3 or Synapse 4 local runtime logs.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RazerSynapseBatteryEntry {
    pub name: String,
    pub battery_percent: u8,
    pub is_charging: bool,
}

/// Parses Razer Synapse 3 (`Razer Synapse 3.log`) and Synapse 4 (`systray_systrayv2*.log`)
/// log lines for live battery percentage & charging status updates (JSON and key=value formats).
pub fn parse_razer_synapse_log(text: &str) -> Vec<RazerSynapseBatteryEntry> {
    let mut by_name: HashMap<String, RazerSynapseBatteryEntry> = HashMap::new();
    let mut current_device = "Razer Wireless Device".to_string();

    for line in text.lines() {
        let low = line.to_ascii_lowercase();
        if !low.contains("battery")
            && !low.contains("charging")
            && !low.contains("power")
            && !low.contains("razer")
        {
            continue;
        }

        // Capture device name from JSON ("name":"Razer ...", "deviceName":"Razer ...")
        // or key-value (Name="Razer ...", Device connected: Razer ...)
        if let Some(found_name) = extract_razer_device_name(line) {
            current_device = found_name;
        }

        if !low.contains("battery") && !low.contains("powerlevel") {
            continue;
        }

        let pct_opt = extract_numeric_after_keys(
            line,
            &[
                "\"batteryPercentage\"",
                "\"battery_percentage\"",
                "\"batteryLevel\"",
                "\"battery_level\"",
                "\"powerLevel\"",
                "\"battery\"",
                "BatteryPercentage",
                "BatteryLevel",
                "Battery Level",
                "GetBatteryLevel",
                "Battery=",
                "Battery:",
                "battery=",
                "battery:",
                "level=",
            ],
        );

        if let Some(pct) = pct_opt.filter(|&p| p <= 100) {
            let is_charging = low.contains("\"ischarging\":true")
                || low.contains("\"ischarging\": true")
                || low.contains("\"charging\":true")
                || low.contains("\"charging\": true")
                || low.contains("charging: true")
                || low.contains("charging=true")
                || low.contains("ischarging=true")
                || low.contains("ischarging: true")
                || low.contains("powerstate=charging")
                || low.contains("\"powerstate\":\"charging\"")
                || low.contains("chargingstatus: 1");

            by_name.insert(
                current_device.to_ascii_lowercase(),
                RazerSynapseBatteryEntry {
                    name: current_device.clone(),
                    battery_percent: pct,
                    is_charging,
                },
            );
        }
    }

    by_name.into_values().collect()
}

fn extract_razer_device_name(line: &str) -> Option<String> {
    // 1. JSON or quoted attribute: "name":"Razer ...", "deviceName":"Razer ...", Name="Razer ..."
    for key in ["\"deviceName\"", "\"name\"", "Name=", "DeviceName="] {
        if let Some(idx) = line.find(key) {
            let tail = &line[idx + key.len()..];
            let trimmed = tail.trim_start_matches(|c: char| c == ':' || c == '=' || c == ' ');
            if let Some(rest) = trimmed.strip_prefix('"') {
                if let Some(end_q) = rest.find('"') {
                    let cand = rest[..end_q].trim();
                    if cand.len() >= 4
                        && (cand.to_ascii_lowercase().contains("razer")
                            || cand.to_ascii_lowercase().contains("kraken")
                            || cand.to_ascii_lowercase().contains("blackshark")
                            || cand.to_ascii_lowercase().contains("barracuda")
                            || cand.to_ascii_lowercase().contains("viper")
                            || cand.to_ascii_lowercase().contains("deathadder")
                            || cand.to_ascii_lowercase().contains("basilisk"))
                    {
                        return Some(cand.to_string());
                    }
                }
            }
        }
    }
    // 2. Plain text: "Device connected: Razer Kraken V4 | ..."
    if let Some(idx) = line.find("Razer ") {
        let rest = &line[idx..];
        let end = rest
            .find(['|', ',', '"', ']', ')', '\r', '\n'])
            .unwrap_or(rest.len());
        let cand = rest[..end].trim();
        if cand.len() >= 8
            && cand.len() <= 56
            && !cand.to_ascii_lowercase().contains("synapse")
            && !cand.to_ascii_lowercase().contains("appengine")
        {
            return Some(cand.to_string());
        }
    }
    None
}

fn extract_numeric_after_keys(line: &str, keys: &[&str]) -> Option<u8> {
    for key in keys {
        if let Some(idx) = line.find(key) {
            let tail = &line[idx + key.len()..];
            let trimmed = tail.trim_start_matches(|c: char| c == ':' || c == '=' || c == ' ' || c == '"');
            let digits: String = trimmed
                .chars()
                .take_while(|c| c.is_ascii_digit())
                .collect();
            if !digits.is_empty() {
                if let Ok(v) = digits.parse::<u16>() {
                    if v <= 100 {
                        return Some(v as u8);
                    }
                }
            }
        }
    }
    None
}

/// Builds a 64-byte Razer wireless headset HID report (Report ID 0x02, UsagePage 0xFF14)
/// used by Razer Kraken V4 / Kraken V4 Pro / BlackShark V2/V3 Wireless.
/// `cmd = 0x21` queries battery (0..=100 at resp[13]); `cmd = 0x2A` queries charging (0/1 at resp[13]).
pub fn build_razer_headset_64_report(tx_id: u8, cmd: u8) -> [u8; 64] {
    let mut pkt = [0u8; 64];
    pkt[0] = 0x02; // Report ID
    pkt[2] = tx_id; // Transaction ID (e.g. 0x60)
    pkt[6] = 0x04; // Data size
    pkt[9] = 0x80; // Direction: host -> device request
    pkt[10] = cmd; // 0x21 = Battery, 0x2A = Charging
    let mut crc = 0u8;
    for &b in &pkt[2..=61] {
        crc ^= b;
    }
    pkt[62] = crc;
    pkt
}

/// Parses a 64-byte Razer headset response packet for `cmd` (`0x21` battery or `0x2A` charging).
pub fn parse_razer_headset_64_response(resp: &[u8], expected_cmd: u8) -> Option<u8> {
    if resp.len() < 14 || resp[0] != 0x02 || resp[10] != expected_cmd {
        return None;
    }
    let val = resp[13];
    if expected_cmd == 0x21 && val > 100 {
        // 0xFF indicates headset is off / RF link not established
        return None;
    }
    Some(val)
}

/// Builds a 91-byte Razer HID Feature Report (Report ID 0x00 + 90-byte OpenRazer frame)
/// with exact XOR checksum across bytes [2..=87] of the 90-byte frame.
pub fn build_razer_feature_report(tx_id: u8, cmd_class: u8, cmd_id: u8, data_size: u8) -> [u8; 91] {
    let mut pkt = [0u8; 91];
    // pkt[0] = 0x00 (HID Report ID)
    // 90-byte frame starts at pkt[1..=90]
    pkt[1] = 0x00; // status: new command
    pkt[2] = tx_id; // transaction ID (0x1F or 0x3F or 0xFF)
    pkt[3] = 0x00; // remaining packets high
    pkt[4] = 0x00; // remaining packets low
    pkt[5] = 0x00; // protocol type
    pkt[6] = data_size; // data size
    pkt[7] = cmd_class; // command class (0x07 = power)
    pkt[8] = cmd_id; // command id (0x80 = battery level, 0x84 = charging)
    let mut crc = 0u8;
    for &b in &pkt[3..=88] {
        crc ^= b;
    }
    pkt[89] = crc;
    pkt
}

#[cfg(windows)]
fn read_razer_synapse_mirror() -> Vec<RazerSynapseBatteryEntry> {
    use std::io::{Read, Seek, SeekFrom};
    use std::os::windows::fs::OpenOptionsExt;

    let Ok(local_app_data) = std::env::var("LOCALAPPDATA") else {
        return Vec::new();
    };
    let base = std::path::PathBuf::from(local_app_data).join("Razer");
    let mut candidates: Vec<std::path::PathBuf> = vec![
        base.join("RazerAppEngine")
            .join("User Data")
            .join("Logs")
            .join("systray_systrayv2.log"),
        base.join("SynapseAppEngine")
            .join("User Data")
            .join("Logs")
            .join("systray_systrayv2.log"),
        base.join("Synapse3")
            .join("Log")
            .join("Razer Synapse 3.log"),
    ];

    // Also pick up rotated Synapse 4 logs (`systray_systrayv2_*.log`, `background-manager*.log`)
    for dir in [
        base.join("RazerAppEngine").join("User Data").join("Logs"),
        base.join("SynapseAppEngine").join("User Data").join("Logs"),
    ] {
        if let Ok(rd) = std::fs::read_dir(&dir) {
            for entry in rd.flatten() {
                let fname = entry.file_name().to_string_lossy().to_ascii_lowercase();
                if fname.ends_with(".log")
                    && (fname.starts_with("systray_systrayv2")
                        || fname.starts_with("background-manager"))
                {
                    let p = entry.path();
                    if !candidates.contains(&p) {
                        candidates.push(p);
                    }
                }
            }
        }
    }

    let now = now_epoch_secs();
    let mut by_name: HashMap<String, RazerSynapseBatteryEntry> = HashMap::new();
    for path in candidates {
        // Allow up to 4 hours mtime (wireless headsets only log on battery % change; gated by USB presence)
        let is_fresh = std::fs::metadata(&path)
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| now.saturating_sub(d.as_secs()) <= 14_400)
            .unwrap_or(false);
        if !is_fresh {
            continue;
        }
        let Ok(mut file) = std::fs::OpenOptions::new()
            .read(true)
            .share_mode(0x7)
            .open(&path)
        else {
            continue;
        };
        // Only read the last 256 KB so parsing stays <2ms even on huge log files
        if let Ok(meta) = file.metadata() {
            let len = meta.len();
            if len > 262_144 {
                let _ = file.seek(SeekFrom::Start(len - 262_144));
            }
        }
        let mut buf = Vec::new();
        if file.read_to_end(&mut buf).is_ok() && !buf.is_empty() {
            let text = String::from_utf8_lossy(&buf);
            for e in parse_razer_synapse_log(&text) {
                by_name.insert(e.name.to_ascii_lowercase(), e);
            }
        }
    }
    by_name.into_values().collect()
}

// ============================================================================
// Master Collector (Windows Native)
// ============================================================================

pub fn scan_all_wireless_devices(low_threshold: u8) -> Vec<WirelessBatteryDevice> {
    #[cfg(windows)]
    {
        let mut by_id: HashMap<String, WirelessBatteryDevice> = HashMap::new();

        for dev in win_collect::collect_bluetooth_devices(low_threshold) {
            by_id.insert(dev.id.clone(), dev);
        }
        for dev in win_collect::collect_xinput_devices(low_threshold) {
            by_id.insert(dev.id.clone(), dev);
        }

        let now_secs = now_epoch_secs();
        let lghub_mirror = read_lghub_battery_mirror();
        let razer_mirror = read_razer_synapse_mirror();

        let (hid_devices, connected_razer_names, has_connected_logi) =
            win_collect::collect_hid_wireless_devices(low_threshold);

        for mut dev in hid_devices {
            // 1. Logitech G HUB 1:1 mirror (when G HUB has a fresh <=180s reading)
            // IMPORTANT: Always keep live hardware HID++ `dev.is_charging` (instant when plugging/unplugging),
            // because G HUB only flushes settings.db-wal ~once per minute and its `isCharging` flag can lag.
            if dev.id.starts_with("hidpp:") && !lghub_mirror.is_empty() {
                let matched = lghub_mirror
                    .values()
                    .find(|e| lghub_slug_matches_device_name(&e.slug, &dev.name))
                    .or_else(|| {
                        if lghub_mirror.len() == 1 {
                            lghub_mirror.values().next()
                        } else {
                            None
                        }
                    });
                if let Some(ghub) = matched {
                    let is_fresh = parse_iso8601_utc_epoch(&ghub.time)
                        .map(|ts| now_secs.saturating_sub(ts) <= 180)
                        .unwrap_or(false);
                    if is_fresh {
                        dev.battery_percent = ghub.battery_percent;
                        dev.is_low = !dev.is_charging && dev.battery_percent <= low_threshold;
                        dev.transport = "G HUB / 2.4GHz".to_string();
                    }
                }
            }

            // 2. Razer Synapse 3/4 mirror (preserve live OpenRazer HID is_charging)
            if dev.id.starts_with("razer:") && !razer_mirror.is_empty() {
                let matched = razer_mirror
                    .iter()
                    .find(|e| lghub_slug_matches_device_name(&e.name, &dev.name))
                    .or_else(|| {
                        if razer_mirror.len() == 1 {
                            razer_mirror.first()
                        } else {
                            None
                        }
                    });
                if let Some(syn) = matched {
                    dev.battery_percent = syn.battery_percent;
                    dev.is_low = !dev.is_charging && dev.battery_percent <= low_threshold;
                    dev.transport = "Synapse / 2.4GHz".to_string();
                }
            }

            // Avoid duplicating a Bluetooth device already detected via CfgMgr32
            let already_named = by_id
                .values()
                .any(|existing| existing.name.eq_ignore_ascii_case(&dev.name));
            if !already_named {
                by_id.insert(dev.id.clone(), dev);
            }
        }

        // 3. Standalone Razer Synapse 3/4 devices (e.g., Razer Kraken V4 / V4 Pro / BlackShark V2 Pro
        //    which use 64-byte vendor HID instead of 90-byte OpenRazer reports) — gated by physical
        //    VID 0x1532 USB/HID presence so disconnected devices never appear as ghosts!
        if !connected_razer_names.is_empty() && !razer_mirror.is_empty() {
            for syn in &razer_mirror {
                let resolved_name = if syn.name == "Razer Wireless Device"
                    && connected_razer_names.len() == 1
                {
                    connected_razer_names[0].clone()
                } else {
                    syn.name.clone()
                };
                let already_present = by_id.values().any(|existing| {
                    existing.name.eq_ignore_ascii_case(&resolved_name)
                        || lghub_slug_matches_device_name(&syn.name, &existing.name)
                });
                if !already_present {
                    let id = format!(
                        "synapse:{}",
                        resolved_name
                            .chars()
                            .filter(|c| c.is_ascii_alphanumeric())
                            .map(|c| c.to_ascii_lowercase())
                            .collect::<String>()
                    );
                    let category = categorize_device_name(&resolved_name);
                    by_id.insert(
                        id.clone(),
                        WirelessBatteryDevice {
                            id,
                            name: resolved_name,
                            category,
                            transport: "Razer Synapse".to_string(),
                            battery_percent: syn.battery_percent,
                            is_charging: syn.is_charging,
                            is_low: !syn.is_charging && syn.battery_percent <= low_threshold,
                        },
                    );
                }
            }
        }

        // 4. Standalone Logitech G HUB fallback for newer Lightspeed models not exposed on 0xFF00/0xFF43
        //    (strictly gated by physical VID 0x046D presence AND fresh <=180s G HUB timestamp)
        if has_connected_logi && !lghub_mirror.is_empty() {
            for ghub in lghub_mirror.values() {
                let is_fresh = parse_iso8601_utc_epoch(&ghub.time)
                    .map(|ts| now_secs.saturating_sub(ts) <= 180)
                    .unwrap_or(false);
                if !is_fresh {
                    continue;
                }
                let already_present = by_id
                    .values()
                    .any(|existing| lghub_slug_matches_device_name(&ghub.slug, &existing.name));
                if !already_present {
                    let id = format!("lghub:{}", ghub.slug);
                    let category = categorize_device_name(&ghub.slug);
                    by_id.insert(
                        id.clone(),
                        WirelessBatteryDevice {
                            id,
                            name: format!("Logitech {}", ghub.slug),
                            category,
                            transport: "G HUB".to_string(),
                            battery_percent: ghub.battery_percent,
                            is_charging: ghub.is_charging,
                            is_low: !ghub.is_charging && ghub.battery_percent <= low_threshold,
                        },
                    );
                }
            }
        }

        let mut list: Vec<WirelessBatteryDevice> = by_id.into_values().collect();
        list.sort_by(|a, b| {
            a.battery_percent
                .cmp(&b.battery_percent)
                .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
        });
        list
    }

    #[cfg(not(windows))]
    {
        let _ = low_threshold;
        Vec::new()
    }
}

#[cfg(windows)]
mod win_collect {
    use super::*;
    use std::ffi::c_void;
    use std::ptr;

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct Guid {
        data1: u32,
        data2: u16,
        data3: u16,
        data4: [u8; 8],
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct DevPropKey {
        fmtid: Guid,
        pid: u32,
    }

    const DEVPKEY_BLUETOOTH_BATTERY: DevPropKey = DevPropKey {
        fmtid: Guid {
            data1: 0x104EA319,
            data2: 0x6EE2,
            data3: 0x4701,
            data4: [0xBD, 0x47, 0x8D, 0xDB, 0xF4, 0x25, 0xBB, 0xE5],
        },
        pid: 2,
    };

    const DEVPKEY_DEVICE_FRIENDLY_NAME: DevPropKey = DevPropKey {
        fmtid: Guid {
            data1: 0xA45C254E,
            data2: 0xDF1C,
            data3: 0x4EFD,
            data4: [0x80, 0x20, 0x67, 0xD1, 0x46, 0xA8, 0x50, 0xE0],
        },
        pid: 14,
    };

    const DEVPKEY_DEVICE_DESC: DevPropKey = DevPropKey {
        fmtid: Guid {
            data1: 0xA45C254E,
            data2: 0xDF1C,
            data3: 0x4EFD,
            data4: [0x80, 0x20, 0x67, 0xD1, 0x46, 0xA8, 0x50, 0xE0],
        },
        pid: 2,
    };

    const DEVPKEY_DEVICE_CONTAINER_ID: DevPropKey = DevPropKey {
        fmtid: Guid {
            data1: 0x8C7ED206,
            data2: 0x3F8A,
            data3: 0x4827,
            data4: [0xB3, 0xAB, 0xAE, 0x9E, 0x1F, 0xAE, 0xFC, 0x6C],
        },
        pid: 2,
    };

    const DEVPKEY_DEVICE_IS_CONNECTED: DevPropKey = DevPropKey {
        fmtid: Guid {
            data1: 0x83DA6326,
            data2: 0x97A6,
            data3: 0x4088,
            data4: [0x94, 0x53, 0xA1, 0x92, 0x3F, 0x57, 0x3B, 0x29],
        },
        pid: 15,
    };

    const CR_SUCCESS: u32 = 0;
    const CM_GETIDLIST_FILTER_PRESENT: u32 = 0x0000_0100;
    const DEVPROP_TYPE_BYTE: u32 = 0x0000_0003;
    const DEVPROP_TYPE_UINT32: u32 = 0x0000_0007;
    const DEVPROP_TYPE_GUID: u32 = 0x0000_000D;
    const DEVPROP_TYPE_BOOLEAN: u32 = 0x0000_0011;
    const DEVPROP_TYPE_STRING: u32 = 0x0000_0012;

    type CmGetDeviceIdListSizeW =
        unsafe extern "system" fn(*mut u32, *const u16, u32) -> u32;
    type CmGetDeviceIdListW =
        unsafe extern "system" fn(*const u16, *mut u16, u32, u32) -> u32;
    type CmLocateDevNodeW = unsafe extern "system" fn(*mut u32, *const u16, u32) -> u32;
    type CmGetDevNodePropertyW = unsafe extern "system" fn(
        u32,
        *const DevPropKey,
        *mut u32,
        *mut u8,
        *mut u32,
        u32,
    ) -> u32;

    fn read_devnode_string(
        get_prop: CmGetDevNodePropertyW,
        dev_inst: u32,
        key: &DevPropKey,
    ) -> Option<String> {
        unsafe {
            let mut prop_type = 0u32;
            let mut buf = vec![0u8; 512];
            let mut buf_len = buf.len() as u32;
            let res = get_prop(
                dev_inst,
                key,
                &mut prop_type,
                buf.as_mut_ptr(),
                &mut buf_len,
                0,
            );
            if res != CR_SUCCESS || prop_type != DEVPROP_TYPE_STRING || buf_len < 2 {
                return None;
            }
            let u16_len = (buf_len as usize) / 2;
            let wide: Vec<u16> = buf[..u16_len * 2]
                .chunks_exact(2)
                .map(|c| u16::from_le_bytes([c[0], c[1]]))
                .take_while(|&v| v != 0)
                .collect();
            let s = String::from_utf16_lossy(&wide).trim().to_string();
            if s.is_empty() {
                None
            } else {
                Some(s)
            }
        }
    }

    fn read_devnode_container_id(
        get_prop: CmGetDevNodePropertyW,
        dev_inst: u32,
    ) -> Option<String> {
        unsafe {
            let mut prop_type = 0u32;
            let mut buf = [0u8; 16];
            let mut buf_len = buf.len() as u32;
            let res = get_prop(
                dev_inst,
                &DEVPKEY_DEVICE_CONTAINER_ID,
                &mut prop_type,
                buf.as_mut_ptr(),
                &mut buf_len,
                0,
            );
            if res != CR_SUCCESS || prop_type != DEVPROP_TYPE_GUID || buf_len != 16 {
                return None;
            }
            let mut hex = String::with_capacity(32);
            for b in buf {
                hex.push_str(&format!("{:02x}", b));
            }
            Some(hex)
        }
    }

    /// 1. Native Bluetooth & BLE battery collector via `cfgmgr32.dll`.
    pub fn collect_bluetooth_devices(low_threshold: u8) -> Vec<WirelessBatteryDevice> {
        let Ok(lib) = (unsafe { libloading::Library::new("cfgmgr32.dll") }) else {
            return Vec::new();
        };

        unsafe {
            let Ok(get_list_size) = lib.get::<CmGetDeviceIdListSizeW>(b"CM_Get_Device_ID_List_SizeW\0") else {
                return Vec::new();
            };
            let Ok(get_list) = lib.get::<CmGetDeviceIdListW>(b"CM_Get_Device_ID_ListW\0") else {
                return Vec::new();
            };
            let Ok(locate_node) = lib.get::<CmLocateDevNodeW>(b"CM_Locate_DevNodeW\0") else {
                return Vec::new();
            };
            let Ok(get_prop) = lib.get::<CmGetDevNodePropertyW>(b"CM_Get_DevNode_PropertyW\0") else {
                return Vec::new();
            };

            let mut list_len = 0u32;
            if get_list_size(&mut list_len, ptr::null(), CM_GETIDLIST_FILTER_PRESENT) != CR_SUCCESS
                || list_len == 0
            {
                return Vec::new();
            }

            let mut buf = vec![0u16; list_len as usize];
            if get_list(ptr::null(), buf.as_mut_ptr(), list_len, CM_GETIDLIST_FILTER_PRESENT)
                != CR_SUCCESS
            {
                return Vec::new();
            }

            let mut results: HashMap<String, WirelessBatteryDevice> = HashMap::new();
            let mut start = 0usize;
            while start < buf.len() {
                if buf[start] == 0 {
                    break;
                }
                let mut end = start;
                while end < buf.len() && buf[end] != 0 {
                    end += 1;
                }
                let instance_id = String::from_utf16_lossy(&buf[start..end]);
                let upper = instance_id.to_ascii_uppercase();

                let is_bt_candidate = upper.starts_with("BTHENUM\\")
                    || upper.starts_with("BTHLE\\")
                    || upper.starts_with("BTHLEDEVICE\\")
                    || upper.contains("BTHENUM")
                    || upper.contains("{00001812");

                if is_bt_candidate {
                    let mut wide_z = buf[start..end].to_vec();
                    wide_z.push(0);
                    let mut dev_inst = 0u32;
                    if locate_node(&mut dev_inst, wide_z.as_ptr(), 0) == CR_SUCCESS {
                        // Skip offline/disconnected Bluetooth ghost devices that retain cached battery %
                        let mut conn_type = 0u32;
                        let mut conn_val = [0u8; 4];
                        let mut conn_len = conn_val.len() as u32;
                        if get_prop(
                            dev_inst,
                            &DEVPKEY_DEVICE_IS_CONNECTED,
                            &mut conn_type,
                            conn_val.as_mut_ptr(),
                            &mut conn_len,
                            0,
                        ) == CR_SUCCESS
                            && conn_type == DEVPROP_TYPE_BOOLEAN
                            && conn_len >= 1
                            && conn_val[0] == 0
                        {
                            start = end + 1;
                            continue;
                        }

                        let mut prop_type = 0u32;
                        let mut bat_buf = [0u8; 8];
                        let mut bat_len = bat_buf.len() as u32;
                        if get_prop(
                            dev_inst,
                            &DEVPKEY_BLUETOOTH_BATTERY,
                            &mut prop_type,
                            bat_buf.as_mut_ptr(),
                            &mut bat_len,
                            0,
                        ) == CR_SUCCESS
                        {
                            let pct_opt = if prop_type == DEVPROP_TYPE_BYTE && bat_len >= 1 {
                                Some(bat_buf[0])
                            } else if prop_type == DEVPROP_TYPE_UINT32 && bat_len >= 4 {
                                let v = u32::from_le_bytes([
                                    bat_buf[0], bat_buf[1], bat_buf[2], bat_buf[3],
                                ]);
                                if v <= 100 {
                                    Some(v as u8)
                                } else {
                                    None
                                }
                            } else {
                                None
                            };

                            if let Some(pct) = pct_opt.filter(|&p| p <= 100) {
                                let raw_name = read_devnode_string(*get_prop, dev_inst, &DEVPKEY_DEVICE_FRIENDLY_NAME)
                                    .or_else(|| read_devnode_string(*get_prop, dev_inst, &DEVPKEY_DEVICE_DESC))
                                    .unwrap_or_else(|| "Bluetooth Device".to_string());
                                let name = clean_bluetooth_name(&raw_name);
                                let container_key = read_devnode_container_id(*get_prop, dev_inst)
                                    .unwrap_or_else(|| name.to_lowercase());
                                let dev_id = format!("bt:{}", container_key);
                                let category = categorize_device_name(&name);
                                let transport = if upper.contains("BTHLE") || upper.contains("{00001812") {
                                    "Bluetooth LE".to_string()
                                } else {
                                    "Bluetooth".to_string()
                                };

                                // Prefer cleaner / more descriptive names if multiple nodes share ContainerId
                                let should_insert = match results.get(&dev_id) {
                                    None => true,
                                    Some(existing) => {
                                        existing.name == "Bluetooth Device"
                                            || (name.len() > existing.name.len()
                                                && !name.to_lowercase().contains("service"))
                                    }
                                };
                                if should_insert {
                                    results.insert(
                                        dev_id.clone(),
                                        WirelessBatteryDevice {
                                            id: dev_id,
                                            name,
                                            category,
                                            transport,
                                            battery_percent: pct,
                                            is_charging: false,
                                            is_low: pct <= low_threshold,
                                        },
                                    );
                                }
                            }
                        }
                    }
                }
                start = end + 1;
            }

            results.into_values().collect()
        }
    }

    // ------------------------------------------------------------------------
    // 2. XInput Wireless Controller Collector (`xinput1_4.dll` / `xinput1_3.dll`)
    // ------------------------------------------------------------------------

    #[repr(C)]
    #[derive(Default)]
    struct XInputBatteryInformation {
        battery_type: u8,
        battery_level: u8,
    }

    type XInputGetBatteryInformationFn =
        unsafe extern "system" fn(u32, u8, *mut XInputBatteryInformation) -> u32;

    const BATTERY_DEVTYPE_GAMEPAD: u8 = 0x00;
    const BATTERY_TYPE_ALKALINE: u8 = 0x02;
    const BATTERY_TYPE_NIMH: u8 = 0x03;

    pub fn collect_xinput_devices(low_threshold: u8) -> Vec<WirelessBatteryDevice> {
        let lib = unsafe {
            libloading::Library::new("xinput1_4.dll")
                .or_else(|_| libloading::Library::new("xinput1_3.dll"))
        };
        let Ok(lib) = lib else {
            return Vec::new();
        };

        unsafe {
            let Ok(get_bat) =
                lib.get::<XInputGetBatteryInformationFn>(b"XInputGetBatteryInformation\0")
            else {
                return Vec::new();
            };

            let mut out = Vec::new();
            for slot in 0..4u32 {
                let mut info = XInputBatteryInformation::default();
                if get_bat(slot, BATTERY_DEVTYPE_GAMEPAD, &mut info) == 0
                    && (info.battery_type == BATTERY_TYPE_ALKALINE
                        || info.battery_type == BATTERY_TYPE_NIMH)
                {
                    let pct = match info.battery_level {
                        0 => 10,
                        1 => 30,
                        2 => 65,
                        _ => 100,
                    };
                    out.push(WirelessBatteryDevice {
                        id: format!("xinput:{}", slot),
                        name: format!("Xbox Wireless Controller #{}", slot + 1),
                        category: "Controller".to_string(),
                        transport: "XInput".to_string(),
                        battery_percent: pct,
                        is_charging: false,
                        is_low: pct <= low_threshold,
                    });
                }
            }
            out
        }
    }

    // ------------------------------------------------------------------------
    // 3. 2.4GHz Gaming Peripherals & HID Battery Collector (Logitech HID++ 2.0,
    //    Sony DualSense/DS4, Standard HID Battery Strength)
    // ------------------------------------------------------------------------

    #[repr(C)]
    struct SpDeviceInterfaceData {
        cb_size: u32,
        interface_class_guid: Guid,
        flags: u32,
        reserved: usize,
    }

    #[repr(C)]
    #[derive(Default)]
    struct HiddAttributes {
        size: u32,
        vendor_id: u16,
        product_id: u16,
        version_number: u16,
    }

    #[repr(C)]
    #[derive(Default)]
    struct HidpCaps {
        usage: u16,
        usage_page: u16,
        input_report_byte_length: u16,
        output_report_byte_length: u16,
        feature_report_byte_length: u16,
        reserved: [u16; 17],
        number_link_collection_nodes: u16,
        number_input_button_caps: u16,
        number_input_value_caps: u16,
        number_input_data_indices: u16,
        number_output_button_caps: u16,
        number_output_value_caps: u16,
        number_output_data_indices: u16,
        number_feature_button_caps: u16,
        number_feature_value_caps: u16,
        number_feature_data_indices: u16,
    }

    #[repr(C)]
    struct Overlapped {
        internal: usize,
        internal_high: usize,
        offset: u32,
        offset_high: u32,
        h_event: *mut c_void,
    }

    const DIGCF_PRESENT: u32 = 0x0000_0002;
    const DIGCF_DEVICEINTERFACE: u32 = 0x0000_0010;
    const GENERIC_READ: u32 = 0x8000_0000;
    const GENERIC_WRITE: u32 = 0x4000_0000;
    const FILE_SHARE_READ: u32 = 0x0000_0001;
    const FILE_SHARE_WRITE: u32 = 0x0000_0002;
    const OPEN_EXISTING: u32 = 3;
    const FILE_FLAG_OVERLAPPED: u32 = 0x4000_0000;
    const INVALID_HANDLE_VALUE: isize = -1;
    const WAIT_OBJECT_0: u32 = 0;

    type HidDGetHidGuidFn = unsafe extern "system" fn(*mut Guid);
    type HidDGetAttributesFn = unsafe extern "system" fn(*mut c_void, *mut HiddAttributes) -> u8;
    type HidDGetProductStringFn = unsafe extern "system" fn(*mut c_void, *mut u16, u32) -> u8;
    type HidDGetPreparsedDataFn = unsafe extern "system" fn(*mut c_void, *mut *mut c_void) -> u8;
    type HidDFreePreparsedDataFn = unsafe extern "system" fn(*mut c_void) -> u8;
    type HidDSetFeatureFn = unsafe extern "system" fn(*mut c_void, *const u8, u32) -> u8;
    type HidDGetFeatureFn = unsafe extern "system" fn(*mut c_void, *mut u8, u32) -> u8;
    type HidPGetCapsFn = unsafe extern "system" fn(*mut c_void, *mut HidpCaps) -> i32;

    type SetupDiGetClassDevsWFn =
        unsafe extern "system" fn(*const Guid, *const u16, *mut c_void, u32) -> isize;
    type SetupDiEnumDeviceInterfacesFn = unsafe extern "system" fn(
        isize,
        *mut c_void,
        *const Guid,
        u32,
        *mut SpDeviceInterfaceData,
    ) -> i32;
    type SetupDiGetDeviceInterfaceDetailWFn = unsafe extern "system" fn(
        isize,
        *mut SpDeviceInterfaceData,
        *mut u8,
        u32,
        *mut u32,
        *mut c_void,
    ) -> i32;
    type SetupDiDestroyDeviceInfoListFn = unsafe extern "system" fn(isize) -> i32;

    extern "system" {
        fn CreateFileW(
            lpFileName: *const u16,
            dwDesiredAccess: u32,
            dwShareMode: u32,
            lpSecurityAttributes: *mut c_void,
            dwCreationDisposition: u32,
            dwFlagsAndAttributes: u32,
            hTemplateFile: *mut c_void,
        ) -> isize;
        fn ReadFile(
            hFile: *mut c_void,
            lpBuffer: *mut u8,
            nNumberOfBytesToRead: u32,
            lpNumberOfBytesRead: *mut u32,
            lpOverlapped: *mut Overlapped,
        ) -> i32;
        fn WriteFile(
            hFile: *mut c_void,
            lpBuffer: *const u8,
            nNumberOfBytesToWrite: u32,
            lpNumberOfBytesWritten: *mut u32,
            lpOverlapped: *mut Overlapped,
        ) -> i32;
        fn CreateEventW(
            lpEventAttributes: *mut c_void,
            bManualReset: i32,
            bInitialState: i32,
            lpName: *const u16,
        ) -> *mut c_void;
        fn WaitForSingleObject(hHandle: *mut c_void, dwMilliseconds: u32) -> u32;
        fn GetOverlappedResult(
            hFile: *mut c_void,
            lpOverlapped: *mut Overlapped,
            lpNumberOfBytesTransferred: *mut u32,
            bWait: i32,
        ) -> i32;
        fn CancelIoEx(hFile: *mut c_void, lpOverlapped: *mut Overlapped) -> i32;
    }

    struct ScopedHandle(*mut c_void);
    impl Drop for ScopedHandle {
        fn drop(&mut self) {
            if !self.0.is_null() && self.0 as isize != INVALID_HANDLE_VALUE {
                unsafe {
                    let _ = windows::Win32::Foundation::CloseHandle(
                        windows::Win32::Foundation::HANDLE(self.0),
                    );
                }
            }
        }
    }

    unsafe fn open_hid(path_wide: &[u16], access: u32, overlapped: bool) -> Option<ScopedHandle> {
        let flags = if overlapped { FILE_FLAG_OVERLAPPED } else { 0 };
        let h = CreateFileW(
            path_wide.as_ptr(),
            access,
            FILE_SHARE_READ | FILE_SHARE_WRITE,
            ptr::null_mut(),
            OPEN_EXISTING,
            flags,
            ptr::null_mut(),
        );
        if h == INVALID_HANDLE_VALUE || h == 0 {
            None
        } else {
            Some(ScopedHandle(h as *mut c_void))
        }
    }

    unsafe fn overlapped_write(handle: *mut c_void, data: &[u8], timeout_ms: u32) -> bool {
        let ev = CreateEventW(ptr::null_mut(), 1, 0, ptr::null());
        if ev.is_null() {
            return false;
        }
        let _ev_guard = ScopedHandle(ev);
        let mut ov = Overlapped {
            internal: 0,
            internal_high: 0,
            offset: 0,
            offset_high: 0,
            h_event: ev,
        };
        let mut written = 0u32;
        let ok = WriteFile(
            handle,
            data.as_ptr(),
            data.len() as u32,
            &mut written,
            &mut ov,
        );
        if ok != 0 {
            return true;
        }
        if WaitForSingleObject(ev, timeout_ms) == WAIT_OBJECT_0 {
            let mut transferred = 0u32;
            GetOverlappedResult(handle, &mut ov, &mut transferred, 0) != 0
        } else {
            CancelIoEx(handle, &mut ov);
            false
        }
    }

    unsafe fn overlapped_read(handle: *mut c_void, buf: &mut [u8], timeout_ms: u32) -> Option<usize> {
        let ev = CreateEventW(ptr::null_mut(), 1, 0, ptr::null());
        if ev.is_null() {
            return None;
        }
        let _ev_guard = ScopedHandle(ev);
        let mut ov = Overlapped {
            internal: 0,
            internal_high: 0,
            offset: 0,
            offset_high: 0,
            h_event: ev,
        };
        let mut read_bytes = 0u32;
        let ok = ReadFile(
            handle,
            buf.as_mut_ptr(),
            buf.len() as u32,
            &mut read_bytes,
            &mut ov,
        );
        if ok != 0 {
            return Some(read_bytes as usize);
        }
        if WaitForSingleObject(ev, timeout_ms) == WAIT_OBJECT_0 {
            let mut transferred = 0u32;
            if GetOverlappedResult(handle, &mut ov, &mut transferred, 0) != 0 {
                return Some(transferred as usize);
            }
        } else {
            CancelIoEx(handle, &mut ov);
        }
        None
    }

    /// Sends a Logitech HID++ 2.0 request and waits briefly for the matching reply.
    unsafe fn hidpp_exchange(
        handle: *mut c_void,
        report_id: u8,
        report_len: usize,
        dev_idx: u8,
        feat_idx: u8,
        func_id: u8,
        params: &[u8],
    ) -> Option<Vec<u8>> {
        let sw_id: u8 = 0x0A;
        let mut out = vec![0u8; report_len];
        out[0] = report_id;
        out[1] = dev_idx;
        out[2] = feat_idx;
        out[3] = ((func_id & 0x0F) << 4) | sw_id;
        for (i, &b) in params.iter().enumerate() {
            if 4 + i < out.len() {
                out[4 + i] = b;
            }
        }

        if !overlapped_write(handle, &out, 80) {
            return None;
        }

        let mut in_buf = vec![0u8; report_len.max(20)];
        for _ in 0..4 {
            let n = overlapped_read(handle, &mut in_buf, 80)?;
            if n < 7 {
                continue;
            }
            // HID++ error reply
            if in_buf[1] == dev_idx && (in_buf[2] == 0x8F || in_buf[2] == 0xFF) {
                return None;
            }
            if in_buf[1] == dev_idx && in_buf[2] == feat_idx && (in_buf[3] & 0x0F) == sw_id {
                return Some(in_buf[..n].to_vec());
            }
        }
        None
    }

    #[allow(clippy::too_many_arguments)]
    unsafe fn query_logitech_hidpp_slot(
        handle: *mut c_void,
        report_id: u8,
        report_len: usize,
        dev_idx: u8,
        fallback_name: &str,
        vid: u16,
        pid: u16,
        low_threshold: u8,
    ) -> Option<WirelessBatteryDevice> {
        // 1. Try Unified Battery (0x1004)
        let mut battery: Option<(u8, bool)> = None;
        if let Some(resp) = hidpp_exchange(handle, report_id, report_len, dev_idx, 0x00, 0x00, &[0x10, 0x04]) {
            let feat_idx = resp[4];
            if feat_idx != 0 {
                if let Some(bat_resp) =
                    hidpp_exchange(handle, report_id, report_len, dev_idx, feat_idx, 0x01, &[])
                {
                    battery = parse_hidpp_unified_battery(&bat_resp[4..]);
                }
            }
        }

        // 2. Fallback to Battery Status (0x1000)
        if battery.is_none() {
            if let Some(resp) =
                hidpp_exchange(handle, report_id, report_len, dev_idx, 0x00, 0x00, &[0x10, 0x00])
            {
                let feat_idx = resp[4];
                if feat_idx != 0 {
                    if let Some(bat_resp) =
                        hidpp_exchange(handle, report_id, report_len, dev_idx, feat_idx, 0x00, &[])
                    {
                        battery = parse_hidpp_battery_status(&bat_resp[4..]);
                    }
                }
            }
        }

        // 3. Fallback to Battery Voltage (0x1001)
        if battery.is_none() {
            if let Some(resp) =
                hidpp_exchange(handle, report_id, report_len, dev_idx, 0x00, 0x00, &[0x10, 0x01])
            {
                let feat_idx = resp[4];
                if feat_idx != 0 {
                    if let Some(bat_resp) =
                        hidpp_exchange(handle, report_id, report_len, dev_idx, feat_idx, 0x00, &[])
                    {
                        battery = parse_hidpp_voltage_battery(&bat_resp[4..]);
                    }
                }
            }
        }

        // 4. Fallback to ADC Measurement (0x1F20 — Logitech PRO X Wireless, G733, G535, G935)
        if battery.is_none() {
            if let Some(resp) =
                hidpp_exchange(handle, report_id, report_len, dev_idx, 0x00, 0x00, &[0x1F, 0x20])
            {
                let feat_idx = resp[4];
                if feat_idx != 0 {
                    if let Some(bat_resp) =
                        hidpp_exchange(handle, report_id, report_len, dev_idx, feat_idx, 0x00, &[])
                    {
                        battery = parse_hidpp_adc_battery(&bat_resp[4..]);
                    }
                }
            }
        }

        let (pct, is_charging) = battery?;

        // Try to read real device name via HID++ 0x0005 (GetDeviceNameType)
        let mut device_name = fallback_name.to_string();
        if let Some(resp) =
            hidpp_exchange(handle, report_id, report_len, dev_idx, 0x00, 0x00, &[0x00, 0x05])
        {
            let name_feat = resp[4];
            if name_feat != 0 {
                if let Some(len_resp) =
                    hidpp_exchange(handle, report_id, report_len, dev_idx, name_feat, 0x00, &[])
                {
                    let total_len = (len_resp[4] as usize).min(48);
                    if total_len > 0 {
                        let mut name_bytes = Vec::with_capacity(total_len);
                        let mut offset = 0usize;
                        while offset < total_len {
                            if let Some(chunk) = hidpp_exchange(
                                handle,
                                report_id,
                                report_len,
                                dev_idx,
                                name_feat,
                                0x01,
                                &[offset as u8],
                            ) {
                                let avail = chunk.len().saturating_sub(4);
                                let take = (total_len - offset).min(avail);
                                if take == 0 {
                                    break;
                                }
                                name_bytes.extend_from_slice(&chunk[4..4 + take]);
                                offset += take;
                            } else {
                                break;
                            }
                        }
                        let parsed = String::from_utf8_lossy(&name_bytes)
                            .trim_matches('\0')
                            .trim()
                            .to_string();
                        if parsed.len() >= 2 {
                            device_name = parsed;
                        }
                    }
                }
            }
        }

        let category = categorize_device_name(&device_name);
        Some(WirelessBatteryDevice {
            id: format!("hidpp:{:04x}:{:04x}:{}", vid, pid, dev_idx),
            name: device_name,
            category,
            transport: "2.4GHz HID".to_string(),
            battery_percent: pct,
            is_charging,
            is_low: !is_charging && pct <= low_threshold,
        })
    }

    pub fn collect_hid_wireless_devices(
        low_threshold: u8,
    ) -> (Vec<WirelessBatteryDevice>, Vec<String>, bool) {
        let Ok(hid_lib) = (unsafe { libloading::Library::new("hid.dll") }) else {
            return (Vec::new(), Vec::new(), false);
        };
        let Ok(setup_lib) = (unsafe { libloading::Library::new("setupapi.dll") }) else {
            return (Vec::new(), Vec::new(), false);
        };

        unsafe {
            let Ok(get_hid_guid) = hid_lib.get::<HidDGetHidGuidFn>(b"HidD_GetHidGuid\0") else {
                return (Vec::new(), Vec::new(), false);
            };
            let Ok(get_attrs) = hid_lib.get::<HidDGetAttributesFn>(b"HidD_GetAttributes\0") else {
                return (Vec::new(), Vec::new(), false);
            };
            let Ok(get_product) =
                hid_lib.get::<HidDGetProductStringFn>(b"HidD_GetProductString\0")
            else {
                return (Vec::new(), Vec::new(), false);
            };
            let Ok(get_preparsed) =
                hid_lib.get::<HidDGetPreparsedDataFn>(b"HidD_GetPreparsedData\0")
            else {
                return (Vec::new(), Vec::new(), false);
            };
            let Ok(free_preparsed) =
                hid_lib.get::<HidDFreePreparsedDataFn>(b"HidD_FreePreparsedData\0")
            else {
                return (Vec::new(), Vec::new(), false);
            };
            let set_feature = hid_lib.get::<HidDSetFeatureFn>(b"HidD_SetFeature\0").ok();
            let get_feature = hid_lib.get::<HidDGetFeatureFn>(b"HidD_GetFeature\0").ok();
            let Ok(get_caps) = hid_lib.get::<HidPGetCapsFn>(b"HidP_GetCaps\0") else {
                return (Vec::new(), Vec::new(), false);
            };

            let Ok(get_class_devs) =
                setup_lib.get::<SetupDiGetClassDevsWFn>(b"SetupDiGetClassDevsW\0")
            else {
                return (Vec::new(), Vec::new(), false);
            };
            let Ok(enum_ifaces) =
                setup_lib.get::<SetupDiEnumDeviceInterfacesFn>(b"SetupDiEnumDeviceInterfaces\0")
            else {
                return (Vec::new(), Vec::new(), false);
            };
            let Ok(get_detail) = setup_lib
                .get::<SetupDiGetDeviceInterfaceDetailWFn>(b"SetupDiGetDeviceInterfaceDetailW\0")
            else {
                return (Vec::new(), Vec::new(), false);
            };
            let Ok(destroy_list) =
                setup_lib.get::<SetupDiDestroyDeviceInfoListFn>(b"SetupDiDestroyDeviceInfoList\0")
            else {
                return (Vec::new(), Vec::new(), false);
            };

            let mut hid_guid = Guid {
                data1: 0,
                data2: 0,
                data3: 0,
                data4: [0; 8],
            };
            get_hid_guid(&mut hid_guid);

            let dev_info = get_class_devs(
                &hid_guid,
                ptr::null(),
                ptr::null_mut(),
                DIGCF_PRESENT | DIGCF_DEVICEINTERFACE,
            );
            if dev_info == INVALID_HANDLE_VALUE || dev_info == 0 {
                return (Vec::new(), Vec::new(), false);
            }

            let mut results: HashMap<String, WirelessBatteryDevice> = HashMap::new();
            let mut connected_razer_names: Vec<String> = Vec::new();
            let mut has_connected_logi = false;
            let mut visited_logi_receivers = std::collections::HashSet::<(u16, u16, u16)>::new();
            let mut visited_vendor_pids = std::collections::HashSet::<(u16, u16)>::new();
            let mut idx = 0u32;

            loop {
                let mut iface_data = SpDeviceInterfaceData {
                    cb_size: std::mem::size_of::<SpDeviceInterfaceData>() as u32,
                    interface_class_guid: hid_guid,
                    flags: 0,
                    reserved: 0,
                };
                if enum_ifaces(dev_info, ptr::null_mut(), &hid_guid, idx, &mut iface_data) == 0 {
                    break;
                }
                idx += 1;

                let mut req_size = 0u32;
                get_detail(
                    dev_info,
                    &mut iface_data,
                    ptr::null_mut(),
                    0,
                    &mut req_size,
                    ptr::null_mut(),
                );
                if !(8..=4096).contains(&req_size) {
                    continue;
                }

                let mut detail_buf = vec![0u8; req_size as usize];
                // On 64-bit Windows, sizeof(SP_DEVICE_INTERFACE_DETAIL_DATA_W) is 8; on 32-bit it is 6.
                let cb_size_detail: u32 = if cfg!(target_pointer_width = "64") { 8 } else { 6 };
                detail_buf[0..4].copy_from_slice(&cb_size_detail.to_le_bytes());

                if get_detail(
                    dev_info,
                    &mut iface_data,
                    detail_buf.as_mut_ptr(),
                    req_size,
                    ptr::null_mut(),
                    ptr::null_mut(),
                ) == 0
                {
                    continue;
                }

                let path_bytes = &detail_buf[4..];
                let path_wide: Vec<u16> = path_bytes
                    .chunks_exact(2)
                    .map(|c| u16::from_le_bytes([c[0], c[1]]))
                    .take_while(|&v| v != 0)
                    .chain(std::iter::once(0))
                    .collect();

                // Open with access=0 first (zero interference with drivers/anti-cheats)
                let Some(query_handle) = open_hid(&path_wide, 0, false) else {
                    continue;
                };

                let mut attrs = HiddAttributes {
                    size: std::mem::size_of::<HiddAttributes>() as u32,
                    ..Default::default()
                };
                if get_attrs(query_handle.0, &mut attrs) == 0 {
                    continue;
                }

                let mut preparsed = ptr::null_mut();
                if get_preparsed(query_handle.0, &mut preparsed) == 0 || preparsed.is_null() {
                    continue;
                }
                let mut caps = HidpCaps::default();
                let caps_ok = get_caps(preparsed, &mut caps) >= 0;
                free_preparsed(preparsed);
                if !caps_ok {
                    continue;
                }

                let mut prod_buf = [0u16; 128];
                let prod_name = if get_product(
                    query_handle.0,
                    prod_buf.as_mut_ptr(),
                    (prod_buf.len() * 2) as u32,
                ) != 0
                {
                    let end = prod_buf.iter().position(|&c| c == 0).unwrap_or(prod_buf.len());
                    String::from_utf16_lossy(&prod_buf[..end]).trim().to_string()
                } else {
                    String::new()
                };

                drop(query_handle);

                if attrs.vendor_id == 0x046D {
                    has_connected_logi = true;
                } else if attrs.vendor_id == 0x1532 {
                    let rname = if prod_name.is_empty() {
                        "Razer Wireless Device".to_string()
                    } else {
                        prod_name.clone()
                    };
                    if !connected_razer_names
                        .iter()
                        .any(|n| n.eq_ignore_ascii_case(&rname))
                    {
                        connected_razer_names.push(rname);
                    }
                }

                // A) Logitech HID++ 2.0 (VID 0x046D, UsagePage 0xFF00 or 0xFF43 headsets, Long/Short report)
                if attrs.vendor_id == 0x046D
                    && (caps.usage_page == 0xFF00 || caps.usage_page == 0xFF43)
                    && (caps.output_report_byte_length == 20 || caps.output_report_byte_length == 7)
                    && visited_logi_receivers.insert((
                        attrs.vendor_id,
                        attrs.product_id,
                        caps.usage_page,
                    ))
                    && !is_cached_non_battery_hid((
                        attrs.vendor_id,
                        attrs.product_id,
                        caps.usage_page,
                    ))
                {
                    let report_id = if caps.output_report_byte_length >= 20 {
                        0x11
                    } else {
                        0x10
                    };
                    let report_len = caps.output_report_byte_length as usize;
                    let mut found_any_on_iface = false;
                    if let Some(rw) = open_hid(&path_wide, GENERIC_READ | GENERIC_WRITE, true) {
                        let fallback = if prod_name.is_empty() {
                            "Logitech Wireless Device".to_string()
                        } else {
                            prod_name.clone()
                        };
                        // Try direct device (0xFF) first, then receiver slots 1..=6
                        let mut found_direct = false;
                        if let Some(dev) = query_logitech_hidpp_slot(
                            rw.0,
                            report_id,
                            report_len,
                            0xFF,
                            &fallback,
                            attrs.vendor_id,
                            attrs.product_id,
                            low_threshold,
                        ) {
                            results.insert(dev.id.clone(), dev);
                            found_direct = true;
                            found_any_on_iface = true;
                        }
                        if !found_direct {
                            for slot in 1..=6u8 {
                                if let Some(dev) = query_logitech_hidpp_slot(
                                    rw.0,
                                    report_id,
                                    report_len,
                                    slot,
                                    &fallback,
                                    attrs.vendor_id,
                                    attrs.product_id,
                                    low_threshold,
                                ) {
                                    results.insert(dev.id.clone(), dev);
                                    found_any_on_iface = true;
                                }
                            }
                        }
                    }
                    if !found_any_on_iface {
                        mark_non_battery_hid((
                            attrs.vendor_id,
                            attrs.product_id,
                            caps.usage_page,
                        ));
                    }
                }

                // B) Sony DualSense (0x0CE6, 0x0DF2) & DualShock 4 (0x05C4, 0x09CC)
                if attrs.vendor_id == 0x054C
                    && matches!(attrs.product_id, 0x0CE6 | 0x0DF2 | 0x05C4 | 0x09CC)
                    && caps.usage_page == 0x01
                    && caps.usage == 0x05
                    && caps.input_report_byte_length >= 64
                {
                    if let Some(ro) = open_hid(&path_wide, GENERIC_READ, true) {
                        let mut in_buf = vec![0u8; caps.input_report_byte_length as usize];
                        if let Some(n) = overlapped_read(ro.0, &mut in_buf, 100) {
                            let bat_byte = match (attrs.product_id, in_buf[0]) {
                                (0x0CE6 | 0x0DF2, 0x01) if n > 53 => Some(in_buf[53]),
                                (0x0CE6 | 0x0DF2, 0x31) if n > 54 => Some(in_buf[54]),
                                (0x05C4 | 0x09CC, 0x01) if n > 30 => Some(in_buf[30]),
                                (0x05C4 | 0x09CC, 0x11) if n > 32 => Some(in_buf[32]),
                                _ => None,
                            };
                            if let Some(b) = bat_byte {
                                let (pct, is_charging) = parse_sony_battery_byte(b);
                                let name = if !prod_name.is_empty() {
                                    prod_name.clone()
                                } else if matches!(attrs.product_id, 0x0CE6 | 0x0DF2) {
                                    "DualSense Wireless Controller".to_string()
                                } else {
                                    "DualShock 4 Wireless Controller".to_string()
                                };
                                let id = format!("sony:{:04x}:{:04x}", attrs.vendor_id, attrs.product_id);
                                results.insert(
                                    id.clone(),
                                    WirelessBatteryDevice {
                                        id,
                                        name,
                                        category: "Controller".to_string(),
                                        transport: "2.4GHz HID".to_string(),
                                        battery_percent: pct,
                                        is_charging,
                                        is_low: !is_charging && pct <= low_threshold,
                                    },
                                );
                            }
                        }
                    }
                }

                // C) Razer Wireless Peripherals (VID 0x1532, 90-byte OpenRazer Feature Report)
                if attrs.vendor_id == 0x1532
                    && caps.feature_report_byte_length >= 90
                    && visited_vendor_pids.insert((attrs.vendor_id, attrs.product_id))
                {
                    if let (Some(sf), Some(gf)) = (&set_feature, &get_feature) {
                        if let Some(rw) = open_hid(&path_wide, GENERIC_READ | GENERIC_WRITE, false)
                        {
                            let mut found_pct: Option<u8> = None;
                            let mut found_charging = false;
                            for tx in [0x1F_u8, 0x3F_u8, 0xFF_u8] {
                                let req = build_razer_feature_report(tx, 0x07, 0x80, 0x02);
                                if sf(rw.0, req.as_ptr(), req.len() as u32) != 0 {
                                    std::thread::sleep(Duration::from_millis(25));
                                    let mut resp = [0u8; 91];
                                    if gf(rw.0, resp.as_mut_ptr(), resp.len() as u32) != 0
                                        && resp[1] == 0x02
                                        && resp[7] == 0x07
                                        && resp[8] == 0x80
                                    {
                                        let raw_bat = resp[10]; // 0..=255
                                        let pct = ((raw_bat as f32 / 255.0) * 100.0)
                                            .round()
                                            .clamp(0.0, 100.0) as u8;
                                        found_pct = Some(pct);

                                        let chg_req =
                                            build_razer_feature_report(tx, 0x07, 0x84, 0x02);
                                        if sf(rw.0, chg_req.as_ptr(), chg_req.len() as u32) != 0 {
                                            std::thread::sleep(Duration::from_millis(20));
                                            let mut chg_resp = [0u8; 91];
                                            if gf(
                                                rw.0,
                                                chg_resp.as_mut_ptr(),
                                                chg_resp.len() as u32,
                                            ) != 0
                                                && chg_resp[1] == 0x02
                                            {
                                                found_charging = chg_resp[10] != 0;
                                            }
                                        }
                                        break;
                                    }
                                }
                            }

                            if let Some(pct) = found_pct {
                                let name = if !prod_name.is_empty() {
                                    prod_name.clone()
                                } else {
                                    "Razer Wireless Device".to_string()
                                };
                                let category = categorize_device_name(&name);
                                let id =
                                    format!("razer:{:04x}:{:04x}", attrs.vendor_id, attrs.product_id);
                                results.insert(
                                    id.clone(),
                                    WirelessBatteryDevice {
                                        id,
                                        name,
                                        category,
                                        transport: "2.4GHz HID".to_string(),
                                        battery_percent: pct,
                                        is_charging: found_charging,
                                        is_low: !found_charging && pct <= low_threshold,
                                    },
                                );
                            }
                        }
                    }
                }

                // C2) Razer Wireless Headsets 64-byte Report ID 0x02 protocol (VID 0x1532, UsagePage 0xFF14 / >= 0xFF00)
                //     Supports Razer Kraken V4 / Kraken V4 Pro / BlackShark V2/V3 Wireless natively without Synapse!
                if attrs.vendor_id == 0x1532
                    && (caps.usage_page == 0xFF14 || caps.usage_page >= 0xFF00)
                    && caps.output_report_byte_length >= 64
                    && caps.input_report_byte_length >= 64
                    && !results.contains_key(&format!(
                        "razer:{:04x}:{:04x}",
                        attrs.vendor_id, attrs.product_id
                    ))
                    && !is_cached_non_battery_hid((
                        attrs.vendor_id,
                        attrs.product_id,
                        caps.usage_page,
                    ))
                {
                    let mut found_pct: Option<u8> = None;
                    let mut found_charging = false;

                    if let Some(rw) = open_hid(&path_wide, GENERIC_READ | GENERIC_WRITE, true) {
                        let out_len = caps.output_report_byte_length as usize;
                        let in_len = caps.input_report_byte_length as usize;

                        let req_bat = build_razer_headset_64_report(0x60, 0x21);
                        let mut out_buf = vec![0u8; out_len];
                        out_buf[..64].copy_from_slice(&req_bat);

                        if overlapped_write(rw.0, &out_buf, 100) {
                            let mut in_buf = vec![0u8; in_len];
                            for _ in 0..4 {
                                if let Some(n) = overlapped_read(rw.0, &mut in_buf, 120) {
                                    if let Some(pct) =
                                        parse_razer_headset_64_response(&in_buf[..n], 0x21)
                                    {
                                        found_pct = Some(pct);
                                        break;
                                    }
                                } else {
                                    break;
                                }
                            }
                        }

                        if found_pct.is_some() {
                            let req_chg = build_razer_headset_64_report(0x61, 0x2A);
                            let mut out_chg = vec![0u8; out_len];
                            out_chg[..64].copy_from_slice(&req_chg);
                            if overlapped_write(rw.0, &out_chg, 100) {
                                let mut in_buf = vec![0u8; in_len];
                                for _ in 0..4 {
                                    if let Some(n) = overlapped_read(rw.0, &mut in_buf, 120) {
                                        if let Some(chg) =
                                            parse_razer_headset_64_response(&in_buf[..n], 0x2A)
                                        {
                                            found_charging = chg != 0;
                                            break;
                                        }
                                    } else {
                                        break;
                                    }
                                }
                            }
                        }
                    }

                    if let Some(pct) = found_pct {
                        let name = if !prod_name.is_empty() {
                            prod_name.clone()
                        } else {
                            "Razer Wireless Headset".to_string()
                        };
                        let category = categorize_device_name(&name);
                        let id = format!("razer:{:04x}:{:04x}", attrs.vendor_id, attrs.product_id);
                        results.insert(
                            id.clone(),
                            WirelessBatteryDevice {
                                id,
                                name,
                                category,
                                transport: "2.4GHz HID".to_string(),
                                battery_percent: pct,
                                is_charging: found_charging,
                                is_low: !found_charging && pct <= low_threshold,
                            },
                        );
                    } else {
                        mark_non_battery_hid((
                            attrs.vendor_id,
                            attrs.product_id,
                            caps.usage_page,
                        ));
                    }
                }

                // D) SteelSeries Wireless Headsets (VID 0x1038 — Arctis Nova 7/Pro, Arctis 7/7+/9)
                if attrs.vendor_id == 0x1038
                    && caps.usage_page >= 0xFF00
                    && caps.output_report_byte_length >= 31
                    && visited_vendor_pids.insert((attrs.vendor_id, attrs.product_id))
                {
                    if let Some(rw) = open_hid(&path_wide, GENERIC_READ | GENERIC_WRITE, true) {
                        let out_len = caps.output_report_byte_length as usize;
                        let in_len = (caps.input_report_byte_length as usize).max(64);
                        let is_nova = matches!(
                            attrs.product_id,
                            0x2202 | 0x2206 | 0x220A | 0x220E | 0x223A | 0x12E0 | 0x12E5
                        );
                        let mut cmd = vec![0u8; out_len];
                        if is_nova {
                            cmd[0] = 0x00;
                            cmd[1] = 0xB0;
                        } else {
                            cmd[0] = 0x06;
                            cmd[1] = 0x18;
                        }
                        if overlapped_write(rw.0, &cmd, 80) {
                            let mut resp = vec![0u8; in_len];
                            if let Some(n) = overlapped_read(rw.0, &mut resp, 100) {
                                let parsed = if is_nova && n >= 4 && resp[1] != 0 {
                                    let pct = match resp[2] {
                                        0 => 10,
                                        1 => 25,
                                        2 => 50,
                                        3 => 75,
                                        4 => 100,
                                        v if v <= 100 => v,
                                        _ => 0,
                                    };
                                    Some((pct, resp[3] == 1))
                                } else if !is_nova && n >= 3 && resp[2] <= 100 {
                                    Some((resp[2], false))
                                } else {
                                    None
                                };
                                if let Some((pct, is_charging)) = parsed {
                                    let name = if !prod_name.is_empty() {
                                        prod_name.clone()
                                    } else {
                                        "SteelSeries Arctis Wireless".to_string()
                                    };
                                    let category = categorize_device_name(&name);
                                    let id = format!(
                                        "steelseries:{:04x}:{:04x}",
                                        attrs.vendor_id, attrs.product_id
                                    );
                                    results.insert(
                                        id.clone(),
                                        WirelessBatteryDevice {
                                            id,
                                            name,
                                            category,
                                            transport: "2.4GHz HID".to_string(),
                                            battery_percent: pct,
                                            is_charging,
                                            is_low: !is_charging && pct <= low_threshold,
                                        },
                                    );
                                }
                            }
                        }
                    }
                }

                // E) Corsair Wireless Headsets (VID 0x1B1C — Void / Void Pro / Void Elite / HS70)
                if attrs.vendor_id == 0x1B1C
                    && (caps.usage_page == 0xFF42 || caps.usage_page == 0xFF00)
                    && caps.output_report_byte_length >= 32
                    && visited_vendor_pids.insert((attrs.vendor_id, attrs.product_id))
                {
                    if let Some(rw) = open_hid(&path_wide, GENERIC_READ | GENERIC_WRITE, true) {
                        let mut cmd = vec![0u8; caps.output_report_byte_length as usize];
                        cmd[0] = 0xC9;
                        cmd[1] = 0x64;
                        if overlapped_write(rw.0, &cmd, 80) {
                            let mut resp = vec![0u8; (caps.input_report_byte_length as usize).max(64)];
                            if let Some(n) = overlapped_read(rw.0, &mut resp, 100) {
                                if n >= 5 && resp[0] == 100 && resp[4] != 0 {
                                    let raw = resp[2];
                                    let is_charging = (raw & 0x80) != 0;
                                    let pct = (raw & 0x7F).min(100);
                                    let name = if !prod_name.is_empty() {
                                        prod_name.clone()
                                    } else {
                                        "Corsair Wireless Headset".to_string()
                                    };
                                    let category = categorize_device_name(&name);
                                    let id = format!(
                                        "corsair:{:04x}:{:04x}",
                                        attrs.vendor_id, attrs.product_id
                                    );
                                    results.insert(
                                        id.clone(),
                                        WirelessBatteryDevice {
                                            id,
                                            name,
                                            category,
                                            transport: "2.4GHz HID".to_string(),
                                            battery_percent: pct,
                                            is_charging,
                                            is_low: !is_charging && pct <= low_threshold,
                                        },
                                    );
                                }
                            }
                        }
                    }
                }

                // F) HyperX Wireless Headsets (VID 0x03F0 / 0x0951 — Cloud Alpha / Cloud II Wireless)
                if ((attrs.vendor_id == 0x03F0 && matches!(attrs.product_id, 0x098D | 0x018B))
                    || (attrs.vendor_id == 0x0951 && attrs.product_id == 0x1718))
                    && caps.usage_page >= 0xFF00
                    && caps.output_report_byte_length >= 31
                    && visited_vendor_pids.insert((attrs.vendor_id, attrs.product_id))
                {
                    if let Some(rw) = open_hid(&path_wide, GENERIC_READ | GENERIC_WRITE, true) {
                        let is_alpha = attrs.vendor_id == 0x03F0 && attrs.product_id == 0x098D;
                        let mut cmd = vec![0u8; caps.output_report_byte_length as usize];
                        if is_alpha {
                            cmd[0] = 0x21;
                            cmd[1] = 0xBB;
                            cmd[2] = 0x0B;
                        } else {
                            cmd[0] = 0x06;
                            cmd[1] = 0xFF;
                            cmd[2] = 0xBB;
                            cmd[3] = 0x02;
                        }
                        if overlapped_write(rw.0, &cmd, 80) {
                            let mut resp = vec![0u8; (caps.input_report_byte_length as usize).max(64)];
                            if let Some(n) = overlapped_read(rw.0, &mut resp, 100) {
                                let pct_opt = if is_alpha && n >= 4 && resp[3] <= 100 {
                                    Some(resp[3])
                                } else if !is_alpha && n >= 8 && resp[7] <= 100 {
                                    Some(resp[7])
                                } else {
                                    None
                                };
                                if let Some(pct) = pct_opt {
                                    let name = if !prod_name.is_empty() {
                                        prod_name.clone()
                                    } else {
                                        "HyperX Cloud Wireless".to_string()
                                    };
                                    let id = format!(
                                        "hyperx:{:04x}:{:04x}",
                                        attrs.vendor_id, attrs.product_id
                                    );
                                    results.insert(
                                        id.clone(),
                                        WirelessBatteryDevice {
                                            id,
                                            name,
                                            category: "Headset".to_string(),
                                            transport: "2.4GHz HID".to_string(),
                                            battery_percent: pct,
                                            is_charging: false,
                                            is_low: pct <= low_threshold,
                                        },
                                    );
                                }
                            }
                        }
                    }
                }
            }

            destroy_list(dev_info);
            (
                results.into_values().collect(),
                connected_razer_names,
                has_connected_logi,
            )
        }
    }

    fn non_battery_cache() -> &'static Mutex<std::collections::HashSet<(u16, u16, u16)>> {
        use std::sync::OnceLock;
        static CACHE: OnceLock<Mutex<std::collections::HashSet<(u16, u16, u16)>>> = OnceLock::new();
        CACHE.get_or_init(|| Mutex::new(std::collections::HashSet::new()))
    }

    pub fn clear_non_battery_hid_cache() {
        if let Ok(mut g) = non_battery_cache().lock() {
            g.clear();
        }
    }

    fn is_cached_non_battery_hid(key: (u16, u16, u16)) -> bool {
        non_battery_cache()
            .lock()
            .map(|g| g.contains(&key))
            .unwrap_or(false)
    }

    fn mark_non_battery_hid(key: (u16, u16, u16)) {
        if let Ok(mut g) = non_battery_cache().lock() {
            g.insert(key);
        }
    }

    #[derive(Clone, Copy, PartialEq, Eq)]
    struct BarWindowState {
        visible: bool,
        x: i32,
        y: i32,
        w: i32,
        h: i32,
    }

    fn bar_state_cache() -> &'static Mutex<Option<BarWindowState>> {
        use std::sync::OnceLock;
        static CACHE: OnceLock<Mutex<Option<BarWindowState>>> = OnceLock::new();
        CACHE.get_or_init(|| Mutex::new(None))
    }

    pub fn hide_battery_bar_if_visible(win: &tauri::WebviewWindow) {
        let mut guard = bar_state_cache().lock().unwrap_or_else(|e| e.into_inner());
        if guard.map(|s| s.visible).unwrap_or(true) {
            let _ = win.hide();
            if let Some(st) = guard.as_mut() {
                st.visible = false;
            } else {
                *guard = Some(BarWindowState {
                    visible: false,
                    x: 0,
                    y: 0,
                    w: 0,
                    h: 0,
                });
            }
        }
    }

    /// Walks the Windows Z-order from top to bottom until `Shell_TrayWnd`.
    /// Returns true if ANY visible window above `Shell_TrayWnd` covers the primary monitor
    /// (catches exclusive fullscreen, borderless fullscreen games like Rainbow Six Siege even
    /// when unfocused on a multi-monitor setup, fullscreen videos, and auto-hidden taskbars).
    pub fn is_fullscreen_covering_taskbar(battery_win: &tauri::WebviewWindow) -> bool {
        use windows::core::PCWSTR;
        use windows::Win32::Foundation::{HWND, RECT};
        use windows::Win32::Graphics::Gdi::{
            GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTOPRIMARY,
        };
        use windows::Win32::UI::WindowsAndMessaging::{
            FindWindowW, GetClassNameW, GetForegroundWindow, GetTopWindow, GetWindow,
            GetWindowRect, IsIconic, IsWindowVisible, GW_HWNDNEXT,
        };

        let self_hwnd = battery_win
            .hwnd()
            .map(|h| HWND(h.0))
            .unwrap_or(HWND(ptr::null_mut()));

        unsafe {
            let tray_class: Vec<u16> = "Shell_TrayWnd\0".encode_utf16().collect();
            let Ok(tray_hwnd) = FindWindowW(PCWSTR(tray_class.as_ptr()), PCWSTR::null()) else {
                return false;
            };
            if !IsWindowVisible(tray_hwnd).as_bool() {
                return true;
            }

            let hmon_tray = MonitorFromWindow(tray_hwnd, MONITOR_DEFAULTTOPRIMARY);
            let mut mi_tray = MONITORINFO {
                cbSize: std::mem::size_of::<MONITORINFO>() as u32,
                ..Default::default()
            };
            if !GetMonitorInfoW(hmon_tray, &mut mi_tray).as_bool() {
                return false;
            }
            let mon = mi_tray.rcMonitor;

            // Hide when Windows Auto-Hide Taskbar is collapsed off-screen
            let mut tr = RECT::default();
            if GetWindowRect(tray_hwnd, &mut tr).is_ok()
                && (tr.top >= mon.bottom - 6 || (tr.bottom - tr.top) < 12)
            {
                return true;
            }

            // Helper: checks if a visible non-shell window covers the entire primary monitor
            let window_covers_primary = |w: HWND| -> bool {
                if w.0.is_null()
                    || w == self_hwnd
                    || w == tray_hwnd
                    || !IsWindowVisible(w).as_bool()
                    || IsIconic(w).as_bool()
                {
                    return false;
                }
                let mut r = RECT::default();
                if GetWindowRect(w, &mut r).is_err() {
                    return false;
                }
                if !(r.left <= mon.left + 2
                    && r.top <= mon.top + 2
                    && r.right >= mon.right - 2
                    && r.bottom >= mon.bottom - 2)
                {
                    return false;
                }
                let mut cls_buf = [0u16; 64];
                let cls_len = GetClassNameW(w, &mut cls_buf) as usize;
                let cls = if cls_len > 0 {
                    String::from_utf16_lossy(&cls_buf[..cls_len])
                } else {
                    String::new()
                };
                !matches!(
                    cls.as_str(),
                    "Progman"
                        | "WorkerW"
                        | "Shell_TrayWnd"
                        | "Shell_SecondaryTrayWnd"
                        | "Windows.UI.Core.CoreWindow"
                        | "ApplicationFrameWindow"
                )
            };

            // 1. If the active foreground window itself is borderless/exclusive fullscreen on primary monitor
            let fg = GetForegroundWindow();
            if window_covers_primary(fg) {
                return true;
            }

            // 2. Walk top-level Z-order from topmost downward until Shell_TrayWnd
            // (catches borderless games on Monitor 1 even when user clicks Monitor 2)
            let mut cur = GetTopWindow(HWND(ptr::null_mut())).unwrap_or(HWND(ptr::null_mut()));
            let mut steps = 0u32;
            while !cur.0.is_null() && steps < 128 {
                steps += 1;
                if cur == tray_hwnd {
                    return false;
                }
                if window_covers_primary(cur) {
                    return true;
                }
                cur = GetWindow(cur, GW_HWNDNEXT).unwrap_or(HWND(ptr::null_mut()));
            }
            false
        }
    }

    /// Docks `battery_bar` over the Windows 11 taskbar immediately to the left of `TrayNotifyWnd`
    /// with ZERO flickering: only invokes `SetWindowPos` when visibility, position/size, or
    /// Z-order relative to `Shell_TrayWnd` actually changed!
    pub fn dock_window_over_taskbar(
        win: &tauri::WebviewWindow,
        logical_w: f64,
        logical_h: f64,
    ) {
        use windows::core::PCWSTR;
        use windows::Win32::Foundation::{HWND, RECT};
        use windows::Win32::UI::WindowsAndMessaging::{
            FindWindowExW, FindWindowW, GetTopWindow, GetWindow, GetWindowLongPtrW, GetWindowRect,
            SetWindowLongPtrW, SetWindowPos, GWL_EXSTYLE, GW_HWNDNEXT, HWND_TOPMOST,
            SWP_NOACTIVATE, SWP_SHOWWINDOW, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW,
        };

        let Ok(raw_hwnd) = win.hwnd() else {
            return;
        };
        let hwnd = HWND(raw_hwnd.0);
        let scale = win.scale_factor().unwrap_or(1.0);
        let phys_w = (logical_w * scale).round().max(48.0) as i32;
        let phys_h = (logical_h * scale).round().max(24.0) as i32;

        let tray_class: Vec<u16> = "Shell_TrayWnd\0".encode_utf16().collect();
        let notify_class: Vec<u16> = "TrayNotifyWnd\0".encode_utf16().collect();

        unsafe {
            let Ok(tray_hwnd) = FindWindowW(PCWSTR(tray_class.as_ptr()), PCWSTR::null()) else {
                return;
            };
            let mut tray_rect = RECT::default();
            if GetWindowRect(tray_hwnd, &mut tray_rect).is_err() {
                return;
            }

            let notify_hwnd = FindWindowExW(
                tray_hwnd,
                None,
                PCWSTR(notify_class.as_ptr()),
                PCWSTR::null(),
            )
            .ok();

            let mut x = tray_rect.right - phys_w - (200.0 * scale) as i32;
            if let Some(nh) = notify_hwnd {
                let mut notify_rect = RECT::default();
                if GetWindowRect(nh, &mut notify_rect).is_ok() && notify_rect.left > tray_rect.left
                {
                    x = notify_rect.left - phys_w - (6.0 * scale).round() as i32;
                }
            }
            let tray_h = (tray_rect.bottom - tray_rect.top).max(phys_h);
            let x = x.max(tray_rect.left);
            let y = tray_rect.top + (tray_h - phys_h) / 2;

            // Check if battery_bar is ALREADY above Shell_TrayWnd in Z-order
            let mut is_above_tray = false;
            let mut cur = GetTopWindow(HWND(ptr::null_mut())).unwrap_or(HWND(ptr::null_mut()));
            let mut steps = 0u32;
            while !cur.0.is_null() && steps < 128 {
                steps += 1;
                if cur == hwnd {
                    is_above_tray = true;
                    break;
                }
                if cur == tray_hwnd {
                    break;
                }
                cur = GetWindow(cur, GW_HWNDNEXT).unwrap_or(HWND(ptr::null_mut()));
            }

            let desired = BarWindowState {
                visible: true,
                x,
                y,
                w: phys_w,
                h: phys_h,
            };

            let mut state_guard = bar_state_cache().lock().unwrap_or_else(|e| e.into_inner());
            if *state_guard == Some(desired) && is_above_tray {
                // Already visible at exact coordinates and above taskbar — do NOTHING (zero flicker!)
                return;
            }

            let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
            let desired_ex =
                ex_style | (WS_EX_TOOLWINDOW.0 as isize) | (WS_EX_NOACTIVATE.0 as isize);
            if desired_ex != ex_style {
                SetWindowLongPtrW(hwnd, GWL_EXSTYLE, desired_ex);
            }

            let _ = SetWindowPos(
                hwnd,
                HWND_TOPMOST,
                x,
                y,
                phys_w,
                phys_h,
                SWP_NOACTIVATE | SWP_SHOWWINDOW,
            );
            *state_guard = Some(desired);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tray_icon_renders_valid_32x32_rgba_for_all_states() {
        let cases = [
            None,
            Some((100, false)),
            Some((85, false)),
            Some((35, false)),
            Some((15, false)),
            Some((60, true)),
            Some((5, false)),
        ];
        for case in cases {
            let img = render_battery_tray_icon(case, 20);
            assert_eq!(img.width(), 32);
            assert_eq!(img.height(), 32);
            assert_eq!(img.rgba().len(), 32 * 32 * 4);
            // Bottom battery bar pixel (x=16, y=25) should be opaque
            let bar_alpha = img.rgba()[((25 * 32 + 16) * 4) + 3];
            assert!(bar_alpha > 30);
        }
    }

    #[test]
    fn select_active_device_prefers_pinned_and_falls_back_to_lowest() {
        let devices = vec![
            WirelessBatteryDevice {
                id: "bt:a".into(),
                name: "Headset".into(),
                category: "Headset".into(),
                transport: "Bluetooth".into(),
                battery_percent: 80,
                is_charging: false,
                is_low: false,
            },
            WirelessBatteryDevice {
                id: "hidpp:1".into(),
                name: "G PRO X SUPERLIGHT".into(),
                category: "Mouse".into(),
                transport: "2.4GHz HID".into(),
                battery_percent: 24,
                is_charging: false,
                is_low: false,
            },
        ];

        assert_eq!(
            select_active_device(&devices, None).map(|d| d.id.as_str()),
            Some("hidpp:1")
        );
        assert_eq!(
            select_active_device(&devices, Some("bt:a")).map(|d| d.id.as_str()),
            Some("bt:a")
        );
        assert_eq!(
            select_active_device(&devices, Some("missing")).map(|d| d.id.as_str()),
            Some("hidpp:1")
        );
    }

    #[test]
    fn clean_bluetooth_name_and_categorize_work() {
        assert_eq!(
            clean_bluetooth_name("AirPods Pro Hands-Free AG Audio"),
            "AirPods Pro"
        );
        assert_eq!(categorize_device_name("AirPods Pro"), "Earbuds");
        assert_eq!(categorize_device_name("PRO X SUPERLIGHT"), "Mouse");
        assert_eq!(categorize_device_name("Keychron K2"), "Keyboard");
        assert_eq!(categorize_device_name("Xbox Wireless Controller #1"), "Controller");
    }

    #[test]
    fn hidpp_and_sony_battery_parsers_work() {
        assert_eq!(parse_hidpp_unified_battery(&[78, 0x04, 0x00]), Some((78, false)));
        assert_eq!(parse_hidpp_unified_battery(&[52, 0x04, 0x01]), Some((52, true)));
        assert_eq!(parse_hidpp_battery_status(&[42, 0x00, 0x00]), Some((42, false)));
        // Logitech PRO X Wireless 0x1F20 live reading: 0x0E6F (3695 mV), discharging (0x01) -> 28%
        assert_eq!(parse_hidpp_adc_battery(&[0x0E, 0x6F, 0x01]), Some((28, false)));
        // Live USB-C charging reading: 0x0FC0 (4032 mV), charging (0x03) -> 23% (matches G HUB!)
        assert_eq!(parse_hidpp_adc_battery(&[0x0F, 0xC0, 0x03]), Some((23, true)));
        assert_eq!(parse_hidpp_adc_battery(&[0x00, 0x00, 0x00]), None);
        assert_eq!(parse_hidpp_voltage_battery(&[0x0E, 0xDD, 0x00]), Some((50, false)));
        assert_eq!(parse_sony_battery_byte(0x07), (75, false));
        assert_eq!(parse_sony_battery_byte(0x15), (55, true));
        assert_eq!(parse_sony_battery_byte(0x20), (100, false));
    }

    #[test]
    fn parses_lghub_wal_and_picks_latest_timestamp() {
        let sample = br#"
        garbage"battery/proxwirelessheadset/percentage": {
            "isCharging": true,
            "millivolts": 4087,
            "percentage": 53.1384087,
            "time": "2026-12-26T16:25:34Z"
        }moregarbage
        "battery/proxwirelessheadset/percentage": {
            "millivolts": 3687,
            "percentage": 25,
            "time": "2026-12-26T15:38:34Z"
        }
        "#;
        let map = parse_lghub_battery_entries(sample);
        let entry = map.get("proxwirelessheadset").expect("entry found");
        assert_eq!(entry.battery_percent, 53);
        assert!(entry.is_charging);
        assert_eq!(entry.time, "2026-12-26T16:25:34Z");
        assert!(lghub_slug_matches_device_name(
            "proxwirelessheadset",
            "PRO X Wireless Gaming Headset"
        ));
        // Verify ISO-8601 UTC timestamp parser
        assert_eq!(parse_iso8601_utc_epoch("1970-01-01T00:00:00Z"), Some(0));
        assert_eq!(parse_iso8601_utc_epoch("2026-12-26T17:11:34Z"), Some(1_798_305_094));
        assert_eq!(parse_iso8601_utc_epoch("invalid"), None);
    }

    #[test]
    fn parses_razer_synapse_log_and_builds_valid_openrazer_crc() {
        let log = r#"
        2026-12-26 16:00:01 INFO {"name":"Razer Viper V3 Pro","batteryPercentage":74,"isCharging":false}
        2026-12-26 16:05:01 INFO {"name":"Razer Viper V3 Pro","batteryPercentage":79,"isCharging":true}
        [2026-12-30T19:40:00Z] [INFO] [SystrayV2] Device battery update: Name="Razer Kraken V4", Battery=64, IsCharging=false
        "#;
        let parsed = parse_razer_synapse_log(log);
        assert_eq!(parsed.len(), 2);
        let viper = parsed.iter().find(|d| d.name == "Razer Viper V3 Pro").expect("viper");
        assert_eq!(viper.battery_percent, 79);
        assert!(viper.is_charging);
        let kraken = parsed.iter().find(|d| d.name == "Razer Kraken V4").expect("kraken");
        assert_eq!(kraken.battery_percent, 64);
        assert!(!kraken.is_charging);
        assert_eq!(categorize_device_name("Razer Kraken V4"), "Headset");

        let pkt = build_razer_feature_report(0x1F, 0x07, 0x80, 0x02);
        assert_eq!(pkt[2], 0x1F);
        assert_eq!(pkt[7], 0x07);
        assert_eq!(pkt[8], 0x80);
        // XOR of 0x02 ^ 0x07 ^ 0x80 = 0x85
        assert_eq!(pkt[89], 0x85);

        // Verify Razer Kraken V4 / V4 Pro 64-byte Report ID 0x02 packet & parser
        let k_pkt = build_razer_headset_64_report(0x60, 0x21);
        assert_eq!(k_pkt[0], 0x02);
        assert_eq!(k_pkt[9], 0x80);
        assert_eq!(k_pkt[10], 0x21);
        // XOR of 0x60 ^ 0x04 ^ 0x80 ^ 0x21 = 0xC5
        assert_eq!(k_pkt[62], 0xC5);

        let mut k_resp = [0u8; 64];
        k_resp[0] = 0x02;
        k_resp[9] = 0x02;
        k_resp[10] = 0x21;
        k_resp[13] = 83;
        assert_eq!(parse_razer_headset_64_response(&k_resp, 0x21), Some(83));
        k_resp[13] = 0xFF;
        assert_eq!(parse_razer_headset_64_response(&k_resp, 0x21), None);
    }

    #[test]
    fn live_scan_smoke_does_not_panic() {
        let devs = scan_all_wireless_devices(20);
        println!("LIVE WIRELESS DEVICES FOUND: {:?}", devs);
    }
}
