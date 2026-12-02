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

/// Checks if the current process is running with Windows Administrator (UAC) privileges.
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
fn hide_to_tray(app: AppHandle) {
    hide_main_window_to_tray(&app);
}

#[tauri::command]
fn quit_app(app: AppHandle, controller: State<'_, Arc<PollingController>>) {
    controller.shutdown();
    app.exit(0);
}

fn start_polling_loop(app: AppHandle, controller: Arc<PollingController>) {
    std::thread::Builder::new()
        .name("zeronoise-poller".into())
        .spawn(move || loop {
            let payload = {
                let mut guard = controller.inner.lock().unwrap_or_else(|e| e.into_inner());

                // Zero-CPU sleep while hidden in the System Tray (0 wakeups/sec)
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
                PollingStatusPayload {
                    active: guard.active,
                    interval_ms: POLLING_INTERVAL_MS,
                    tick_count: guard.tick_count,
                }
            };

            // Phase 1 emits lightweight heartbeat status; Phase 2 will attach CPU/RAM delta metrics.
            let _ = app.emit("polling-tick", payload);

            // Wait for the next cycle, waking immediately if hidden to tray or shutting down.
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
    let status_item = MenuItem::with_id(
        app,
        "status",
        "Modo Silencioso: Standby (~0% CPU)",
        false,
        None::<&str>,
    )?;
    let separator = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, "quit", "Sair completamente", true, None::<&str>)?;

    let menu = Menu::with_items(app, &[&open_item, &status_item, &separator, &quit_item])?;

    let mut tray_builder = TrayIconBuilder::with_id("zeronoise-tray")
        .menu(&menu)
        .tooltip("ZeroNoise — Clique para abrir")
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => show_main_window(app),
            "quit" => {
                if let Some(controller) = app.try_state::<Arc<PollingController>>() {
                    controller.shutdown();
                }
                app.exit(0);
            }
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

    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .manage(polling_controller.clone())
        .setup(move |app| {
            setup_system_tray(app)?;
            start_polling_loop(app.handle().clone(), polling_controller.clone());
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() != "main" {
                return;
            }
            if let WindowEvent::CloseRequested { api, .. } = event {
                // Hide to System Tray and completely pause background sensor polling
                api.prevent_close();
                hide_main_window_to_tray(window.app_handle());
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_app_environment,
            get_polling_status,
            hide_to_tray,
            quit_app,
        ])
        .run(tauri::generate_context!())
        .expect("error while running ZeroNoise");
}
