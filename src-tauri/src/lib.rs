mod auto_trigger;
mod debloat;
mod gaming_boost;
mod monitor;
mod process_control;
mod safety;

use auto_trigger::{
    start_auto_trigger_watcher, AutoTriggerController, AutoTriggerStatus, PickedExecutable,
};
use debloat::{AppxPackageInfo, AppxRemovalResult, DebloatTweakStatus, RestorePointResult};
use gaming_boost::{GamingBoostConfig, GamingBoostManager, GamingBoostStatus};
use monitor::{MetricsDelta, RamTrimResult, SystemMonitor, SystemSnapshot};
use process_control::{
    FocusModeManager, FocusModeStatus, FocusToggleResult, RunningProcessGroup, TargetActionMode,
};
use serde::Serialize;
use std::sync::{Arc, Condvar, Mutex};
use std::time::Duration;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State, WindowEvent};

const POLLING_INTERVAL_MS: u64 = 1500;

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

struct PollingInner {
    active: bool,
    shutdown: bool,
    tick_count: u64,
    needs_full_sync: bool,
}

pub struct PollingController {
    inner: Mutex<PollingInner>,
    wakeup: Condvar,
}

impl PollingController {
    pub fn new(initially_active: bool) -> Self {
        Self {
            inner: Mutex::new(PollingInner {
                active: initially_active,
                shutdown: false,
                tick_count: 0,
                needs_full_sync: true,
            }),
            wakeup: Condvar::new(),
        }
    }

    pub fn set_active(&self, app: &AppHandle, active: bool) {
        let payload = {
            let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            if guard.active == active {
                return;
            }
            guard.active = active;
            if active {
                guard.needs_full_sync = true;
            }
            self.wakeup.notify_all();
            PollingStatusPayload {
                active: guard.active,
                interval_ms: POLLING_INTERVAL_MS,
                tick_count: guard.tick_count,
            }
        };

        let _ = app.emit("polling-status", payload);
    }

    pub fn shutdown(&self) {
        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        guard.shutdown = true;
        guard.active = false;
        self.wakeup.notify_all();
    }

    pub fn snapshot(&self) -> PollingStatusPayload {
        let guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        PollingStatusPayload {
            active: guard.active,
            interval_ms: POLLING_INTERVAL_MS,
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
        controller.set_active(app, true);
    }
}

fn hide_main_window_to_tray(app: &AppHandle) {
    if let Some(controller) = app.try_state::<Arc<PollingController>>() {
        controller.set_active(app, false);
    }
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.hide();
    }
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
    if let Some(controller) = app.try_state::<Arc<PollingController>>() {
        controller.shutdown();
    }
    app.exit(0);
}

// ---------------------------------------------------------------------------
// Tauri IPC Commands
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
fn trim_standby_ram(monitor: State<'_, Arc<Mutex<SystemMonitor>>>) -> Result<RamTrimResult, String> {
    let result = monitor::trim_standby_ram()?;
    let mut mon = monitor.lock().unwrap_or_else(|e| e.into_inner());
    mon.reset_delta_baseline();
    Ok(result)
}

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
    config: GamingBoostConfig,
) -> GamingBoostStatus {
    let status = {
        let mut bm = boost.lock().unwrap_or_else(|e| e.into_inner());
        bm.update_config(config)
    };
    let _ = app.emit("gaming-boost-status", &status);
    status
}

#[tauri::command]
async fn toggle_focus_mode(
    app: AppHandle,
    focus: State<'_, Arc<Mutex<FocusModeManager>>>,
    boost: State<'_, Arc<Mutex<GamingBoostManager>>>,
    triggers: State<'_, Arc<AutoTriggerController>>,
    enable: bool,
) -> Result<FocusToggleResult, String> {
    let focus_arc = focus.inner().clone();
    let boost_arc = boost.inner().clone();
    let triggers_arc = triggers.inner().clone();
    let app_clone = app.clone();

    tauri::async_runtime::spawn_blocking(move || {
        let exclude_exes = triggers_arc.all_trigger_exe_names();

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
        }

        let _ = app_clone.emit("gaming-boost-status", boost_status);
        let _ = app_clone.emit("focus-status-changed", &result.status);
        Ok(result)
    })
    .await
    .map_err(|e| format!("Falha interna ao alternar Focus Mode: {e}"))?
}

#[tauri::command]
fn set_focus_target_enabled(
    focus: State<'_, Arc<Mutex<FocusModeManager>>>,
    exe_name: String,
    enabled: bool,
) -> Result<FocusModeStatus, String> {
    let mut manager = focus.lock().unwrap_or_else(|e| e.into_inner());
    manager.set_target_enabled(&exe_name, enabled)
}

#[tauri::command]
fn set_focus_target_mode(
    focus: State<'_, Arc<Mutex<FocusModeManager>>>,
    exe_name: String,
    mode: TargetActionMode,
) -> Result<FocusModeStatus, String> {
    let mut manager = focus.lock().unwrap_or_else(|e| e.into_inner());
    manager.set_target_mode(&exe_name, mode)
}

#[tauri::command]
fn add_focus_target(
    focus: State<'_, Arc<Mutex<FocusModeManager>>>,
    exe_name: String,
    label: Option<String>,
    category: Option<String>,
    mode: Option<TargetActionMode>,
) -> Result<FocusModeStatus, String> {
    let mut manager = focus.lock().unwrap_or_else(|e| e.into_inner());
    manager.add_target(&exe_name, label, category, mode)
}

#[tauri::command]
fn remove_focus_target(
    focus: State<'_, Arc<Mutex<FocusModeManager>>>,
    exe_name: String,
) -> Result<FocusModeStatus, String> {
    let mut manager = focus.lock().unwrap_or_else(|e| e.into_inner());
    manager.remove_target(&exe_name)
}

#[tauri::command]
fn list_running_processes(
    focus: State<'_, Arc<Mutex<FocusModeManager>>>,
) -> Vec<RunningProcessGroup> {
    let manager = focus.lock().unwrap_or_else(|e| e.into_inner());
    manager.list_running_processes()
}

#[tauri::command]
async fn get_debloat_tweaks() -> Result<Vec<DebloatTweakStatus>, String> {
    tauri::async_runtime::spawn_blocking(debloat::get_all_tweaks)
        .await
        .map_err(|e| format!("Falha interna ao ler o Registo: {e}"))
}

#[tauri::command]
async fn set_debloat_tweak(
    tweak_id: String,
    enable: bool,
) -> Result<Vec<DebloatTweakStatus>, String> {
    tauri::async_runtime::spawn_blocking(move || debloat::set_tweak(&tweak_id, enable))
        .await
        .map_err(|e| format!("Falha interna ao aplicar tweak: {e}"))?
}

#[tauri::command]
async fn create_restore_point(description: Option<String>) -> Result<RestorePointResult, String> {
    tauri::async_runtime::spawn_blocking(move || debloat::create_restore_point(description))
        .await
        .map_err(|e| format!("Falha interna ao criar Ponto de Restauro: {e}"))?
}

#[tauri::command]
async fn list_safe_appx_packages() -> Result<Vec<AppxPackageInfo>, String> {
    tauri::async_runtime::spawn_blocking(debloat::list_safe_appx_packages)
        .await
        .map_err(|e| format!("Falha interna ao listar aplicações Appx: {e}"))?
}

#[tauri::command]
async fn remove_safe_appx_packages(
    package_names: Vec<String>,
) -> Result<AppxRemovalResult, String> {
    tauri::async_runtime::spawn_blocking(move || debloat::remove_safe_appx_packages(package_names))
        .await
        .map_err(|e| format!("Falha interna ao remover aplicações Appx: {e}"))?
}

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
        .map_err(|e| format!("Falha ao abrir o seletor de executáveis: {e}"))?
}

#[tauri::command]
fn hide_to_tray(app: AppHandle) {
    hide_main_window_to_tray(&app);
}

#[tauri::command]
fn quit_app(app: AppHandle) {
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
        .spawn(move || loop {
            let (tick_count, needs_full_sync) = {
                let mut guard = controller.inner.lock().unwrap_or_else(|e| e.into_inner());

                while !guard.active && !guard.shutdown {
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
                (guard.tick_count, sync)
            };

            let delta: MetricsDelta = {
                let mut mon = monitor.lock().unwrap_or_else(|e| e.into_inner());
                if needs_full_sync {
                    mon.reset_delta_baseline();
                }
                mon.poll_delta(tick_count)
            };

            if delta.has_changes() || needs_full_sync {
                let _ = app.emit("metrics-delta", &delta);
            }

            let _ = app.emit(
                "polling-tick",
                PollingStatusPayload {
                    active: true,
                    interval_ms: POLLING_INTERVAL_MS,
                    tick_count,
                },
            );

            let guard = controller.inner.lock().unwrap_or_else(|e| e.into_inner());
            if guard.active && !guard.shutdown {
                let _ = controller
                    .wakeup
                    .wait_timeout(guard, Duration::from_millis(POLLING_INTERVAL_MS));
            }
        })
        .expect("failed to spawn zeronoise-poller thread");
}

fn setup_system_tray(app: &tauri::App) -> tauri::Result<()> {
    let open_item = MenuItem::with_id(app, "open", "Abrir ZeroNoise", true, None::<&str>)?;
    let toggle_focus_item = MenuItem::with_id(
        app,
        "toggle_focus",
        "Alternar Game / Focus Mode",
        true,
        None::<&str>,
    )?;
    let status_item = MenuItem::with_id(
        app,
        "status",
        "Modo Silencioso: Standby (~0% CPU)",
        false,
        None::<&str>,
    )?;
    let separator = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, "quit", "Sair completamente", true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[
            &open_item,
            &toggle_focus_item,
            &status_item,
            &separator,
            &quit_item,
        ],
    )?;

    let mut tray_builder = TrayIconBuilder::with_id("zeronoise-tray")
        .menu(&menu)
        .tooltip("ZeroNoise — Clique para abrir")
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => show_main_window(app),
            "toggle_focus" => {
                let app_handle = app.clone();
                std::thread::spawn(move || {
                    let Some(focus_state) = app_handle.try_state::<Arc<Mutex<FocusModeManager>>>()
                    else {
                        return;
                    };
                    let exclude_exes = app_handle
                        .try_state::<Arc<AutoTriggerController>>()
                        .map(|t| t.all_trigger_exe_names())
                        .unwrap_or_default();

                    let (deactivated, status) = {
                        let mut manager = focus_state.lock().unwrap_or_else(|e| e.into_inner());
                        if manager.is_active() {
                            (true, Some(manager.deactivate().status))
                        } else {
                            (false, manager.activate(&exclude_exes).ok().map(|r| r.status))
                        }
                    };

                    if let Some(boost_state) =
                        app_handle.try_state::<Arc<Mutex<GamingBoostManager>>>()
                    {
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
                            let _ = app_handle
                                .emit("auto-trigger-status", trig.clear_active_trigger());
                        }
                    }
                    if let Some(st) = status {
                        let _ = app_handle.emit("focus-status-changed", st);
                    }
                });
            }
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
    let polling_controller = Arc::new(PollingController::new(true));
    let system_monitor = Arc::new(Mutex::new(SystemMonitor::new()));

    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(polling_controller.clone())
        .manage(system_monitor.clone())
        .setup(move |app| {
            let config_dir = app.path().app_data_dir().ok();
            let focus_manager = Arc::new(Mutex::new(FocusModeManager::new(config_dir.clone())));
            let boost_manager = Arc::new(Mutex::new(GamingBoostManager::new(config_dir.clone())));
            let trigger_controller = Arc::new(AutoTriggerController::new(config_dir));

            app.manage(focus_manager.clone());
            app.manage(boost_manager.clone());
            app.manage(trigger_controller.clone());

            setup_system_tray(app)?;
            start_polling_loop(
                app.handle().clone(),
                polling_controller.clone(),
                system_monitor.clone(),
            );
            start_auto_trigger_watcher(
                app.handle().clone(),
                trigger_controller,
                focus_manager,
                boost_manager,
            );
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() != "main" {
                return;
            }
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                hide_main_window_to_tray(window.app_handle());
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_app_environment,
            get_polling_status,
            get_system_snapshot,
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
            get_debloat_tweaks,
            set_debloat_tweak,
            create_restore_point,
            list_safe_appx_packages,
            remove_safe_appx_packages,
            get_auto_trigger_status,
            set_auto_trigger_enabled,
            add_auto_trigger,
            set_auto_trigger_item_enabled,
            remove_auto_trigger,
            pick_exe_file,
            hide_to_tray,
            quit_app,
        ])
        .run(tauri::generate_context!())
        .expect("error while running ZeroNoise");
}
