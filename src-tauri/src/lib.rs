mod audio;
mod auto_trigger;
mod backups;
mod benchmark;
mod cleaner;
mod debloat;
mod discord_rpc;
mod display;
mod famous_games;
mod games;
mod gaming_boost;
mod gpu;
mod hotkeys;
mod monitor;
mod network;
mod power;
mod process_control;
mod profiles;
mod records;
mod recovery;
mod rgb;
mod safety;
mod security;
mod single_instance;
mod specs;
mod startup;
mod storage;
mod v14_features;
mod winget;
mod wireless_battery;
mod zerohook;

use audio::{AudioDeviceInfo, AudioSessionInfo};
use auto_trigger::{
    start_auto_trigger_watcher, AutoTriggerController, AutoTriggerStatus, PickedExecutable,
};
use backups::{ConfigBackupsOverview, RestoreBackupResult};
use benchmark::HardwareBenchSuiteResult;
use discord_rpc::{DiscordRpcController, DiscordRpcStatus};
use power::PowerManagerState;
use records::{FullBenchmarkRecord, SpeedtestHistoryEntry, UserRecordsData, UserRecordsManager};
use recovery::{RecoveryManager, RecoveryReport};
use security::{CrashEventEntry, SecurityReadinessReport};
use cleaner::{CleanCategoryInfo, CleanExecutionResult};
use debloat::{AppxPackageInfo, AppxRemovalResult, DebloatTweakStatus, RestorePointResult};
use display::{ConnectedDeviceInfo, DisplayModePreset, DisplayMonitorInfo};
use famous_games::FamousGameCatalogItem;
use games::{GameEntry, GameLibraryManager, GameSessionRecord, PickedGameExecutable, ScanGamesResult};
use gaming_boost::{GamingBoostConfig, GamingBoostManager, GamingBoostStatus};
use hotkeys::{
    HotkeyController, HotkeyStatusSnapshot, HOTKEY_TOGGLE_CROSSHAIR, HOTKEY_TOGGLE_FOCUS,
    HOTKEY_TOGGLE_OVERLAY,
};
use monitor::{MetricsDelta, ProcessBandwidthItem, RamTrimResult, SystemMonitor, SystemSnapshot};
use network::{
    BufferbloatResult, DnsBenchmarkItem, GameServerPingItem, NetworkAdapterDiagnostics,
    SpeedtestResult,
};
use winget::WingetScanResult;
use process_control::{
    FocusModeManager, FocusModeStatus, FocusToggleResult, RunningProcessGroup, TargetActionMode,
};
use profiles::{
    AppPreferences, CrosshairSettings, OverlaySettings, ProfileManager, ProfilesStateSnapshot,
    UserProfile, WirelessBatterySettings,
};
use wireless_battery::{
    start_wireless_battery_watcher, WirelessBatteryController, WirelessBatterySnapshot,
};
use serde::Serialize;
use specs::HardwareRigSpecs;
use startup::StartupAppEntry;
use storage::{DiskDriveInfo, PhysicalDiskHealth};
use std::collections::HashSet;
use std::sync::{Arc, Condvar, Mutex};
use std::time::Duration;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State, WindowEvent};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PollingStatusPayload {
    pub active: bool,
    pub interval_ms: u64,
    pub tick_count: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppEnvironmentInfo {
    pub version: String,
    pub is_elevated: bool,
    pub polling_active: bool,
    pub polling_interval_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchGameResult {
    pub game: GameEntry,
    pub applied_profile: Option<String>,
    pub message: String,
    pub focus_status: FocusModeStatus,
    pub boost_status: GamingBoostStatus,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GamingHealthCheckItem {
    pub id: String,
    pub label: String,
    pub passed: bool,
    pub action_tab: String,
    pub tweak_id: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GamingHealthSummary {
    pub score: u32,
    pub cpu_brand: String,
    pub gpu_name: String,
    pub total_ram_gb: f64,
    pub checks: Vec<GamingHealthCheckItem>,
}

struct PollingInner {
    main_visible: bool,
    overlay_visible: bool,
    shutdown: bool,
    tick_count: u64,
    interval_ms: u64,
    needs_full_sync: bool,
}

impl PollingInner {
    fn is_active(&self) -> bool {
        self.main_visible || self.overlay_visible
    }
}

pub struct PollingController {
    inner: Mutex<PollingInner>,
    wakeup: Condvar,
}

impl PollingController {
    pub fn new(main_initially_visible: bool, interval_ms: u64) -> Self {
        Self {
            inner: Mutex::new(PollingInner {
                main_visible: main_initially_visible,
                overlay_visible: false,
                shutdown: false,
                tick_count: 0,
                interval_ms: interval_ms.clamp(1000, 5000),
                needs_full_sync: true,
            }),
            wakeup: Condvar::new(),
        }
    }

    pub fn set_interval_ms(&self, app: &AppHandle, interval_ms: u64) {
        let payload = {
            let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            guard.interval_ms = interval_ms.clamp(1000, 5000);
            self.wakeup.notify_all();
            PollingStatusPayload {
                active: guard.is_active(),
                interval_ms: guard.interval_ms,
                tick_count: guard.tick_count,
            }
        };
        let _ = app.emit("polling-status", payload);
    }

    pub fn set_main_visible(&self, app: &AppHandle, visible: bool) {
        let payload = {
            let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            if guard.main_visible == visible {
                return;
            }
            guard.main_visible = visible;
            if visible {
                guard.needs_full_sync = true;
            }
            self.wakeup.notify_all();
            PollingStatusPayload {
                active: guard.is_active(),
                interval_ms: guard.interval_ms,
                tick_count: guard.tick_count,
            }
        };
        let _ = app.emit("polling-status", payload);
    }

    pub fn set_overlay_visible(&self, app: &AppHandle, visible: bool) {
        let payload = {
            let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            if guard.overlay_visible == visible {
                return;
            }
            guard.overlay_visible = visible;
            if visible {
                guard.needs_full_sync = true;
            }
            self.wakeup.notify_all();
            PollingStatusPayload {
                active: guard.is_active(),
                interval_ms: guard.interval_ms,
                tick_count: guard.tick_count,
            }
        };
        let _ = app.emit("polling-status", payload);
    }

    pub fn shutdown(&self) {
        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        guard.shutdown = true;
        guard.main_visible = false;
        guard.overlay_visible = false;
        self.wakeup.notify_all();
    }

    pub fn snapshot(&self) -> PollingStatusPayload {
        let guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        PollingStatusPayload {
            active: guard.is_active(),
            interval_ms: guard.interval_ms,
            tick_count: guard.tick_count,
        }
    }
}

#[cfg(windows)]
fn check_is_elevated() -> bool {
    use std::ffi::c_void;
    use windows::Win32::Foundation::{CloseHandle, HANDLE};
    use windows::Win32::Security::{
        GetTokenInformation, TokenElevation, TOKEN_ELEVATION, TOKEN_QUERY,
    };
    use windows::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};

    unsafe {
        let mut token_handle = HANDLE::default();
        if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token_handle).is_err() {
            return false;
        }

        let mut elevation = TOKEN_ELEVATION { TokenIsElevated: 0 };
        let mut return_length: u32 = 0;

        let result = GetTokenInformation(
            token_handle,
            TokenElevation,
            Some((&mut elevation as *mut TOKEN_ELEVATION).cast::<c_void>()),
            std::mem::size_of::<TOKEN_ELEVATION>() as u32,
            &mut return_length,
        );

        let _ = CloseHandle(token_handle);
        result.is_ok() && elevation.TokenIsElevated != 0
    }
}

#[cfg(not(windows))]
fn check_is_elevated() -> bool {
    false
}

fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
    if let Some(controller) = app.try_state::<Arc<PollingController>>() {
        controller.set_main_visible(app, true);
    }
}

fn hide_main_window_to_tray(app: &AppHandle) {
    if let Some(controller) = app.try_state::<Arc<PollingController>>() {
        controller.set_main_visible(app, false);
    }
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.hide();
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MonitorTargetInfo {
    pub index: usize,
    pub name: String,
    pub width: u32,
    pub height: u32,
    pub is_primary: bool,
}

fn resolve_target_monitor(
    win: &tauri::WebviewWindow,
    monitor_index: Option<usize>,
) -> Option<tauri::Monitor> {
    if let Some(idx) = monitor_index {
        if let Ok(monitors) = win.available_monitors() {
            if let Some(m) = monitors.into_iter().nth(idx) {
                return Some(m);
            }
        }
    }
    win.primary_monitor()
        .ok()
        .flatten()
        .or_else(|| win.current_monitor().ok().flatten())
}

fn position_overlay_for_size(
    overlay: &tauri::WebviewWindow,
    settings: &OverlaySettings,
    width: f64,
    height: f64,
) {
    if settings.position == "custom" {
        return;
    }
    if let Some(monitor) = resolve_target_monitor(overlay, settings.monitor_index) {
        let scale = monitor.scale_factor();
        let mon_pos = monitor.position();
        let mon_size = monitor.size();
        let mon_w = mon_size.width as f64 / scale;
        let mon_h = mon_size.height as f64 / scale;
        let base_x = mon_pos.x as f64 / scale;
        let base_y = mon_pos.y as f64 / scale;

        let (x, y) = match settings.position.as_str() {
            "top-left" => (base_x + 20.0, base_y + 20.0),
            "top-right" => (base_x + (mon_w - width - 20.0).max(8.0), base_y + 20.0),
            "bottom-left" => (base_x + 20.0, base_y + (mon_h - height - 64.0).max(8.0)),
            "bottom-right" => (
                base_x + (mon_w - width - 20.0).max(8.0),
                base_y + (mon_h - height - 64.0).max(8.0),
            ),
            "bottom-center" => (
                base_x + ((mon_w - width) / 2.0).max(8.0),
                base_y + (mon_h - height - 64.0).max(8.0),
            ),
            _ => (base_x + ((mon_w - width) / 2.0).max(8.0), base_y + 20.0), // top-center
        };
        let _ = overlay.set_position(tauri::LogicalPosition::new(x, y));
    }
}

fn apply_overlay_layout(app: &AppHandle, settings: &OverlaySettings) {
    let Some(overlay) = app.get_webview_window("overlay") else {
        return;
    };

    let _ = overlay.set_shadow(false);
    let _ = overlay.set_background_color(Some(tauri::window::Color(0, 0, 0, 0)));
    let _ = overlay.set_always_on_top(true);
    let _ = overlay.set_ignore_cursor_events(settings.click_through);

    // Compute a safe initial estimate; OverlayApp's ResizeObserver will immediately
    // call `resize_overlay_window` with exact measured pixel dimensions so nothing ever clips.
    let scale_f = (settings.scale.clamp(75, 150) as f64) / 100.0;
    let is_vertical = settings.orientation == "vertical";
    let (width, height) = if is_vertical {
        (170.0 * scale_f, 320.0 * scale_f)
    } else {
        let base_w = if settings.compact_mode { 420.0 } else { 620.0 };
        let base_h = if settings.compact_mode { 46.0 } else { 56.0 };
        (base_w * scale_f, base_h * scale_f)
    };
    let _ = overlay.set_size(tauri::LogicalSize::new(width, height));
    position_overlay_for_size(&overlay, settings, width, height);
    let _ = overlay.emit("overlay-settings-changed", settings);
}

fn apply_crosshair_position(win: &tauri::WebviewWindow, ch: &CrosshairSettings) {
    let size: f64 = 260.0;
    if let Some(monitor) = resolve_target_monitor(win, ch.monitor_index) {
        let scale = monitor.scale_factor();
        let mon_pos = monitor.position();
        let mon_size = monitor.size();
        let mon_w = mon_size.width as f64 / scale;
        let mon_h = mon_size.height as f64 / scale;
        let base_x = mon_pos.x as f64 / scale;
        let base_y = mon_pos.y as f64 / scale;

        let x = base_x + (mon_w - size) / 2.0 + (ch.offset_x as f64);
        let y = base_y + (mon_h - size) / 2.0 + (ch.offset_y as f64);
        let _ = win.set_position(tauri::LogicalPosition::new(x, y));
    }
}

pub(crate) fn build_preset_crosshair(base: &CrosshairSettings, preset: &str) -> CrosshairSettings {
    let mut ch = base.clone();
    ch.enabled = true;
    match preset {
        "CS2 Pro Static" => {
            ch.style = "cross".into();
            ch.color = "#39ff14".into();
            ch.line_length = 8;
            ch.line_thickness = 2;
            ch.center_gap = 3;
            ch.center_dot = false;
            ch.outline_enabled = true;
            ch.outline_thickness = 1;
            ch.outline_opacity = 90;
            ch.opacity = 100;
            ch.rotation_deg = 0;
            ch.t_style_top_missing = false;
            ch.preset_name = preset.into();
        }
        "VALORANT Cyan Dot" => {
            ch.style = "dot".into();
            ch.color = "#00f5ff".into();
            ch.center_dot = true;
            ch.center_dot_size = 4;
            ch.outline_enabled = true;
            ch.outline_thickness = 1;
            ch.outline_opacity = 90;
            ch.opacity = 100;
            ch.rotation_deg = 0;
            ch.preset_name = preset.into();
        }
        "T-Shape Headshot" => {
            ch.style = "t_shape".into();
            ch.color = "#facc15".into();
            ch.line_length = 9;
            ch.line_thickness = 2;
            ch.center_gap = 3;
            ch.center_dot = true;
            ch.center_dot_size = 2;
            ch.outline_enabled = true;
            ch.outline_thickness = 1;
            ch.opacity = 100;
            ch.rotation_deg = 0;
            ch.t_style_top_missing = true;
            ch.preset_name = preset.into();
        }
        "Sniper Circle + Dot" => {
            ch.style = "circle_dot".into();
            ch.color = "#ff2a55".into();
            ch.line_length = 6;
            ch.line_thickness = 2;
            ch.center_gap = 14;
            ch.circle_radius = 14;
            ch.center_dot = true;
            ch.center_dot_size = 3;
            ch.outline_enabled = true;
            ch.outline_thickness = 1;
            ch.opacity = 95;
            ch.rotation_deg = 0;
            ch.t_style_top_missing = false;
            ch.preset_name = preset.into();
        }
        "Tactical Chevron" => {
            ch.style = "chevron".into();
            ch.color = "#10b981".into();
            ch.line_length = 10;
            ch.line_thickness = 2;
            ch.center_dot = false;
            ch.outline_enabled = true;
            ch.outline_thickness = 1;
            ch.opacity = 100;
            ch.rotation_deg = 0;
            ch.preset_name = preset.into();
        }
        "Neon X-Cross" => {
            ch.style = "x_cross".into();
            ch.color = "#f0abfc".into();
            ch.line_length = 9;
            ch.line_thickness = 2;
            ch.center_gap = 4;
            ch.center_dot = true;
            ch.center_dot_size = 2;
            ch.outline_enabled = true;
            ch.outline_thickness = 1;
            ch.opacity = 95;
            ch.rotation_deg = 0;
            ch.t_style_top_missing = false;
            ch.preset_name = preset.into();
        }
        _ => {
            // "Current Custom" or any other preset: enable user's current crosshair as-is
        }
    }
    ch
}

pub(crate) fn apply_game_crosshair_override(app: &AppHandle, preset: &str) {
    let Some(profiles_state) = app.try_state::<Arc<Mutex<ProfileManager>>>() else {
        return;
    };
    let Some(saved_slot) = app.try_state::<Arc<Mutex<Option<CrosshairSettings>>>>() else {
        return;
    };
    let current = {
        let pm = profiles_state.lock().unwrap_or_else(|e| e.into_inner());
        pm.preferences().crosshair
    };
    {
        let mut guard = saved_slot.lock().unwrap_or_else(|e| e.into_inner());
        if guard.is_none() {
            *guard = Some(current.clone());
        }
    }
    let next = build_preset_crosshair(&current, preset);
    apply_crosshair_window(app, &next);
    let _ = app.emit("crosshair-settings-changed", &next);
}

pub(crate) fn restore_game_crosshair_override(app: &AppHandle) {
    let Some(saved_slot) = app.try_state::<Arc<Mutex<Option<CrosshairSettings>>>>() else {
        return;
    };
    let prev = {
        let mut guard = saved_slot.lock().unwrap_or_else(|e| e.into_inner());
        guard.take()
    };
    if let Some(prev_ch) = prev {
        apply_crosshair_window(app, &prev_ch);
        let _ = app.emit("crosshair-settings-changed", &prev_ch);
    }
}

pub(crate) fn sync_recovery_snapshot(app: &AppHandle) {
    let Some(rec) = app.try_state::<Arc<RecoveryManager>>() else {
        return;
    };
    if let Some(focus_state) = app.try_state::<Arc<Mutex<FocusModeManager>>>() {
        let mgr = focus_state.lock().unwrap_or_else(|e| e.into_inner());
        let (susp, eco) = mgr.recovery_pids();
        rec.update_processes(mgr.is_active(), susp, eco);
    }
    if let Some(boost_state) = app.try_state::<Arc<Mutex<GamingBoostManager>>>() {
        let bm = boost_state.lock().unwrap_or_else(|e| e.into_inner());
        let (guid, svcs) = bm.recovery_snapshot();
        rec.update_boosts(guid, svcs);
    }
    rec.update_display(display::current_saved_display_recovery());
}

pub(crate) fn apply_focus_extras(app: &AppHandle, enable: bool) {
    let prefs = app
        .try_state::<Arc<Mutex<ProfileManager>>>()
        .map(|pm| pm.lock().unwrap_or_else(|e| e.into_inner()).preferences());
    let Some(prefs) = prefs else {
        return;
    };
    if prefs.auto_dnd_on_focus {
        if let Ok(prev_dnd) = v14_features::set_windows_dnd(enable) {
            if let Some(rec) = app.try_state::<Arc<RecoveryManager>>() {
                rec.update_dnd(if enable { prev_dnd } else { None });
            }
        }
    }
    if enable {
        if prefs.auto_volume_duck_enabled {
            let _ = audio::apply_focus_audio_ducking(prefs.auto_volume_duck_percent);
        }
    } else {
        audio::restore_focus_audio_ducking();
        display::restore_game_vibrance_boost();
    }
    std::thread::spawn(move || {
        rgb::apply_focus_rgb_stealth(enable);
    });
}

/// Zero-CPU-when-disabled background helper for:
/// 1. Crosshair ADS Auto-Hide (Right-Click `VK_RBUTTON`)
/// 2. Stream-Safe Auto-Guard (auto Privacy Mode when `obs64.exe` is running)
/// 3. Laptop AC vs Battery Auto-Hz (60Hz on battery, max Hz on AC)
fn start_smart_guards_thread(app: AppHandle) {
    #[cfg(windows)]
    {
        std::thread::Builder::new()
            .name("zeronoise-smart-guards".into())
            .spawn(move || {
                use windows::Win32::UI::Input::KeyboardAndMouse::GetAsyncKeyState;
                const VK_RBUTTON: i32 = 0x02;

                let mut hidden_by_ads = false;
                let mut tick: u64 = 0;
                let mut last_ac_state: Option<bool> = None;
                let mut stream_guard_engaged = false;

                loop {
                    let prefs = app
                        .try_state::<Arc<Mutex<ProfileManager>>>()
                        .map(|pm| pm.lock().unwrap_or_else(|e| e.into_inner()).preferences());

                    let Some(prefs) = prefs else {
                        std::thread::sleep(Duration::from_millis(500));
                        continue;
                    };

                    // 1. ADS Auto-Hide (only polls fast when crosshair AND ads_auto_hide are BOTH enabled)
                    let ads_active = prefs.crosshair.enabled && prefs.crosshair.ads_auto_hide;
                    if ads_active {
                        let rmb_down = unsafe { (GetAsyncKeyState(VK_RBUTTON) as u16 & 0x8000) != 0 };
                        if let Some(win) = app.get_webview_window("crosshair") {
                            if rmb_down && !hidden_by_ads {
                                let _ = win.hide();
                                hidden_by_ads = true;
                            } else if !rmb_down && hidden_by_ads {
                                let _ = win.show();
                                hidden_by_ads = false;
                            }
                        }
                    } else if hidden_by_ads {
                        if prefs.crosshair.enabled {
                            if let Some(win) = app.get_webview_window("crosshair") {
                                let _ = win.show();
                            }
                        }
                        hidden_by_ads = false;
                    }

                    // 2 & 3. Slow-cadence checks (~every 4 seconds) for Stream Guard & Laptop AC/Battery
                    let slow_interval = if ads_active { 120 } else { 4 };
                    if tick % slow_interval == 0 {
                        // Stream-Safe Auto-Guard (OBS detection)
                        if prefs.stream_safe_auto_guard {
                            let obs_running = is_exe_running_fast("obs64.exe")
                                || is_exe_running_fast("streamlabs obs.exe");
                            if obs_running && !stream_guard_engaged {
                                stream_guard_engaged = true;
                                if !prefs.privacy_mode {
                                    if let Some(pm_state) =
                                        app.try_state::<Arc<Mutex<ProfileManager>>>()
                                    {
                                        let mut pm = pm_state.lock().unwrap_or_else(|e| e.into_inner());
                                        let mut next = pm.preferences();
                                        next.privacy_mode = true;
                                        if pm.update_preferences(next).is_ok() {
                                            let _ = app.emit("profiles-changed", pm.snapshot());
                                        }
                                    }
                                }
                            } else if !obs_running && stream_guard_engaged {
                                stream_guard_engaged = false;
                            }
                        }

                        // Laptop AC vs Battery Auto-Hz
                        if prefs.laptop_auto_battery_mode {
                            let info = v14_features::get_laptop_power_info();
                            if info.has_battery {
                                if last_ac_state != Some(info.on_ac_power) {
                                    last_ac_state = Some(info.on_ac_power);
                                    let displays = display::list_displays();
                                    if let Some(primary) = displays.into_iter().find(|d| d.is_primary) {
                                        let target_hz = if info.on_ac_power {
                                            primary.max_hz
                                        } else if primary.available_hz.contains(&60) {
                                            60
                                        } else {
                                            primary.current_hz
                                        };
                                        if target_hz != primary.current_hz {
                                            let _ = display::set_display_refresh_rate(
                                                &primary.device_name,
                                                target_hz,
                                            );
                                        }
                                    }
                                }
                            }
                        } else {
                            last_ac_state = None;
                        }
                    }

                    tick = tick.wrapping_add(1);
                    std::thread::sleep(Duration::from_millis(if ads_active { 32 } else { 1000 }));
                }
            })
            .ok();
    }
}

#[cfg(windows)]
fn is_exe_running_fast(target_lower: &str) -> bool {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
        TH32CS_SNAPPROCESS,
    };

    unsafe {
        let Ok(snap) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
            return false;
        };
        let mut entry = PROCESSENTRY32W {
            dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        let mut found = false;
        if Process32FirstW(snap, &mut entry).is_ok() {
            loop {
                let len = entry
                    .szExeFile
                    .iter()
                    .position(|&c| c == 0)
                    .unwrap_or(entry.szExeFile.len());
                let name = String::from_utf16_lossy(&entry.szExeFile[..len]).to_ascii_lowercase();
                if name == target_lower {
                    found = true;
                    break;
                }
                if Process32NextW(snap, &mut entry).is_err() {
                    break;
                }
            }
        }
        let _ = CloseHandle(snap);
        found
    }
}

fn apply_crosshair_window(app: &AppHandle, ch: &CrosshairSettings) {
    let Some(win) = app.get_webview_window("crosshair") else {
        return;
    };
    let was_visible = win.is_visible().unwrap_or(false);
    if !was_visible && ch.enabled {
        let _ = win.set_shadow(false);
        let _ = win.set_background_color(Some(tauri::window::Color(0, 0, 0, 0)));
        let _ = win.set_ignore_cursor_events(true);
        let _ = win.set_always_on_top(true);
    }

    apply_crosshair_position(&win, ch);

    if ch.enabled {
        if !was_visible {
            let _ = win.show();
        }
        let _ = win.emit("crosshair-settings-changed", ch);
    } else if was_visible {
        let _ = win.hide();
    }
}

fn toggle_crosshair_window(app: &AppHandle) {
    let updated = if let Some(profiles_state) = app.try_state::<Arc<Mutex<ProfileManager>>>() {
        let mut pm = profiles_state.lock().unwrap_or_else(|e| e.into_inner());
        let mut ch = pm.preferences().crosshair;
        ch.enabled = !ch.enabled;
        let saved = pm.update_crosshair(ch);
        let snap = pm.snapshot();
        Some((saved, snap))
    } else {
        None
    };

    if let Some((saved, snap)) = updated {
        apply_crosshair_window(app, &saved);
        let _ = app.emit("crosshair-settings-changed", &saved);
        let _ = app.emit("profiles-changed", &snap);
    }
}

fn switch_audio_for_focus(app: &AppHandle, enable: bool) {
    let Some(profiles_state) = app.try_state::<Arc<Mutex<ProfileManager>>>() else {
        return;
    };
    let gaming_audio_id = {
        let pm = profiles_state.lock().unwrap_or_else(|e| e.into_inner());
        pm.preferences().gaming_audio_device_id
    };
    let Some(target_id) = gaming_audio_id else {
        return;
    };
    let Some(prev_audio_state) = app.try_state::<Arc<Mutex<Option<String>>>>() else {
        return;
    };

    if enable {
        if let Ok(devices) = audio::list_audio_devices() {
            let current_default = devices.into_iter().find(|d| d.is_default).map(|d| d.id);
            if current_default.as_deref() != Some(target_id.as_str()) {
                {
                    let mut guard = prev_audio_state.lock().unwrap_or_else(|e| e.into_inner());
                    *guard = current_default.clone();
                }
                if let Some(rec) = app.try_state::<Arc<RecoveryManager>>() {
                    rec.update_audio(current_default);
                }
                let _ = audio::set_default_audio_device(&target_id);
            }
        }
    } else {
        let prev = {
            let mut guard = prev_audio_state.lock().unwrap_or_else(|e| e.into_inner());
            guard.take()
        };
        if let Some(rec) = app.try_state::<Arc<RecoveryManager>>() {
            rec.update_audio(None);
        }
        if let Some(prev_id) = prev {
            let _ = audio::set_default_audio_device(&prev_id);
        }
    }
}

fn toggle_overlay_window(app: &AppHandle) {
    let Some(overlay) = app.get_webview_window("overlay") else {
        return;
    };

    let currently_visible = overlay.is_visible().unwrap_or(false);
    if currently_visible {
        let _ = overlay.hide();
        if let Some(controller) = app.try_state::<Arc<PollingController>>() {
            controller.set_overlay_visible(app, false);
        }
    } else {
        if let Some(pm_state) = app.try_state::<Arc<Mutex<ProfileManager>>>() {
            let overlay_cfg = {
                let pm = pm_state.lock().unwrap_or_else(|e| e.into_inner());
                pm.preferences().overlay
            };
            let _ = overlay.set_shadow(false);
            let _ = overlay.set_background_color(Some(tauri::window::Color(0, 0, 0, 0)));
            let _ = overlay.set_always_on_top(true);
            let _ = overlay.set_ignore_cursor_events(overlay_cfg.click_through);
            let _ = overlay.emit("overlay-settings-changed", &overlay_cfg);
        }
        let _ = overlay.show();
        if let Some(controller) = app.try_state::<Arc<PollingController>>() {
            controller.set_overlay_visible(app, true);
        }
    }
}

fn hide_overlay_window(app: &AppHandle) {
    if let Some(overlay) = app.get_webview_window("overlay") {
        let _ = overlay.hide();
    }
    if let Some(controller) = app.try_state::<Arc<PollingController>>() {
        controller.set_overlay_visible(app, false);
    }
}

fn toggle_focus_from_background(app: &AppHandle) {
    let app_handle = app.clone();
    std::thread::spawn(move || {
        let Some(focus_state) = app_handle.try_state::<Arc<Mutex<FocusModeManager>>>() else {
            return;
        };
        let mut exclude_exes = app_handle
            .try_state::<Arc<AutoTriggerController>>()
            .map(|t| t.all_trigger_exe_names())
            .unwrap_or_default();
        if let Some(games_state) = app_handle.try_state::<Arc<Mutex<GameLibraryManager>>>() {
            let lib = games_state.lock().unwrap_or_else(|e| e.into_inner());
            exclude_exes.extend(lib.all_game_process_names());
        }

        let (deactivated, status) = {
            let mut manager = focus_state.lock().unwrap_or_else(|e| e.into_inner());
            if manager.is_active() {
                (true, Some(manager.deactivate().status))
            } else {
                (false, manager.activate(&exclude_exes).ok().map(|r| r.status))
            }
        };

        if let Some(boost_state) = app_handle.try_state::<Arc<Mutex<GamingBoostManager>>>() {
            let boost_status = {
                let mut bm = boost_state.lock().unwrap_or_else(|e| e.into_inner());
                if deactivated {
                    bm.revert_boost();
                } else {
                    bm.apply_boost(&exclude_exes);
                }
                bm.status()
            };
            let _ = app_handle.emit("gaming-boost-status", boost_status);
        }

        if deactivated {
            if let Some(trig) = app_handle.try_state::<Arc<AutoTriggerController>>() {
                let _ = app_handle.emit("auto-trigger-status", trig.clear_active_trigger());
            }
            restore_game_crosshair_override(&app_handle);
        }
        switch_audio_for_focus(&app_handle, !deactivated);
        apply_focus_extras(&app_handle, !deactivated);
        sync_recovery_snapshot(&app_handle);
        if let Some(st) = status {
            let _ = app_handle.emit("focus-status-changed", st);
        }
    });
}

fn graceful_shutdown(app: &AppHandle) {
    if let Some(trigger_ctrl) = app.try_state::<Arc<AutoTriggerController>>() {
        trigger_ctrl.shutdown();
    }
    if let Some(focus_state) = app.try_state::<Arc<Mutex<FocusModeManager>>>() {
        let mut manager = focus_state.lock().unwrap_or_else(|e| e.into_inner());
        manager.resume_all_on_exit();
    }
    if let Some(boost_state) = app.try_state::<Arc<Mutex<GamingBoostManager>>>() {
        let mut bm = boost_state.lock().unwrap_or_else(|e| e.into_inner());
        bm.revert_boost();
    }
    switch_audio_for_focus(app, false);
    apply_focus_extras(app, false);
    restore_game_crosshair_override(app);
    let _ = display::restore_game_display_override();
    if let Some(rec) = app.try_state::<Arc<RecoveryManager>>() {
        rec.clear();
    }
    if let Some(rpc) = app.try_state::<Arc<DiscordRpcController>>() {
        rpc.disconnect();
    }
    if let Some(wb) = app.try_state::<Arc<WirelessBatteryController>>() {
        wb.shutdown();
    }
    wireless_battery::detach_battery_bar_on_exit(app);
    if let Some(controller) = app.try_state::<Arc<PollingController>>() {
        controller.shutdown();
    }
    app.exit(0);
}

fn collect_all_excluded_game_exes(
    triggers: &AutoTriggerController,
    games: &Arc<Mutex<GameLibraryManager>>,
) -> HashSet<String> {
    let mut set = triggers.all_trigger_exe_names();
    let lib = games.lock().unwrap_or_else(|e| e.into_inner());
    set.extend(lib.all_game_process_names());
    set
}

fn apply_profile_to_runtime(
    app: &AppHandle,
    profile: &UserProfile,
    focus: &Arc<Mutex<FocusModeManager>>,
    boost: &Arc<Mutex<GamingBoostManager>>,
) -> (FocusModeStatus, GamingBoostStatus) {
    let focus_status = {
        let mut mgr = focus.lock().unwrap_or_else(|e| e.into_inner());
        mgr.apply_profile_targets(profile.targets.clone())
    };
    let boost_status = {
        let mut bm = boost.lock().unwrap_or_else(|e| e.into_inner());
        bm.update_config(profile.boost_config.clone())
    };
    let _ = app.emit("focus-status-changed", &focus_status);
    let _ = app.emit("gaming-boost-status", &boost_status);
    (focus_status, boost_status)
}

// ---------------------------------------------------------------------------
// Tauri IPC Commands — Environment, Monitoring & Gaming Health Score
// ---------------------------------------------------------------------------

#[tauri::command]
fn get_app_environment(controller: State<'_, Arc<PollingController>>) -> AppEnvironmentInfo {
    let status = controller.snapshot();
    AppEnvironmentInfo {
        version: env!("CARGO_PKG_VERSION").to_string(),
        is_elevated: check_is_elevated(),
        polling_active: status.active,
        polling_interval_ms: status.interval_ms,
    }
}

#[tauri::command]
fn get_polling_status(controller: State<'_, Arc<PollingController>>) -> PollingStatusPayload {
    controller.snapshot()
}

#[tauri::command]
fn get_system_snapshot(monitor: State<'_, Arc<Mutex<SystemMonitor>>>) -> SystemSnapshot {
    let mut mon = monitor.lock().unwrap_or_else(|e| e.into_inner());
    mon.snapshot_now()
}

#[tauri::command]
async fn get_gaming_health_summary(
    monitor: State<'_, Arc<Mutex<SystemMonitor>>>,
    boost: State<'_, Arc<Mutex<GamingBoostManager>>>,
) -> Result<GamingHealthSummary, String> {
    let mon_arc = monitor.inner().clone();
    let boost_arc = boost.inner().clone();

    tauri::async_runtime::spawn_blocking(move || {
        let (cpu_brand, total_ram_gb, gpu_name) = {
            let mut mon = mon_arc.lock().unwrap_or_else(|e| e.into_inner());
            let snap = mon.snapshot_now();
            let gname = snap
                .gpu
                .as_ref()
                .map(|g| g.name.clone())
                .unwrap_or_else(|| "Windows Display Adapter".to_string());
            (mon.cpu_brand(), snap.ram_total_gb, gname)
        };

        let tweaks = debloat::get_all_tweaks();
        let is_on = |id: &str| tweaks.iter().any(|t| t.id == id && t.enabled);

        let boost_cfg = {
            let bm = boost_arc.lock().unwrap_or_else(|e| e.into_inner());
            bm.status().config
        };

        let checks = vec![
            GamingHealthCheckItem {
                id: "game_dvr".into(),
                label: "Xbox Game DVR Off".into(),
                passed: is_on("disable_game_dvr"),
                action_tab: "debloat".into(),
                tweak_id: Some("disable_game_dvr".into()),
            },
            GamingHealthCheckItem {
                id: "mmcss".into(),
                label: "MMCSS & Net Priority".into(),
                passed: is_on("mmcss_gaming_priority"),
                action_tab: "debloat".into(),
                tweak_id: Some("mmcss_gaming_priority".into()),
            },
            GamingHealthCheckItem {
                id: "mouse_raw".into(),
                label: "1:1 Raw Mouse".into(),
                passed: is_on("disable_mouse_acceleration"),
                action_tab: "debloat".into(),
                tweak_id: Some("disable_mouse_acceleration".into()),
            },
            GamingHealthCheckItem {
                id: "game_mode_hags".into(),
                label: "Game Mode & HAGS".into(),
                passed: is_on("enable_game_mode_hags"),
                action_tab: "debloat".into(),
                tweak_id: Some("enable_game_mode_hags".into()),
            },
            GamingHealthCheckItem {
                id: "p2p_off".into(),
                label: "No Update P2P Upload".into(),
                passed: is_on("disable_delivery_opt_p2p"),
                action_tab: "debloat".into(),
                tweak_id: Some("disable_delivery_opt_p2p".into()),
            },
            GamingHealthCheckItem {
                id: "telemetry_off".into(),
                label: "Telemetry Minimized".into(),
                passed: is_on("disable_telemetry"),
                action_tab: "debloat".into(),
                tweak_id: Some("disable_telemetry".into()),
            },
            GamingHealthCheckItem {
                id: "dynamic_boost".into(),
                label: "Dynamic Boosts Armed".into(),
                passed: boost_cfg.timer_resolution_05ms && boost_cfg.auto_power_plan,
                action_tab: "focus".into(),
                tweak_id: None,
            },
            GamingHealthCheckItem {
                id: "monitor_hz".into(),
                label: "Monitor at Max Hz".into(),
                passed: !display::list_displays().iter().any(|d| d.suboptimal_hz),
                action_tab: "tools".into(),
                tweak_id: None,
            },
        ];

        let passed_count = checks.iter().filter(|c| c.passed).count();
        let score = ((passed_count as f64 / checks.len() as f64) * 100.0).round() as u32;

        GamingHealthSummary {
            score,
            cpu_brand,
            gpu_name,
            total_ram_gb,
            checks,
        }
    })
    .await
    .map_err(|e| format!("Failed to compute Gaming Health score: {e}"))
}

#[tauri::command]
fn trim_standby_ram(monitor: State<'_, Arc<Mutex<SystemMonitor>>>) -> Result<RamTrimResult, String> {
    let result = monitor::trim_standby_ram()?;
    let mut mon = monitor.lock().unwrap_or_else(|e| e.into_inner());
    mon.reset_delta_baseline();
    Ok(result)
}

// ---------------------------------------------------------------------------
// Tauri IPC Commands — Focus Mode & Gaming Boost
// ---------------------------------------------------------------------------

#[tauri::command]
fn get_focus_status(focus: State<'_, Arc<Mutex<FocusModeManager>>>) -> FocusModeStatus {
    let manager = focus.lock().unwrap_or_else(|e| e.into_inner());
    manager.status()
}

#[tauri::command]
fn get_gaming_boost_status(boost: State<'_, Arc<Mutex<GamingBoostManager>>>) -> GamingBoostStatus {
    let bm = boost.lock().unwrap_or_else(|e| e.into_inner());
    bm.status()
}

#[tauri::command]
fn update_gaming_boost_config(
    app: AppHandle,
    boost: State<'_, Arc<Mutex<GamingBoostManager>>>,
    profiles: State<'_, Arc<Mutex<ProfileManager>>>,
    config: GamingBoostConfig,
) -> GamingBoostStatus {
    let status = {
        let mut bm = boost.lock().unwrap_or_else(|e| e.into_inner());
        bm.update_config(config.clone())
    };
    {
        let mut pm = profiles.lock().unwrap_or_else(|e| e.into_inner());
        pm.sync_active_profile_settings(None, Some(config));
        let _ = app.emit("profiles-changed", pm.snapshot());
    }
    let _ = app.emit("gaming-boost-status", &status);
    status
}

#[tauri::command]
async fn toggle_focus_mode(
    app: AppHandle,
    focus: State<'_, Arc<Mutex<FocusModeManager>>>,
    boost: State<'_, Arc<Mutex<GamingBoostManager>>>,
    triggers: State<'_, Arc<AutoTriggerController>>,
    games: State<'_, Arc<Mutex<GameLibraryManager>>>,
    enable: bool,
) -> Result<FocusToggleResult, String> {
    let focus_arc = focus.inner().clone();
    let boost_arc = boost.inner().clone();
    let triggers_arc = triggers.inner().clone();
    let games_arc = games.inner().clone();
    let app_clone = app.clone();

    tauri::async_runtime::spawn_blocking(move || {
        let exclude_exes = collect_all_excluded_game_exes(&triggers_arc, &games_arc);

        let mut result = {
            let mut manager = focus_arc.lock().unwrap_or_else(|e| e.into_inner());
            if enable {
                manager.activate(&exclude_exes)?
            } else {
                manager.deactivate()
            }
        };

        let boost_status = {
            let mut bm = boost_arc.lock().unwrap_or_else(|e| e.into_inner());
            if enable {
                let notes = bm.apply_boost(&exclude_exes);
                if !notes.is_empty() {
                    result.message = format!("{} [Boosts: {}]", result.message, notes.join(" • "));
                }
            } else {
                bm.revert_boost();
            }
            bm.status()
        };

        if !enable {
            let trigger_status = triggers_arc.clear_active_trigger();
            let _ = app_clone.emit("auto-trigger-status", trigger_status);
            restore_game_crosshair_override(&app_clone);
        }

        switch_audio_for_focus(&app_clone, enable);
        apply_focus_extras(&app_clone, enable);
        sync_recovery_snapshot(&app_clone);

        let _ = app_clone.emit("gaming-boost-status", boost_status);
        let _ = app_clone.emit("focus-status-changed", &result.status);
        Ok(result)
    })
    .await
    .map_err(|e| format!("Internal error while toggling Focus Mode: {e}"))?
}

#[tauri::command]
fn set_focus_target_enabled(
    app: AppHandle,
    focus: State<'_, Arc<Mutex<FocusModeManager>>>,
    profiles: State<'_, Arc<Mutex<ProfileManager>>>,
    exe_name: String,
    enabled: bool,
) -> Result<FocusModeStatus, String> {
    let (status, targets) = {
        let mut manager = focus.lock().unwrap_or_else(|e| e.into_inner());
        let st = manager.set_target_enabled(&exe_name, enabled)?;
        (st, manager.current_targets())
    };
    let mut pm = profiles.lock().unwrap_or_else(|e| e.into_inner());
    pm.sync_active_profile_settings(Some(targets), None);
    let _ = app.emit("profiles-changed", pm.snapshot());
    Ok(status)
}

#[tauri::command]
fn set_focus_target_mode(
    app: AppHandle,
    focus: State<'_, Arc<Mutex<FocusModeManager>>>,
    profiles: State<'_, Arc<Mutex<ProfileManager>>>,
    exe_name: String,
    mode: TargetActionMode,
) -> Result<FocusModeStatus, String> {
    let (status, targets) = {
        let mut manager = focus.lock().unwrap_or_else(|e| e.into_inner());
        let st = manager.set_target_mode(&exe_name, mode)?;
        (st, manager.current_targets())
    };
    let mut pm = profiles.lock().unwrap_or_else(|e| e.into_inner());
    pm.sync_active_profile_settings(Some(targets), None);
    let _ = app.emit("profiles-changed", pm.snapshot());
    Ok(status)
}

#[tauri::command]
fn add_focus_target(
    app: AppHandle,
    focus: State<'_, Arc<Mutex<FocusModeManager>>>,
    profiles: State<'_, Arc<Mutex<ProfileManager>>>,
    exe_name: String,
    label: Option<String>,
    category: Option<String>,
    mode: Option<TargetActionMode>,
) -> Result<FocusModeStatus, String> {
    let (status, targets) = {
        let mut manager = focus.lock().unwrap_or_else(|e| e.into_inner());
        let st = manager.add_target(&exe_name, label, category, mode)?;
        (st, manager.current_targets())
    };
    let mut pm = profiles.lock().unwrap_or_else(|e| e.into_inner());
    pm.sync_active_profile_settings(Some(targets), None);
    let _ = app.emit("profiles-changed", pm.snapshot());
    Ok(status)
}

#[tauri::command]
fn remove_focus_target(
    app: AppHandle,
    focus: State<'_, Arc<Mutex<FocusModeManager>>>,
    profiles: State<'_, Arc<Mutex<ProfileManager>>>,
    exe_name: String,
) -> Result<FocusModeStatus, String> {
    let (status, targets) = {
        let mut manager = focus.lock().unwrap_or_else(|e| e.into_inner());
        let st = manager.remove_target(&exe_name)?;
        (st, manager.current_targets())
    };
    let mut pm = profiles.lock().unwrap_or_else(|e| e.into_inner());
    pm.sync_active_profile_settings(Some(targets), None);
    let _ = app.emit("profiles-changed", pm.snapshot());
    Ok(status)
}

#[tauri::command]
fn list_running_processes(
    focus: State<'_, Arc<Mutex<FocusModeManager>>>,
) -> Vec<RunningProcessGroup> {
    let manager = focus.lock().unwrap_or_else(|e| e.into_inner());
    manager.list_running_processes()
}

// ---------------------------------------------------------------------------
// Tauri IPC Commands — Local Profiles, Identity & App Preferences
// ---------------------------------------------------------------------------

#[tauri::command]
fn get_profiles_state(
    profiles: State<'_, Arc<Mutex<ProfileManager>>>,
) -> ProfilesStateSnapshot {
    let pm = profiles.lock().unwrap_or_else(|e| e.into_inner());
    pm.snapshot()
}

#[tauri::command]
fn switch_profile(
    app: AppHandle,
    profiles: State<'_, Arc<Mutex<ProfileManager>>>,
    focus: State<'_, Arc<Mutex<FocusModeManager>>>,
    boost: State<'_, Arc<Mutex<GamingBoostManager>>>,
    profile_id: String,
) -> Result<ProfilesStateSnapshot, String> {
    let (profile, snapshot) = {
        let mut pm = profiles.lock().unwrap_or_else(|e| e.into_inner());
        let prof = pm.switch_profile(&profile_id)?;
        (prof, pm.snapshot())
    };
    apply_profile_to_runtime(&app, &profile, focus.inner(), boost.inner());
    let _ = app.emit("profiles-changed", &snapshot);
    Ok(snapshot)
}

#[tauri::command]
fn create_profile(
    app: AppHandle,
    profiles: State<'_, Arc<Mutex<ProfileManager>>>,
    focus: State<'_, Arc<Mutex<FocusModeManager>>>,
    boost: State<'_, Arc<Mutex<GamingBoostManager>>>,
    name: String,
    description: Option<String>,
    accent: Option<String>,
) -> Result<ProfilesStateSnapshot, String> {
    let current_targets = {
        let mgr = focus.lock().unwrap_or_else(|e| e.into_inner());
        mgr.current_targets()
    };
    let current_boost = {
        let bm = boost.lock().unwrap_or_else(|e| e.into_inner());
        bm.status().config
    };

    let (profile, snapshot) = {
        let mut pm = profiles.lock().unwrap_or_else(|e| e.into_inner());
        let prof = pm.create_profile(name, description, accent, current_targets, current_boost)?;
        (prof, pm.snapshot())
    };

    apply_profile_to_runtime(&app, &profile, focus.inner(), boost.inner());
    let _ = app.emit("profiles-changed", &snapshot);
    Ok(snapshot)
}

#[tauri::command]
fn update_profile_meta(
    app: AppHandle,
    profiles: State<'_, Arc<Mutex<ProfileManager>>>,
    profile_id: String,
    name: String,
    description: String,
    accent: String,
) -> Result<ProfilesStateSnapshot, String> {
    let snapshot = {
        let mut pm = profiles.lock().unwrap_or_else(|e| e.into_inner());
        pm.update_profile_meta(&profile_id, name, description, accent)?
    };
    let _ = app.emit("profiles-changed", &snapshot);
    Ok(snapshot)
}

#[tauri::command]
fn delete_profile(
    app: AppHandle,
    profiles: State<'_, Arc<Mutex<ProfileManager>>>,
    focus: State<'_, Arc<Mutex<FocusModeManager>>>,
    boost: State<'_, Arc<Mutex<GamingBoostManager>>>,
    profile_id: String,
) -> Result<ProfilesStateSnapshot, String> {
    let (active_profile, snapshot) = {
        let mut pm = profiles.lock().unwrap_or_else(|e| e.into_inner());
        let prof = pm.delete_profile(&profile_id)?;
        (prof, pm.snapshot())
    };
    apply_profile_to_runtime(&app, &active_profile, focus.inner(), boost.inner());
    let _ = app.emit("profiles-changed", &snapshot);
    Ok(snapshot)
}

#[tauri::command]
fn export_profile_json(
    profiles: State<'_, Arc<Mutex<ProfileManager>>>,
    profile_id: String,
) -> Result<String, String> {
    let pm = profiles.lock().unwrap_or_else(|e| e.into_inner());
    pm.export_profile_json(&profile_id)
}

#[tauri::command]
fn import_profile_json(
    app: AppHandle,
    profiles: State<'_, Arc<Mutex<ProfileManager>>>,
    focus: State<'_, Arc<Mutex<FocusModeManager>>>,
    boost: State<'_, Arc<Mutex<GamingBoostManager>>>,
    json_str: String,
) -> Result<ProfilesStateSnapshot, String> {
    let (profile, snapshot) = {
        let mut pm = profiles.lock().unwrap_or_else(|e| e.into_inner());
        let prof = pm.import_profile_json(&json_str)?;
        (prof, pm.snapshot())
    };
    apply_profile_to_runtime(&app, &profile, focus.inner(), boost.inner());
    let _ = app.emit("profiles-changed", &snapshot);
    Ok(snapshot)
}

#[tauri::command]
fn update_user_identity(
    app: AppHandle,
    profiles: State<'_, Arc<Mutex<ProfileManager>>>,
    username: String,
    avatar_data_url: Option<String>,
) -> Result<ProfilesStateSnapshot, String> {
    let snapshot = {
        let mut pm = profiles.lock().unwrap_or_else(|e| e.into_inner());
        pm.update_identity(username, avatar_data_url)?
    };
    let _ = app.emit("profiles-changed", &snapshot);
    Ok(snapshot)
}

#[tauri::command]
fn update_app_preferences(
    app: AppHandle,
    profiles: State<'_, Arc<Mutex<ProfileManager>>>,
    polling: State<'_, Arc<PollingController>>,
    preferences: AppPreferences,
) -> Result<ProfilesStateSnapshot, String> {
    let (prev_prefs, updated_prefs, snapshot) = {
        let mut pm = profiles.lock().unwrap_or_else(|e| e.into_inner());
        let prev = pm.preferences();
        let prefs = pm.update_preferences(preferences)?;
        (prev, prefs, pm.snapshot())
    };

    if updated_prefs.polling_interval_ms != prev_prefs.polling_interval_ms {
        polling.set_interval_ms(&app, updated_prefs.polling_interval_ms);
    }
    if updated_prefs.overlay != prev_prefs.overlay {
        let pos_or_mon_changed = updated_prefs.overlay.position != prev_prefs.overlay.position
            || updated_prefs.overlay.monitor_index != prev_prefs.overlay.monitor_index
            || updated_prefs.overlay.orientation != prev_prefs.overlay.orientation;
        if let Some(overlay) = app.get_webview_window("overlay") {
            let _ = overlay.set_ignore_cursor_events(updated_prefs.overlay.click_through);
            let _ = overlay.emit("overlay-settings-changed", &updated_prefs.overlay);
        }
        if pos_or_mon_changed {
            apply_overlay_layout(&app, &updated_prefs.overlay);
        }
    }
    if updated_prefs.crosshair != prev_prefs.crosshair {
        apply_crosshair_window(&app, &updated_prefs.crosshair);
    }
    if updated_prefs.hotkeys != prev_prefs.hotkeys {
        if let Some(hk) = app.try_state::<Arc<HotkeyController>>() {
            let hk_status = hk.rebind(updated_prefs.hotkeys.clone());
            let _ = app.emit("hotkey-status-changed", &hk_status);
        }
    }
    if updated_prefs.discord_rpc_enabled != prev_prefs.discord_rpc_enabled
        || updated_prefs.discord_app_id != prev_prefs.discord_app_id
    {
        if let Some(rpc) = app.try_state::<Arc<DiscordRpcController>>() {
            let rpc_enabled = updated_prefs.discord_rpc_enabled;
            let rpc_id = updated_prefs.discord_app_id.clone();
            let rpc_arc = rpc.inner().clone();
            std::thread::spawn(move || {
                rpc_arc.configure(rpc_enabled, rpc_id);
            });
        }
    }
    if updated_prefs.wireless_battery != prev_prefs.wireless_battery {
        if let Some(wb) = app.try_state::<Arc<WirelessBatteryController>>() {
            wb.update_settings(updated_prefs.wireless_battery.clone());
        }
    }
    let _ = app.emit("profiles-changed", &snapshot);
    Ok(snapshot)
}

#[tauri::command]
fn get_wireless_battery_snapshot(
    wb: State<'_, Arc<WirelessBatteryController>>,
) -> WirelessBatterySnapshot {
    wb.snapshot()
}

#[tauri::command]
async fn scan_wireless_batteries(
    app: AppHandle,
    wb: State<'_, Arc<WirelessBatteryController>>,
) -> Result<WirelessBatterySnapshot, String> {
    let ctrl = wb.inner().clone();
    tauri::async_runtime::spawn_blocking(move || ctrl.scan_now(&app))
        .await
        .map_err(|e| format!("Wireless battery scan task failed: {}", e))
}

#[tauri::command]
fn update_wireless_battery_settings(
    app: AppHandle,
    profiles: State<'_, Arc<Mutex<ProfileManager>>>,
    wb: State<'_, Arc<WirelessBatteryController>>,
    settings: WirelessBatterySettings,
) -> Result<WirelessBatterySnapshot, String> {
    let clamped = WirelessBatterySettings {
        enabled: settings.enabled,
        show_taskbar_badge: settings.show_taskbar_badge,
        pinned_device_id: settings.pinned_device_id,
        poll_interval_secs: settings.poll_interval_secs.clamp(15, 300),
        low_battery_threshold: settings.low_battery_threshold.clamp(5, 50),
        hide_when_empty: settings.hide_when_empty,
    };
    let snapshot = {
        let mut pm = profiles.lock().unwrap_or_else(|e| e.into_inner());
        let mut prefs = pm.preferences();
        prefs.wireless_battery = clamped.clone();
        let _ = pm.update_preferences(prefs)?;
        pm.snapshot()
    };
    wb.update_settings(clamped);
    let _ = app.emit("profiles-changed", &snapshot);
    Ok(wb.snapshot())
}

#[tauri::command]
fn resize_overlay_window(
    app: AppHandle,
    profiles: State<'_, Arc<Mutex<ProfileManager>>>,
    width: f64,
    height: f64,
    preserve_position: Option<bool>,
) {
    let Some(overlay) = app.get_webview_window("overlay") else {
        return;
    };
    let w = width.clamp(80.0, 1600.0).ceil();
    let h = height.clamp(28.0, 900.0).ceil();
    let _ = overlay.set_size(tauri::LogicalSize::new(w, h));
    if preserve_position.unwrap_or(false) {
        return;
    }
    let settings = {
        let pm = profiles.lock().unwrap_or_else(|e| e.into_inner());
        pm.preferences().overlay
    };
    position_overlay_for_size(&overlay, &settings, w, h);
}

#[tauri::command]
fn preview_crosshair_settings(app: AppHandle, crosshair: CrosshairSettings) {
    if let Some(win) = app.get_webview_window("crosshair") {
        if crosshair.enabled {
            apply_crosshair_position(&win, &crosshair);
            if !win.is_visible().unwrap_or(false) {
                let _ = win.set_shadow(false);
                let _ = win.set_background_color(Some(tauri::window::Color(0, 0, 0, 0)));
                let _ = win.set_ignore_cursor_events(true);
                let _ = win.set_always_on_top(true);
                let _ = win.show();
            }
            let _ = win.emit("crosshair-settings-changed", &crosshair);
        }
    }
}

#[tauri::command]
fn update_crosshair_settings(
    app: AppHandle,
    profiles: State<'_, Arc<Mutex<ProfileManager>>>,
    crosshair: CrosshairSettings,
) -> Result<ProfilesStateSnapshot, String> {
    let (saved, snapshot) = {
        let mut pm = profiles.lock().unwrap_or_else(|e| e.into_inner());
        let ch = pm.update_crosshair(crosshair);
        (ch, pm.snapshot())
    };
    apply_crosshair_window(&app, &saved);
    let _ = app.emit("profiles-changed", &snapshot);
    Ok(snapshot)
}

#[tauri::command]
fn toggle_crosshair_overlay(app: AppHandle) -> bool {
    toggle_crosshair_window(&app);
    if let Some(profiles_state) = app.try_state::<Arc<Mutex<ProfileManager>>>() {
        let pm = profiles_state.lock().unwrap_or_else(|e| e.into_inner());
        pm.preferences().crosshair.enabled
    } else {
        false
    }
}

#[tauri::command]
async fn get_network_adapter_diagnostics() -> Result<Option<NetworkAdapterDiagnostics>, String> {
    tauri::async_runtime::spawn_blocking(network::get_network_adapter_diagnostics)
        .await
        .map_err(|e| format!("Failed to inspect network adapter: {e}"))
}

#[tauri::command]
async fn run_bufferbloat_test() -> Result<BufferbloatResult, String> {
    tauri::async_runtime::spawn_blocking(network::run_bufferbloat_test)
        .await
        .map_err(|e| format!("Bufferbloat test failed: {e}"))?
}

#[tauri::command]
fn get_discord_rpc_status(rpc: State<'_, Arc<DiscordRpcController>>) -> DiscordRpcStatus {
    rpc.status()
}

#[tauri::command]
async fn check_winget_upgrades() -> Result<WingetScanResult, String> {
    tauri::async_runtime::spawn_blocking(winget::check_winget_upgrades)
        .await
        .map_err(|e| format!("Failed to scan winget upgrades: {e}"))
}

#[tauri::command]
async fn upgrade_winget_package(package_id: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || winget::upgrade_winget_package(&package_id))
        .await
        .map_err(|e| format!("Failed to upgrade package: {e}"))?
}

#[tauri::command]
async fn run_hardware_benchmark_suite(
    app: AppHandle,
    mode: String,
    drive: Option<String>,
) -> Result<HardwareBenchSuiteResult, String> {
    let drive_hint = drive.unwrap_or_else(|| "C:\\".to_string());
    tauri::async_runtime::spawn_blocking(move || {
        benchmark::run_hardware_benchmark_suite(&app, &mode, &drive_hint)
    })
    .await
    .map_err(|e| format!("Benchmark failed: {e}"))?
}

#[tauri::command]
async fn list_connected_devices() -> Result<Vec<ConnectedDeviceInfo>, String> {
    tauri::async_runtime::spawn_blocking(display::list_connected_devices)
        .await
        .map_err(|e| format!("Failed to list connected devices: {e}"))
}

#[tauri::command]
fn get_user_records(records: State<'_, Arc<Mutex<UserRecordsManager>>>) -> UserRecordsData {
    let mgr = records.lock().unwrap_or_else(|e| e.into_inner());
    mgr.snapshot()
}

#[tauri::command]
fn save_reaction_pb(
    records: State<'_, Arc<Mutex<UserRecordsManager>>>,
    avg_ms: u32,
    best_single_ms: Option<u32>,
) -> UserRecordsData {
    let mut mgr = records.lock().unwrap_or_else(|e| e.into_inner());
    mgr.record_reaction_run(avg_ms, best_single_ms)
}

#[tauri::command]
fn save_speedtest_record(
    records: State<'_, Arc<Mutex<UserRecordsManager>>>,
    entry: SpeedtestHistoryEntry,
) -> UserRecordsData {
    let mut mgr = records.lock().unwrap_or_else(|e| e.into_inner());
    mgr.add_speedtest_entry(entry)
}

#[tauri::command]
fn clear_speedtest_records(
    records: State<'_, Arc<Mutex<UserRecordsManager>>>,
) -> UserRecordsData {
    let mut mgr = records.lock().unwrap_or_else(|e| e.into_inner());
    mgr.clear_speedtest_history()
}

#[tauri::command]
fn save_benchmark_record(
    records: State<'_, Arc<Mutex<UserRecordsManager>>>,
    record: FullBenchmarkRecord,
) -> UserRecordsData {
    let mut mgr = records.lock().unwrap_or_else(|e| e.into_inner());
    mgr.add_benchmark_record(record)
}

#[tauri::command]
fn clear_benchmark_records(
    records: State<'_, Arc<Mutex<UserRecordsManager>>>,
) -> UserRecordsData {
    let mut mgr = records.lock().unwrap_or_else(|e| e.into_inner());
    mgr.clear_benchmark_history()
}

// ---------------------------------------------------------------------------
// Tauri IPC Commands — Game Library & Top 100 Famous Games Catalog
// ---------------------------------------------------------------------------

#[tauri::command]
fn list_games(games: State<'_, Arc<Mutex<GameLibraryManager>>>) -> Vec<GameEntry> {
    let lib = games.lock().unwrap_or_else(|e| e.into_inner());
    lib.list()
}

#[tauri::command]
fn get_famous_games_catalog() -> Vec<FamousGameCatalogItem> {
    games::get_famous_games_catalog()
}

#[tauri::command]
fn toggle_game_favorite(
    games: State<'_, Arc<Mutex<GameLibraryManager>>>,
    game_id: String,
) -> Result<Vec<GameEntry>, String> {
    let mut lib = games.lock().unwrap_or_else(|e| e.into_inner());
    lib.toggle_favorite(&game_id)
}

#[tauri::command]
async fn scan_installed_games(
    games: State<'_, Arc<Mutex<GameLibraryManager>>>,
) -> Result<ScanGamesResult, String> {
    let games_arc = games.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut lib = games_arc.lock().unwrap_or_else(|e| e.into_inner());
        lib.scan_and_merge()
    })
    .await
    .map_err(|e| format!("Failed to scan installed games: {e}"))
}

#[tauri::command]
fn add_custom_game(
    games: State<'_, Arc<Mutex<GameLibraryManager>>>,
    name: String,
    launch_target: String,
    process_name: Option<String>,
    profile_id: Option<String>,
    cover_url: Option<String>,
) -> Result<Vec<GameEntry>, String> {
    let mut lib = games.lock().unwrap_or_else(|e| e.into_inner());
    lib.add_custom_game(name, launch_target, process_name, profile_id, cover_url)
}

#[tauri::command]
fn update_game_entry(
    games: State<'_, Arc<Mutex<GameLibraryManager>>>,
    game_id: String,
    profile_id: Option<String>,
    process_name: Option<String>,
    cover_url: Option<String>,
) -> Result<Vec<GameEntry>, String> {
    let mut lib = games.lock().unwrap_or_else(|e| e.into_inner());
    lib.update_game(&game_id, profile_id, process_name, cover_url)
}

#[tauri::command]
fn remove_game_entry(
    games: State<'_, Arc<Mutex<GameLibraryManager>>>,
    game_id: String,
) -> Result<Vec<GameEntry>, String> {
    let mut lib = games.lock().unwrap_or_else(|e| e.into_inner());
    lib.remove_game(&game_id)
}

#[tauri::command]
async fn pick_game_executable() -> Result<Option<PickedGameExecutable>, String> {
    tauri::async_runtime::spawn_blocking(games::pick_game_executable)
        .await
        .map_err(|e| format!("Failed to open game file picker: {e}"))?
}

#[tauri::command]
async fn launch_game_with_zeronoise(
    app: AppHandle,
    games: State<'_, Arc<Mutex<GameLibraryManager>>>,
    profiles: State<'_, Arc<Mutex<ProfileManager>>>,
    focus: State<'_, Arc<Mutex<FocusModeManager>>>,
    boost: State<'_, Arc<Mutex<GamingBoostManager>>>,
    triggers: State<'_, Arc<AutoTriggerController>>,
    game_id: String,
) -> Result<LaunchGameResult, String> {
    let games_arc = games.inner().clone();
    let profiles_arc = profiles.inner().clone();
    let focus_arc = focus.inner().clone();
    let boost_arc = boost.inner().clone();
    let triggers_arc = triggers.inner().clone();
    let app_clone = app.clone();

    tauri::async_runtime::spawn_blocking(move || {
        let game = {
            let lib = games_arc.lock().unwrap_or_else(|e| e.into_inner());
            lib.get(&game_id)
                .ok_or_else(|| format!("Game '{game_id}' not found in your library."))?
        };

        let mut applied_profile_name: Option<String> = None;
        if let Some(pid) = &game.profile_id {
            let switched = {
                let mut pm = profiles_arc.lock().unwrap_or_else(|e| e.into_inner());
                pm.switch_profile(pid).ok().map(|p| (p, pm.snapshot()))
            };
            if let Some((prof, snap)) = switched {
                applied_profile_name = Some(prof.name.clone());
                apply_profile_to_runtime(&app_clone, &prof, &focus_arc, &boost_arc);
                let _ = app_clone.emit("profiles-changed", snap);
            }
        }

        let mut exclude_exes = collect_all_excluded_game_exes(&triggers_arc, &games_arc);
        if !game.process_name.is_empty() {
            exclude_exes.insert(safety::normalize_process_name(&game.process_name));
        }

        let focus_status = {
            let mut mgr = focus_arc.lock().unwrap_or_else(|e| e.into_inner());
            if !mgr.is_active() {
                mgr.activate(&exclude_exes)?.status
            } else {
                mgr.status()
            }
        };

        let boost_status = {
            let mut bm = boost_arc.lock().unwrap_or_else(|e| e.into_inner());
            bm.apply_boost(&exclude_exes);
            bm.status()
        };

        if !game.process_name.is_empty() {
            let trig_status = triggers_arc.arm_launched_game(&game.process_name);
            let _ = app_clone.emit("auto-trigger-status", trig_status);
        }

        // Apply temporary per-game display resolution & Hz override if configured
        let mut applied_res_note: Option<String> = None;
        if let (Some(w), Some(h)) = (game.custom_res_width, game.custom_res_height) {
            if let Ok(mode_label) = display::apply_game_display_override(w, h, game.custom_res_hz) {
                applied_res_note = Some(mode_label);
            }
        }

        // Apply per-game crosshair preset if configured
        if let Some(ch_preset) = &game.crosshair_preset {
            apply_game_crosshair_override(&app_clone, ch_preset);
        }

        // Apply per-game Digital Vibrance / Gamma boost if configured
        if let Some(vib) = game.vibrance_boost.filter(|&v| v > 0) {
            let _ = display::apply_game_vibrance_boost(vib);
        }

        switch_audio_for_focus(&app_clone, true);
        apply_focus_extras(&app_clone, true);
        sync_recovery_snapshot(&app_clone);

        games::launch_target_as_user(&game.launch_target, game.launch_args.as_deref())?;

        let updated_game = {
            let mut lib = games_arc.lock().unwrap_or_else(|e| e.into_inner());
            lib.record_launch(&game_id).unwrap_or(game)
        };

        let _ = app_clone.emit("focus-status-changed", &focus_status);
        let _ = app_clone.emit("gaming-boost-status", &boost_status);

        let base_msg = match &applied_profile_name {
            Some(pname) => format!(
                "Launching {} with '{}' profile & gaming boosts active!",
                updated_game.name, pname
            ),
            None => format!(
                "Launching {} with Focus Mode & boosts active!",
                updated_game.name
            ),
        };
        let message = match applied_res_note {
            Some(res_lbl) => format!("{base_msg} Display set to {res_lbl} (auto-restores on exit)."),
            None => base_msg,
        };

        Ok(LaunchGameResult {
            game: updated_game,
            applied_profile: applied_profile_name,
            message,
            focus_status,
            boost_status,
        })
    })
    .await
    .map_err(|e| format!("Failed to launch game: {e}"))?
}

// ---------------------------------------------------------------------------
// Tauri IPC Commands — Tools (Startup Manager, Network/Speedtest, Junk Cleaner)
// ---------------------------------------------------------------------------

#[tauri::command]
async fn list_startup_apps() -> Result<Vec<StartupAppEntry>, String> {
    tauri::async_runtime::spawn_blocking(startup::list_startup_apps)
        .await
        .map_err(|e| format!("Failed to list startup apps: {e}"))
}

#[tauri::command]
async fn set_startup_app_enabled(
    scope: String,
    name: String,
    enable: bool,
) -> Result<Vec<StartupAppEntry>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        startup::set_startup_app_enabled(&scope, &name, enable)
    })
    .await
    .map_err(|e| format!("Failed to update startup app: {e}"))?
}

#[tauri::command]
async fn benchmark_dns_servers() -> Result<Vec<DnsBenchmarkItem>, String> {
    tauri::async_runtime::spawn_blocking(network::benchmark_dns_servers)
        .await
        .map_err(|e| format!("Failed to benchmark DNS servers: {e}"))
}

#[tauri::command]
async fn apply_dns_provider(provider_id: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || network::apply_dns_provider(&provider_id))
        .await
        .map_err(|e| format!("Failed to apply DNS provider: {e}"))?
}

#[tauri::command]
async fn flush_dns_cache() -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(network::flush_dns_cache)
        .await
        .map_err(|e| format!("Failed to flush DNS cache: {e}"))?
}

#[tauri::command]
async fn ping_game_servers() -> Result<Vec<GameServerPingItem>, String> {
    tauri::async_runtime::spawn_blocking(network::ping_game_servers)
        .await
        .map_err(|e| format!("Failed to ping game servers: {e}"))
}

#[tauri::command]
fn start_ping_monitor(app: AppHandle, target_id: String, duration_secs: Option<u32>) {
    network::start_ping_monitor(app, target_id, duration_secs.unwrap_or(30));
}

#[tauri::command]
fn stop_ping_monitor() {
    network::stop_ping_monitor();
}

#[tauri::command]
async fn list_displays() -> Result<Vec<DisplayMonitorInfo>, String> {
    tauri::async_runtime::spawn_blocking(display::list_displays)
        .await
        .map_err(|e| format!("Failed to enumerate monitors: {e}"))
}

#[tauri::command]
async fn set_display_refresh_rate(
    device_name: String,
    target_hz: u32,
) -> Result<Vec<DisplayMonitorInfo>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        display::set_display_refresh_rate(&device_name, target_hz)
    })
    .await
    .map_err(|e| format!("Failed to change monitor refresh rate: {e}"))?
}

#[tauri::command]
async fn list_primary_display_modes() -> Result<Vec<DisplayModePreset>, String> {
    tauri::async_runtime::spawn_blocking(display::list_primary_display_modes)
        .await
        .map_err(|e| format!("Failed to list display modes: {e}"))
}

#[tauri::command]
fn set_game_display_override(
    games: State<'_, Arc<Mutex<GameLibraryManager>>>,
    game_id: String,
    width: Option<u32>,
    height: Option<u32>,
    hz: Option<u32>,
) -> Result<Vec<GameEntry>, String> {
    let mut lib = games.lock().unwrap_or_else(|e| e.into_inner());
    lib.set_display_override(&game_id, width, height, hz)
}

#[tauri::command]
async fn restore_display_mode_now() -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(display::restore_game_display_override)
        .await
        .map_err(|e| format!("Failed to restore display mode: {e}"))
}

#[tauri::command]
fn list_game_sessions(
    games: State<'_, Arc<Mutex<GameLibraryManager>>>,
) -> Vec<GameSessionRecord> {
    let lib = games.lock().unwrap_or_else(|e| e.into_inner());
    lib.list_sessions()
}

#[tauri::command]
fn clear_game_sessions(
    games: State<'_, Arc<Mutex<GameLibraryManager>>>,
) -> Vec<GameSessionRecord> {
    let mut lib = games.lock().unwrap_or_else(|e| e.into_inner());
    lib.clear_sessions()
}

#[tauri::command]
async fn scan_bandwidth_hogs() -> Result<Vec<ProcessBandwidthItem>, String> {
    tauri::async_runtime::spawn_blocking(monitor::scan_bandwidth_hogs)
        .await
        .map_err(|e| format!("Failed to scan disk & network activity: {e}"))
}

#[tauri::command]
async fn list_recent_crash_events() -> Result<Vec<CrashEventEntry>, String> {
    tauri::async_runtime::spawn_blocking(security::list_recent_crash_events)
        .await
        .map_err(|e| format!("Failed to read Windows crash logs: {e}"))
}

#[tauri::command]
async fn get_power_manager_state() -> Result<PowerManagerState, String> {
    tauri::async_runtime::spawn_blocking(power::get_power_manager_state)
        .await
        .map_err(|e| format!("Failed to query power plans: {e}"))
}

#[tauri::command]
async fn set_active_power_plan(guid: String) -> Result<PowerManagerState, String> {
    tauri::async_runtime::spawn_blocking(move || power::set_active_power_plan(&guid))
        .await
        .map_err(|e| format!("Failed to switch power plan: {e}"))?
}

#[tauri::command]
async fn unlock_ultimate_performance() -> Result<PowerManagerState, String> {
    tauri::async_runtime::spawn_blocking(power::unlock_ultimate_performance)
        .await
        .map_err(|e| format!("Failed to unlock Ultimate Performance: {e}"))?
}

#[tauri::command]
async fn set_cpu_power_profile(mode: String) -> Result<PowerManagerState, String> {
    tauri::async_runtime::spawn_blocking(move || power::set_cpu_power_profile(&mode))
        .await
        .map_err(|e| format!("Failed to apply CPU power profile: {e}"))?
}

#[tauri::command]
async fn list_audio_devices() -> Result<Vec<AudioDeviceInfo>, String> {
    tauri::async_runtime::spawn_blocking(audio::list_audio_devices)
        .await
        .map_err(|e| format!("Failed to enumerate audio outputs: {e}"))?
}

#[tauri::command]
async fn set_default_audio_device(device_id: String) -> Result<Vec<AudioDeviceInfo>, String> {
    tauri::async_runtime::spawn_blocking(move || audio::set_default_audio_device(&device_id))
        .await
        .map_err(|e| format!("Failed to switch audio output: {e}"))?
}

#[tauri::command]
async fn list_audio_sessions() -> Result<Vec<AudioSessionInfo>, String> {
    tauri::async_runtime::spawn_blocking(audio::list_audio_sessions)
        .await
        .map_err(|e| format!("Failed to read audio mixer sessions: {e}"))?
}

#[tauri::command]
async fn update_audio_session(
    pid: u32,
    volume_percent: Option<u32>,
    muted: Option<bool>,
) -> Result<Vec<AudioSessionInfo>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        audio::update_audio_session(pid, volume_percent, muted)
    })
    .await
    .map_err(|e| format!("Failed to update app volume: {e}"))?
}

#[tauri::command]
async fn list_storage_drives() -> Result<Vec<DiskDriveInfo>, String> {
    tauri::async_runtime::spawn_blocking(storage::list_storage_drives)
        .await
        .map_err(|e| format!("Failed to read disk drives: {e}"))
}

#[tauri::command]
async fn list_physical_disk_health() -> Result<Vec<PhysicalDiskHealth>, String> {
    tauri::async_runtime::spawn_blocking(storage::list_physical_disk_health)
        .await
        .map_err(|e| format!("Failed to query S.M.A.R.T. disk health: {e}"))
}

#[tauri::command]
async fn run_ssd_retrim(drive_letter: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || storage::run_ssd_retrim(&drive_letter))
        .await
        .map_err(|e| format!("Failed to run SSD TRIM: {e}"))?
}

#[tauri::command]
async fn get_hardware_rig_specs() -> Result<HardwareRigSpecs, String> {
    tauri::async_runtime::spawn_blocking(specs::get_hardware_rig_specs)
        .await
        .map_err(|e| format!("Failed to query hardware specs: {e}"))
}

// ============================================================================
// Hook Shield (ZeroHook-inspired, 100% reversible, anti-cheat safe)
// ============================================================================

#[tauri::command]
async fn get_hook_shield_overview() -> Result<zerohook::HookShieldOverview, String> {
    tauri::async_runtime::spawn_blocking(zerohook::get_hook_shield_overview)
        .await
        .map_err(|e| format!("Failed to scan overlay hooks: {e}"))
}

#[tauri::command]
async fn toggle_overlay_dll_block(
    full_path: String,
    block: bool,
) -> Result<zerohook::HookShieldOverview, String> {
    tauri::async_runtime::spawn_blocking(move || {
        zerohook::toggle_overlay_dll_block(&full_path, block)
    })
    .await
    .map_err(|e| format!("Failed to update DLL block: {e}"))?
}

#[tauri::command]
async fn toggle_overlay_dll_exclusion(
    full_path: String,
    excluded: bool,
) -> Result<zerohook::HookShieldOverview, String> {
    tauri::async_runtime::spawn_blocking(move || {
        zerohook::toggle_overlay_dll_exclusion(&full_path, excluded)
    })
    .await
    .map_err(|e| format!("Failed to update DLL exclusion: {e}"))?
}

#[tauri::command]
async fn toggle_vulkan_layer(
    hive: String,
    manifest_path: String,
    disable: bool,
) -> Result<zerohook::HookShieldOverview, String> {
    tauri::async_runtime::spawn_blocking(move || {
        zerohook::toggle_vulkan_layer(&hive, &manifest_path, disable)
    })
    .await
    .map_err(|e| format!("Failed to update Vulkan layer: {e}"))?
}

#[tauri::command]
async fn apply_all_hook_blocks(block: bool) -> Result<zerohook::HookShieldOverview, String> {
    tauri::async_runtime::spawn_blocking(move || zerohook::apply_all_hook_blocks(block))
        .await
        .map_err(|e| format!("Failed to apply hook blocks: {e}"))?
}

#[tauri::command]
async fn list_defender_exclusions() -> Result<zerohook::DefenderExclusionsSnapshot, String> {
    tauri::async_runtime::spawn_blocking(zerohook::list_defender_exclusions)
        .await
        .map_err(|e| format!("Failed to list Defender exclusions: {e}"))
}

#[tauri::command]
async fn add_defender_exclusion(
    kind: String,
    value: String,
) -> Result<zerohook::DefenderExclusionsSnapshot, String> {
    tauri::async_runtime::spawn_blocking(move || zerohook::add_defender_exclusion(&kind, &value))
        .await
        .map_err(|e| format!("Failed to add Defender exclusion: {e}"))?
}

#[tauri::command]
async fn remove_defender_exclusion(
    kind: String,
    value: String,
) -> Result<zerohook::DefenderExclusionsSnapshot, String> {
    tauri::async_runtime::spawn_blocking(move || {
        zerohook::remove_defender_exclusion(&kind, &value)
    })
    .await
    .map_err(|e| format!("Failed to remove Defender exclusion: {e}"))?
}

#[tauri::command]
async fn remove_all_zeronoise_defender_exclusions(
) -> Result<zerohook::DefenderExclusionsSnapshot, String> {
    tauri::async_runtime::spawn_blocking(zerohook::remove_all_zeronoise_defender_exclusions)
        .await
        .map_err(|e| format!("Failed to remove ZeroNoise Defender exclusions: {e}"))?
}

#[tauri::command]
async fn get_fth_status() -> Result<zerohook::FthStatusSnapshot, String> {
    tauri::async_runtime::spawn_blocking(zerohook::get_fth_status)
        .await
        .map_err(|e| format!("Failed to query FTH status: {e}"))
}

#[tauri::command]
async fn clear_fth_tracked_apps() -> Result<zerohook::FthStatusSnapshot, String> {
    tauri::async_runtime::spawn_blocking(zerohook::clear_fth_tracked_apps)
        .await
        .map_err(|e| format!("Failed to clear FTH tracked apps: {e}"))?
}

#[tauri::command]
async fn set_fth_enabled(enabled: bool) -> Result<zerohook::FthStatusSnapshot, String> {
    tauri::async_runtime::spawn_blocking(move || zerohook::set_fth_enabled(enabled))
        .await
        .map_err(|e| format!("Failed to update FTH setting: {e}"))?
}

#[tauri::command]
async fn list_game_mode_entries() -> Result<zerohook::GameModeListSnapshot, String> {
    tauri::async_runtime::spawn_blocking(zerohook::list_game_mode_entries)
        .await
        .map_err(|e| format!("Failed to list Windows Game Mode entries: {e}"))
}

#[tauri::command]
async fn add_game_mode_entry(
    exe_path: String,
    title: String,
) -> Result<zerohook::GameModeListSnapshot, String> {
    tauri::async_runtime::spawn_blocking(move || zerohook::add_game_mode_entry(&exe_path, &title))
        .await
        .map_err(|e| format!("Failed to add Game Mode entry: {e}"))?
}

#[tauri::command]
async fn remove_game_mode_entry(subkey: String) -> Result<zerohook::GameModeListSnapshot, String> {
    tauri::async_runtime::spawn_blocking(move || zerohook::remove_game_mode_entry(&subkey))
        .await
        .map_err(|e| format!("Failed to remove Game Mode entry: {e}"))?
}

#[tauri::command]
async fn cleanup_uninstalled_game_mode_entries() -> Result<zerohook::GameModeListSnapshot, String> {
    tauri::async_runtime::spawn_blocking(zerohook::cleanup_uninstalled_game_mode_entries)
        .await
        .map_err(|e| format!("Failed to clean Game Mode list: {e}"))?
}

#[tauri::command]
async fn list_vendor_bloat_services() -> Result<Vec<zerohook::VendorServiceItem>, String> {
    tauri::async_runtime::spawn_blocking(zerohook::list_vendor_bloat_services)
        .await
        .map_err(|e| format!("Failed to list vendor services: {e}"))
}

#[tauri::command]
async fn toggle_vendor_bloat_service(
    service_name: String,
    block: bool,
) -> Result<Vec<zerohook::VendorServiceItem>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        zerohook::toggle_vendor_bloat_service(&service_name, block)
    })
    .await
    .map_err(|e| format!("Failed to toggle vendor service: {e}"))?
}

#[tauri::command]
async fn list_inspectable_processes(
    games: State<'_, Arc<Mutex<GameLibraryManager>>>,
) -> Result<Vec<zerohook::RunningProcessOption>, String> {
    let entries = games.lock().unwrap_or_else(|e| e.into_inner()).list();
    tauri::async_runtime::spawn_blocking(move || zerohook::list_inspectable_processes(&entries))
        .await
        .map_err(|e| format!("Failed to list running processes: {e}"))
}

#[tauri::command]
async fn inspect_process_hooks(
    pid: u32,
    exe_name: String,
) -> Result<zerohook::LiveHookScanResult, String> {
    tauri::async_runtime::spawn_blocking(move || zerohook::inspect_process_hooks(pid, &exe_name))
        .await
        .map_err(|e| format!("Failed to inspect process hooks: {e}"))?
}

// ============================================================================
// RGB Studio (OpenRGB SDK TCP + Windows 11 Dynamic Lighting)
// ============================================================================

#[tauri::command]
async fn get_rgb_studio_snapshot() -> Result<rgb::RgbStudioSnapshot, String> {
    tauri::async_runtime::spawn_blocking(rgb::get_rgb_studio_snapshot)
        .await
        .map_err(|e| format!("Failed to scan RGB devices: {e}"))
}

#[tauri::command]
async fn apply_rgb_settings(
    color_hex: String,
    brightness: u8,
    effect: String,
    controller_index: Option<u32>,
    stealth_on_focus: Option<bool>,
    sync_dynamic_lighting: Option<bool>,
) -> Result<rgb::RgbStudioSnapshot, String> {
    tauri::async_runtime::spawn_blocking(move || {
        rgb::apply_rgb_settings(
            color_hex,
            brightness,
            effect,
            controller_index,
            stealth_on_focus,
            sync_dynamic_lighting,
        )
    })
    .await
    .map_err(|e| format!("Failed to apply RGB settings: {e}"))?
}

#[tauri::command]
async fn launch_openrgb_sdk_server() -> Result<rgb::RgbStudioSnapshot, String> {
    tauri::async_runtime::spawn_blocking(rgb::launch_openrgb_sdk_server)
        .await
        .map_err(|e| format!("Failed to launch OpenRGB SDK: {e}"))?
}

#[tauri::command]
async fn install_openrgb_via_winget() -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(rgb::install_openrgb_via_winget)
        .await
        .map_err(|e| format!("Failed to install OpenRGB: {e}"))?
}

#[tauri::command]
async fn export_pc_report_html(
    records: State<'_, Arc<Mutex<UserRecordsManager>>>,
    profiles: State<'_, Arc<Mutex<ProfileManager>>>,
) -> Result<String, String> {
    let latest_bench = {
        let mgr = records.lock().unwrap_or_else(|e| e.into_inner());
        mgr.snapshot().benchmark_history.into_iter().next()
    };
    let privacy = {
        let pm = profiles.lock().unwrap_or_else(|e| e.into_inner());
        pm.preferences().privacy_mode
    };
    tauri::async_runtime::spawn_blocking(move || {
        specs::export_full_pc_report_html(latest_bench.as_ref(), privacy)
    })
    .await
    .map_err(|e| format!("Failed to export HTML report: {e}"))?
}

#[tauri::command]
async fn get_security_readiness() -> Result<SecurityReadinessReport, String> {
    tauri::async_runtime::spawn_blocking(security::get_security_readiness)
        .await
        .map_err(|e| format!("Failed to inspect security readiness: {e}"))
}

#[tauri::command]
async fn list_config_backups() -> Result<ConfigBackupsOverview, String> {
    tauri::async_runtime::spawn_blocking(backups::list_config_backups)
        .await
        .map_err(|e| format!("Failed to list config backups: {e}"))
}

#[tauri::command]
async fn create_config_backup(target_id: String) -> Result<ConfigBackupsOverview, String> {
    tauri::async_runtime::spawn_blocking(move || backups::create_config_backup(&target_id))
        .await
        .map_err(|e| format!("Failed to create config backup: {e}"))?
}

#[tauri::command]
async fn restore_config_backup(file_name: String) -> Result<RestoreBackupResult, String> {
    tauri::async_runtime::spawn_blocking(move || backups::restore_config_backup(&file_name))
        .await
        .map_err(|e| format!("Failed to restore config backup: {e}"))?
}

#[tauri::command]
fn get_hotkey_status(hotkeys: State<'_, Arc<HotkeyController>>) -> HotkeyStatusSnapshot {
    hotkeys.status()
}

#[tauri::command]
fn get_last_recovery_report(recovery: State<'_, Arc<RecoveryManager>>) -> Option<RecoveryReport> {
    recovery.take_last_report()
}

#[tauri::command]
fn list_monitor_targets(app: AppHandle) -> Vec<MonitorTargetInfo> {
    let Some(win) = app.get_webview_window("main") else {
        return Vec::new();
    };
    let primary_name = win
        .primary_monitor()
        .ok()
        .flatten()
        .and_then(|m| m.name().cloned());
    let Ok(monitors) = win.available_monitors() else {
        return Vec::new();
    };
    monitors
        .into_iter()
        .enumerate()
        .map(|(index, m)| {
            let size = m.size();
            let raw_name = m
                .name()
                .cloned()
                .unwrap_or_else(|| format!("Monitor {}", index + 1));
            let is_primary = primary_name
                .as_deref()
                .map(|p| p == raw_name.as_str())
                .unwrap_or(index == 0);
            MonitorTargetInfo {
                index,
                name: format!(
                    "Display {} ({}x{}){}",
                    index + 1,
                    size.width,
                    size.height,
                    if is_primary { " — Primary" } else { "" }
                ),
                width: size.width,
                height: size.height,
                is_primary,
            }
        })
        .collect()
}

#[tauri::command]
fn set_game_crosshair_preset(
    app: AppHandle,
    games: State<'_, Arc<Mutex<GameLibraryManager>>>,
    game_id: String,
    preset: Option<String>,
) -> Result<Vec<GameEntry>, String> {
    let updated = {
        let mut lib = games.lock().unwrap_or_else(|e| e.into_inner());
        lib.set_crosshair_preset(&game_id, preset)?
    };
    let _ = app.emit("games-updated", &updated);
    Ok(updated)
}

#[tauri::command]
async fn quick_ping_ms() -> Option<u32> {
    tauri::async_runtime::spawn_blocking(|| {
        use std::net::{SocketAddr, TcpStream};
        use std::time::Instant;
        let addr: SocketAddr = "1.1.1.1:443".parse().ok()?;
        let t0 = Instant::now();
        TcpStream::connect_timeout(&addr, Duration::from_millis(1200)).ok()?;
        Some(t0.elapsed().as_millis().min(9999) as u32)
    })
    .await
    .ok()
    .flatten()
}

// ---------------------------------------------------------------------------
// v1.4.0 Pro Suite Tauri Commands
// ---------------------------------------------------------------------------

#[tauri::command]
async fn list_nic_gaming_tweaks() -> Result<Vec<v14_features::NicTweakItem>, String> {
    tauri::async_runtime::spawn_blocking(v14_features::list_nic_gaming_tweaks)
        .await
        .map_err(|e| format!("Failed to inspect NIC properties: {e}"))
}

#[tauri::command]
async fn set_nic_gaming_tweak(
    adapter_name: String,
    registry_keyword: String,
    optimize: bool,
) -> Result<Vec<v14_features::NicTweakItem>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        v14_features::set_nic_gaming_tweak(&adapter_name, &registry_keyword, optimize)
    })
    .await
    .map_err(|e| format!("Failed to update NIC property: {e}"))?
}

#[tauri::command]
async fn run_route_trace(
    host: String,
    label: String,
) -> Result<v14_features::RouteTraceReport, String> {
    tauri::async_runtime::spawn_blocking(move || v14_features::run_route_trace(&host, &label))
        .await
        .map_err(|e| format!("Route trace failed: {e}"))?
}

#[tauri::command]
async fn get_usb_power_status() -> Result<v14_features::UsbPowerStatus, String> {
    tauri::async_runtime::spawn_blocking(v14_features::get_usb_power_status)
        .await
        .map_err(|e| format!("Failed to inspect USB power: {e}"))
}

#[tauri::command]
async fn set_usb_selective_suspend(
    disable_suspend: bool,
) -> Result<v14_features::UsbPowerStatus, String> {
    tauri::async_runtime::spawn_blocking(move || {
        v14_features::set_usb_selective_suspend(disable_suspend)
    })
    .await
    .map_err(|e| format!("Failed to update USB selective suspend: {e}"))?
}

#[tauri::command]
async fn audit_game_configs() -> Result<Vec<v14_features::GameConfigFinding>, String> {
    tauri::async_runtime::spawn_blocking(v14_features::audit_game_configs)
        .await
        .map_err(|e| format!("Failed to audit game configs: {e}"))
}

#[tauri::command]
async fn scan_big_files_and_clips() -> Result<Vec<v14_features::MediaBigFileItem>, String> {
    tauri::async_runtime::spawn_blocking(v14_features::scan_big_files_and_clips)
        .await
        .map_err(|e| format!("Failed to scan clips and large files: {e}"))
}

#[tauri::command]
async fn delete_media_file(full_path: String) -> Result<Vec<v14_features::MediaBigFileItem>, String> {
    tauri::async_runtime::spawn_blocking(move || v14_features::delete_media_file(&full_path))
        .await
        .map_err(|e| format!("Failed to delete file: {e}"))?
}

#[tauri::command]
async fn check_gpu_driver_status() -> Result<v14_features::GpuDriverStatus, String> {
    tauri::async_runtime::spawn_blocking(v14_features::check_gpu_driver_status)
        .await
        .map_err(|e| format!("Failed to inspect GPU driver: {e}"))
}

#[tauri::command]
fn get_laptop_power_info() -> v14_features::LaptopPowerInfo {
    v14_features::get_laptop_power_info()
}

#[tauri::command]
fn set_game_extra_options(
    app: AppHandle,
    games: State<'_, Arc<Mutex<GameLibraryManager>>>,
    game_id: String,
    launch_args: Option<String>,
    vibrance_boost: Option<u8>,
) -> Result<Vec<GameEntry>, String> {
    let updated = {
        let mut lib = games.lock().unwrap_or_else(|e| e.into_inner());
        lib.set_extra_options(&game_id, launch_args, vibrance_boost)?
    };
    let _ = app.emit("games-updated", &updated);
    Ok(updated)
}

#[tauri::command]
fn swap_crosshair_preset(
    app: AppHandle,
    profiles: State<'_, Arc<Mutex<ProfileManager>>>,
) -> Result<ProfilesStateSnapshot, String> {
    const VALID_PRESETS: &[&str] = &[
        "CS2 Pro Static",
        "VALORANT Cyan Dot",
        "T-Shape Headshot",
        "Sniper Circle + Dot",
        "Tactical Chevron",
        "Neon X-Cross",
    ];
    let (saved, snapshot) = {
        let mut pm = profiles.lock().unwrap_or_else(|e| e.into_inner());
        let cur = pm.preferences().crosshair;
        let mut next_name = cur
            .secondary_preset
            .clone()
            .filter(|s| VALID_PRESETS.contains(&s.as_str()))
            .unwrap_or_else(|| "VALORANT Cyan Dot".to_string());
        if next_name == cur.preset_name {
            next_name = VALID_PRESETS
                .iter()
                .find(|&&p| p != cur.preset_name)
                .copied()
                .unwrap_or("VALORANT Cyan Dot")
                .to_string();
        }
        let next_secondary = if VALID_PRESETS.contains(&cur.preset_name.as_str())
            && cur.preset_name != next_name
        {
            cur.preset_name.clone()
        } else {
            VALID_PRESETS
                .iter()
                .find(|&&p| p != next_name)
                .copied()
                .unwrap_or("CS2 Pro Static")
                .to_string()
        };
        let mut base = CrosshairSettings {
            enabled: cur.enabled,
            monitor_index: cur.monitor_index,
            offset_x: cur.offset_x,
            offset_y: cur.offset_y,
            ads_auto_hide: cur.ads_auto_hide,
            secondary_preset: Some(next_secondary),
            ..CrosshairSettings::default()
        };
        base = build_preset_crosshair(&base, &next_name);
        base.enabled = cur.enabled;
        let saved = pm.update_crosshair(base);
        (saved, pm.snapshot())
    };
    apply_crosshair_window(&app, &saved);
    let _ = app.emit("profiles-changed", &snapshot);
    Ok(snapshot)
}

#[tauri::command]
fn export_full_config_json(
    profiles: State<'_, Arc<Mutex<ProfileManager>>>,
) -> Result<String, String> {
    let pm = profiles.lock().unwrap_or_else(|e| e.into_inner());
    pm.export_full_config_json()
}

#[tauri::command]
fn import_full_config_json(
    app: AppHandle,
    profiles: State<'_, Arc<Mutex<ProfileManager>>>,
    polling: State<'_, Arc<PollingController>>,
    raw_json: String,
) -> Result<ProfilesStateSnapshot, String> {
    let snapshot = {
        let mut pm = profiles.lock().unwrap_or_else(|e| e.into_inner());
        pm.import_full_config_json(&raw_json)?
    };
    polling.set_interval_ms(&app, snapshot.preferences.polling_interval_ms);
    apply_overlay_layout(&app, &snapshot.preferences.overlay);
    apply_crosshair_window(&app, &snapshot.preferences.crosshair);
    if let Some(hk) = app.try_state::<Arc<HotkeyController>>() {
        let st = hk.rebind(snapshot.preferences.hotkeys.clone());
        let _ = app.emit("hotkey-status-changed", &st);
    }
    let _ = app.emit("profiles-changed", &snapshot);
    Ok(snapshot)
}

#[tauri::command]
async fn add_custom_backup_folder() -> Result<Option<ConfigBackupsOverview>, String> {
    tauri::async_runtime::spawn_blocking(backups::add_custom_backup_folder)
        .await
        .map_err(|e| format!("Failed to add backup folder: {e}"))?
}

#[tauri::command]
async fn delete_backup_archive(file_name: String) -> Result<ConfigBackupsOverview, String> {
    tauri::async_runtime::spawn_blocking(move || backups::delete_backup_archive(&file_name))
        .await
        .map_err(|e| format!("Failed to delete backup: {e}"))?
}

#[tauri::command]
fn open_backups_folder() -> Result<(), String> {
    backups::open_backups_folder()
}

#[tauri::command]
async fn run_speedtest(app: AppHandle) -> Result<SpeedtestResult, String> {
    tauri::async_runtime::spawn_blocking(move || network::run_speedtest_live(&app))
        .await
        .map_err(|e| format!("Speedtest interrupted: {e}"))?
}

#[tauri::command]
async fn scan_cleanable_junk() -> Result<Vec<CleanCategoryInfo>, String> {
    tauri::async_runtime::spawn_blocking(cleaner::scan_cleanable_junk)
        .await
        .map_err(|e| format!("Failed to scan temp & shader caches: {e}"))
}

#[tauri::command]
async fn run_safe_cleanup(category_ids: Vec<String>) -> Result<CleanExecutionResult, String> {
    tauri::async_runtime::spawn_blocking(move || cleaner::run_safe_cleanup(category_ids))
        .await
        .map_err(|e| format!("Cleanup failed: {e}"))?
}

// ---------------------------------------------------------------------------
// Tauri IPC Commands — Safe Reversible Debloat & Gaming Registry
// ---------------------------------------------------------------------------

#[tauri::command]
async fn get_debloat_tweaks() -> Result<Vec<DebloatTweakStatus>, String> {
    tauri::async_runtime::spawn_blocking(debloat::get_all_tweaks)
        .await
        .map_err(|e| format!("Failed to read Registry state: {e}"))
}

#[tauri::command]
async fn set_debloat_tweak(
    tweak_id: String,
    enable: bool,
) -> Result<Vec<DebloatTweakStatus>, String> {
    tauri::async_runtime::spawn_blocking(move || debloat::set_tweak(&tweak_id, enable))
        .await
        .map_err(|e| format!("Failed to apply tweak: {e}"))?
}

#[tauri::command]
async fn apply_all_gaming_tweaks() -> Result<Vec<DebloatTweakStatus>, String> {
    tauri::async_runtime::spawn_blocking(debloat::apply_all_gaming_tweaks)
        .await
        .map_err(|e| format!("Failed to apply gaming tweaks: {e}"))?
}

#[tauri::command]
async fn restart_windows_explorer() -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(debloat::restart_windows_explorer)
        .await
        .map_err(|e| format!("Failed to restart Windows Explorer: {e}"))?
}

#[tauri::command]
async fn create_restore_point(description: Option<String>) -> Result<RestorePointResult, String> {
    tauri::async_runtime::spawn_blocking(move || debloat::create_restore_point(description))
        .await
        .map_err(|e| format!("Failed to create Restore Point: {e}"))?
}

#[tauri::command]
async fn list_safe_appx_packages() -> Result<Vec<AppxPackageInfo>, String> {
    tauri::async_runtime::spawn_blocking(debloat::list_safe_appx_packages)
        .await
        .map_err(|e| format!("Failed to list Appx packages: {e}"))?
}

#[tauri::command]
async fn remove_safe_appx_packages(
    package_names: Vec<String>,
) -> Result<AppxRemovalResult, String> {
    tauri::async_runtime::spawn_blocking(move || debloat::remove_safe_appx_packages(package_names))
        .await
        .map_err(|e| format!("Failed to remove Appx packages: {e}"))?
}

// ---------------------------------------------------------------------------
// Tauri IPC Commands — Auto-Trigger, Mini Overlay & Window/Tray
// ---------------------------------------------------------------------------

#[tauri::command]
fn get_auto_trigger_status(
    triggers: State<'_, Arc<AutoTriggerController>>,
) -> AutoTriggerStatus {
    triggers.status()
}

#[tauri::command]
fn set_auto_trigger_enabled(
    app: AppHandle,
    triggers: State<'_, Arc<AutoTriggerController>>,
    enabled: bool,
) -> AutoTriggerStatus {
    let status = triggers.set_enabled(enabled);
    let _ = app.emit("auto-trigger-status", &status);
    status
}

#[tauri::command]
fn add_auto_trigger(
    app: AppHandle,
    triggers: State<'_, Arc<AutoTriggerController>>,
    exe_name: String,
    label: Option<String>,
) -> Result<AutoTriggerStatus, String> {
    let status = triggers.add_trigger(&exe_name, label)?;
    let _ = app.emit("auto-trigger-status", &status);
    Ok(status)
}

#[tauri::command]
fn set_auto_trigger_item_enabled(
    app: AppHandle,
    triggers: State<'_, Arc<AutoTriggerController>>,
    exe_name: String,
    enabled: bool,
) -> Result<AutoTriggerStatus, String> {
    let status = triggers.set_item_enabled(&exe_name, enabled)?;
    let _ = app.emit("auto-trigger-status", &status);
    Ok(status)
}

#[tauri::command]
fn remove_auto_trigger(
    app: AppHandle,
    triggers: State<'_, Arc<AutoTriggerController>>,
    exe_name: String,
) -> Result<AutoTriggerStatus, String> {
    let status = triggers.remove_trigger(&exe_name)?;
    let _ = app.emit("auto-trigger-status", &status);
    Ok(status)
}

#[tauri::command]
async fn pick_exe_file() -> Result<Option<PickedExecutable>, String> {
    tauri::async_runtime::spawn_blocking(auto_trigger::pick_exe_file)
        .await
        .map_err(|e| format!("Failed to open executable picker: {e}"))?
}

#[tauri::command]
fn toggle_mini_overlay(app: AppHandle) {
    toggle_overlay_window(&app);
}

#[tauri::command]
fn hide_mini_overlay(app: AppHandle) {
    hide_overlay_window(&app);
}

#[tauri::command]
fn open_main_window(app: AppHandle) {
    show_main_window(&app);
}

#[tauri::command]
fn hide_to_tray(app: AppHandle) {
    hide_main_window_to_tray(&app);
}

#[tauri::command]
fn quit_app(app: AppHandle) {
    rgb::shutdown_rgb_sdks();
    graceful_shutdown(&app);
}

// ---------------------------------------------------------------------------
// Zero-CPU Background Polling Thread (Delta-Only Emission)
// ---------------------------------------------------------------------------

fn start_polling_loop(
    app: AppHandle,
    controller: Arc<PollingController>,
    monitor: Arc<Mutex<SystemMonitor>>,
) {
    std::thread::Builder::new()
        .name("zeronoise-poller".into())
        .spawn(move || {
            let mut last_auto_ram_trim = std::time::Instant::now()
                .checked_sub(Duration::from_secs(120))
                .unwrap_or_else(std::time::Instant::now);

            loop {
            let (tick_count, interval_ms, needs_full_sync) = {
                let mut guard = controller.inner.lock().unwrap_or_else(|e| e.into_inner());

                while !guard.is_active() && !guard.shutdown {
                    guard = controller
                        .wakeup
                        .wait(guard)
                        .unwrap_or_else(|e| e.into_inner());
                }

                if guard.shutdown {
                    break;
                }

                guard.tick_count = guard.tick_count.saturating_add(1);
                let sync = guard.needs_full_sync;
                guard.needs_full_sync = false;
                (guard.tick_count, guard.interval_ms, sync)
            };

            let delta: MetricsDelta = {
                let mut mon = monitor.lock().unwrap_or_else(|e| e.into_inner());
                if needs_full_sync {
                    mon.reset_delta_baseline();
                }
                mon.poll_delta(tick_count)
            };

            // Optional Auto-RAM Guard (runs only while visible/overlay active, 60s cooldown)
            if let Some(free_gb) = delta.ram_free_gb {
                if let Some(profiles_state) = app.try_state::<Arc<Mutex<ProfileManager>>>() {
                    let guard_cfg = {
                        let pm = profiles_state.lock().unwrap_or_else(|e| e.into_inner());
                        pm.preferences().guard
                    };
                    if guard_cfg.auto_ram_trim_enabled
                        && free_gb < guard_cfg.auto_ram_trim_min_free_gb
                        && last_auto_ram_trim.elapsed() >= Duration::from_secs(60)
                    {
                        last_auto_ram_trim = std::time::Instant::now();
                        if let Ok(trim_res) = monitor::trim_standby_ram() {
                            if trim_res.freed_mb >= 50.0 {
                                let _ = app.emit("auto-ram-guard-triggered", &trim_res);
                            }
                        }
                    }
                }
            }

            if delta.has_changes() || needs_full_sync {
                let _ = app.emit("metrics-delta", &delta);
            }

            let _ = app.emit(
                "polling-tick",
                PollingStatusPayload {
                    active: true,
                    interval_ms,
                    tick_count,
                },
            );

            let guard = controller.inner.lock().unwrap_or_else(|e| e.into_inner());
            if guard.is_active() && !guard.shutdown {
                let sleep_ms = guard.interval_ms;
                let _ = controller
                    .wakeup
                    .wait_timeout(guard, Duration::from_millis(sleep_ms));
            }
        }})
        .expect("failed to spawn zeronoise-poller thread");
}

fn setup_system_tray(app: &tauri::App) -> tauri::Result<()> {
    let open_item = MenuItem::with_id(app, "open", "Open ZeroNoise", true, None::<&str>)?;
    let overlay_item = MenuItem::with_id(
        app,
        "toggle_overlay",
        "Toggle Mini Game Bar",
        true,
        None::<&str>,
    )?;
    let toggle_focus_item = MenuItem::with_id(
        app,
        "toggle_focus",
        "Toggle Game / Focus Mode",
        true,
        None::<&str>,
    )?;
    let crosshair_item = MenuItem::with_id(
        app,
        "toggle_crosshair",
        "Toggle Crosshair Overlay",
        true,
        None::<&str>,
    )?;
    let status_item = MenuItem::with_id(
        app,
        "status",
        "Silent Mode: Standby (~0% CPU)",
        false,
        None::<&str>,
    )?;
    let separator = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, "quit", "Quit Completely", true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[
            &open_item,
            &overlay_item,
            &crosshair_item,
            &toggle_focus_item,
            &status_item,
            &separator,
            &quit_item,
        ],
    )?;

    let mut tray_builder = TrayIconBuilder::with_id("zeronoise-tray")
        .menu(&menu)
        .tooltip("ZeroNoise — Click to open")
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => show_main_window(app),
            "toggle_overlay" => toggle_overlay_window(app),
            "toggle_crosshair" => toggle_crosshair_window(app),
            "toggle_focus" => toggle_focus_from_background(app),
            "quit" => graceful_shutdown(app),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main_window(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon() {
        tray_builder = tray_builder.icon(icon.clone());
    }

    tray_builder.build(app)?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Enforce single instance: if already running (even hidden in Tray), wake it up and exit.
    let Some(single_guard) = single_instance::acquire_single_instance() else {
        return;
    };
    let single_guard = Arc::new(single_guard);
    let system_monitor = Arc::new(Mutex::new(SystemMonitor::new()));

    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(system_monitor.clone())
        .setup(move |app| {
            let config_dir = app.path().app_data_dir().ok();

            // Run crash recovery on a background thread so UI startup stays instant
            let recovery_manager = Arc::new(RecoveryManager::new(config_dir.clone()));
            let rec_bg = recovery_manager.clone();
            std::thread::spawn(move || {
                let _ = rec_bg.recover_on_startup();
            });

            // Keep single-instance guard alive for the entire app lifetime and wake main window on 2nd launch
            single_instance::start_wakeup_listener(&single_guard, app.handle().clone(), |handle| {
                show_main_window(handle);
            });
            app.manage(single_guard.clone());
            app.manage(recovery_manager);

            let profile_manager = ProfileManager::new(config_dir.clone());
            let prefs = profile_manager.preferences();
            let active_profile = profile_manager.active_profile().cloned();

            // Only start minimized when launched with `--minimized` (Windows boot autostart).
            // Manual launches and post-update relaunches always open and focus the main window.
            let launched_minimized = std::env::args().any(|a| a == "--minimized");

            let polling_controller = Arc::new(PollingController::new(
                !launched_minimized,
                prefs.polling_interval_ms,
            ));

            let mut focus_mgr = FocusModeManager::new(config_dir.clone());
            let mut boost_mgr = GamingBoostManager::new(config_dir.clone());

            if let Some(prof) = active_profile {
                focus_mgr.apply_profile_targets(prof.targets);
                boost_mgr.update_config(prof.boost_config);
            }

            let focus_manager = Arc::new(Mutex::new(focus_mgr));
            let boost_manager = Arc::new(Mutex::new(boost_mgr));
            let trigger_controller = Arc::new(AutoTriggerController::new(config_dir.clone()));
            let games_manager = Arc::new(Mutex::new(GameLibraryManager::new(config_dir.clone())));
            let records_manager = Arc::new(Mutex::new(UserRecordsManager::new(config_dir)));
            let profiles_arc = Arc::new(Mutex::new(profile_manager));
            let hotkey_controller = Arc::new(HotkeyController::new(prefs.hotkeys.clone()));
            let discord_rpc = Arc::new(DiscordRpcController::new(
                prefs.discord_rpc_enabled,
                prefs.discord_app_id.clone(),
            ));
            let wireless_battery = Arc::new(WirelessBatteryController::new(
                prefs.wireless_battery.clone(),
            ));

            app.manage(polling_controller.clone());
            app.manage(profiles_arc);
            app.manage(games_manager);
            app.manage(records_manager);
            app.manage(focus_manager.clone());
            app.manage(boost_manager.clone());
            app.manage(trigger_controller.clone());
            app.manage(hotkey_controller.clone());
            app.manage(discord_rpc.clone());
            app.manage(wireless_battery.clone());
            app.manage(Arc::new(Mutex::new(None::<String>)));
            app.manage(Arc::new(Mutex::new(None::<CrosshairSettings>)));

            if prefs.discord_rpc_enabled {
                let rpc_boot = discord_rpc.clone();
                std::thread::spawn(move || {
                    rpc_boot.update_activity("ZeroNoise Ready", "0% CPU Gaming Optimizer");
                });
            }

            if let Some(window) = app.get_webview_window("main") {
                if launched_minimized {
                    let _ = window.hide();
                } else {
                    let _ = window.unminimize();
                    let _ = window.show();
                    let _ = window.set_focus();
                }
            }

            if let Some(overlay) = app.get_webview_window("overlay") {
                let _ = overlay.set_shadow(false);
                let _ = overlay.set_background_color(Some(tauri::window::Color(0, 0, 0, 0)));
            }
            if let Some(battery_bar) = app.get_webview_window("battery_bar") {
                let _ = battery_bar.set_shadow(false);
                let _ = battery_bar.set_background_color(Some(tauri::window::Color(0, 0, 0, 0)));
            }
            apply_overlay_layout(app.handle(), &prefs.overlay);
            apply_crosshair_window(app.handle(), &prefs.crosshair);

            setup_system_tray(app)?;
            start_polling_loop(
                app.handle().clone(),
                polling_controller,
                system_monitor.clone(),
            );
            start_auto_trigger_watcher(
                app.handle().clone(),
                trigger_controller,
                focus_manager,
                boost_manager,
            );
            hotkey_controller.start(app.handle().clone(), |handle, hotkey_id| {
                if hotkey_id == HOTKEY_TOGGLE_OVERLAY {
                    toggle_overlay_window(handle);
                } else if hotkey_id == HOTKEY_TOGGLE_FOCUS {
                    toggle_focus_from_background(handle);
                } else if hotkey_id == HOTKEY_TOGGLE_CROSSHAIR {
                    toggle_crosshair_window(handle);
                }
            });
            start_smart_guards_thread(app.handle().clone());
            start_wireless_battery_watcher(
                app.handle().clone(),
                wireless_battery,
                show_main_window,
                |handle, pinned_id| {
                    if let Some(wb) = handle.try_state::<Arc<WirelessBatteryController>>() {
                        let updated_wb = wb.set_pinned_device(pinned_id);
                        if let Some(pm_arc) = handle.try_state::<Arc<Mutex<ProfileManager>>>() {
                            let snap_opt = {
                                let mut pm = pm_arc.lock().unwrap_or_else(|e| e.into_inner());
                                let mut prefs = pm.preferences();
                                prefs.wireless_battery = updated_wb;
                                if pm.update_preferences(prefs).is_ok() {
                                    Some(pm.snapshot())
                                } else {
                                    None
                                }
                            };
                            if let Some(snap) = snap_opt {
                                let _ = handle.emit("profiles-changed", &snap);
                            }
                        }
                    }
                },
            );
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                if window.label() == "main" {
                    hide_main_window_to_tray(window.app_handle());
                } else if window.label() == "overlay" {
                    hide_overlay_window(window.app_handle());
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_app_environment,
            get_polling_status,
            get_system_snapshot,
            get_gaming_health_summary,
            trim_standby_ram,
            get_focus_status,
            get_gaming_boost_status,
            update_gaming_boost_config,
            toggle_focus_mode,
            set_focus_target_enabled,
            set_focus_target_mode,
            add_focus_target,
            remove_focus_target,
            list_running_processes,
            get_profiles_state,
            switch_profile,
            create_profile,
            update_profile_meta,
            delete_profile,
            export_profile_json,
            import_profile_json,
            update_user_identity,
            update_app_preferences,
            preview_crosshair_settings,
            update_crosshair_settings,
            toggle_crosshair_overlay,
            get_network_adapter_diagnostics,
            run_bufferbloat_test,
            get_discord_rpc_status,
            check_winget_upgrades,
            upgrade_winget_package,
            run_hardware_benchmark_suite,
            list_connected_devices,
            get_wireless_battery_snapshot,
            scan_wireless_batteries,
            update_wireless_battery_settings,
            get_user_records,
            save_reaction_pb,
            save_speedtest_record,
            clear_speedtest_records,
            save_benchmark_record,
            clear_benchmark_records,
            list_games,
            get_famous_games_catalog,
            toggle_game_favorite,
            scan_installed_games,
            add_custom_game,
            update_game_entry,
            remove_game_entry,
            pick_game_executable,
            launch_game_with_zeronoise,
            list_startup_apps,
            set_startup_app_enabled,
            benchmark_dns_servers,
            ping_game_servers,
            start_ping_monitor,
            stop_ping_monitor,
            apply_dns_provider,
            flush_dns_cache,
            run_speedtest,
            list_displays,
            set_display_refresh_rate,
            list_primary_display_modes,
            set_game_display_override,
            restore_display_mode_now,
            list_game_sessions,
            clear_game_sessions,
            scan_bandwidth_hogs,
            list_recent_crash_events,
            get_power_manager_state,
            set_active_power_plan,
            unlock_ultimate_performance,
            set_cpu_power_profile,
            list_audio_devices,
            set_default_audio_device,
            list_audio_sessions,
            update_audio_session,
            list_storage_drives,
            list_physical_disk_health,
            run_ssd_retrim,
            get_hardware_rig_specs,
            export_pc_report_html,
            get_security_readiness,
            list_config_backups,
            create_config_backup,
            restore_config_backup,
            add_custom_backup_folder,
            delete_backup_archive,
            open_backups_folder,
            get_hotkey_status,
            get_last_recovery_report,
            list_monitor_targets,
            set_game_crosshair_preset,
            quick_ping_ms,
            list_nic_gaming_tweaks,
            set_nic_gaming_tweak,
            run_route_trace,
            get_usb_power_status,
            set_usb_selective_suspend,
            audit_game_configs,
            scan_big_files_and_clips,
            delete_media_file,
            check_gpu_driver_status,
            get_laptop_power_info,
            set_game_extra_options,
            swap_crosshair_preset,
            export_full_config_json,
            import_full_config_json,
            get_hook_shield_overview,
            toggle_overlay_dll_block,
            toggle_overlay_dll_exclusion,
            toggle_vulkan_layer,
            apply_all_hook_blocks,
            list_defender_exclusions,
            add_defender_exclusion,
            remove_defender_exclusion,
            remove_all_zeronoise_defender_exclusions,
            get_fth_status,
            clear_fth_tracked_apps,
            set_fth_enabled,
            list_game_mode_entries,
            add_game_mode_entry,
            remove_game_mode_entry,
            cleanup_uninstalled_game_mode_entries,
            list_vendor_bloat_services,
            toggle_vendor_bloat_service,
            list_inspectable_processes,
            inspect_process_hooks,
            get_rgb_studio_snapshot,
            apply_rgb_settings,
            launch_openrgb_sdk_server,
            install_openrgb_via_winget,
            scan_cleanable_junk,
            run_safe_cleanup,
            get_debloat_tweaks,
            set_debloat_tweak,
            apply_all_gaming_tweaks,
            restart_windows_explorer,
            create_restore_point,
            list_safe_appx_packages,
            remove_safe_appx_packages,
            get_auto_trigger_status,
            set_auto_trigger_enabled,
            add_auto_trigger,
            set_auto_trigger_item_enabled,
            remove_auto_trigger,
            pick_exe_file,
            toggle_mini_overlay,
            hide_mini_overlay,
            resize_overlay_window,
            open_main_window,
            hide_to_tray,
            quit_app,
        ])
        .run(tauri::generate_context!())
        .expect("error while running ZeroNoise");
}
