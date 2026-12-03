//! Global Windows Hotkeys (`RegisterHotKey`) — zero-CPU message loop.
//! - Ctrl + Alt + G : Toggle ZeroNoise Mini Game Bar Overlay
//! - Ctrl + Alt + F : Toggle Game / Focus Mode directly from anywhere
//! - Ctrl + Alt + C : Toggle Custom Crosshair Overlay directly from anywhere

use tauri::AppHandle;

pub const HOTKEY_TOGGLE_OVERLAY: i32 = 1;
pub const HOTKEY_TOGGLE_FOCUS: i32 = 2;
pub const HOTKEY_TOGGLE_CROSSHAIR: i32 = 3;

#[cfg(windows)]
pub fn start_global_hotkeys<F>(app: AppHandle, on_hotkey: F)
where
    F: Fn(&AppHandle, i32) + Send + 'static,
{
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        RegisterHotKey, UnregisterHotKey, MOD_ALT, MOD_CONTROL, MOD_NOREPEAT,
    };
    use windows::Win32::UI::WindowsAndMessaging::{GetMessageW, MSG, WM_HOTKEY};

    std::thread::Builder::new()
        .name("zeronoise-hotkeys".into())
        .spawn(move || unsafe {
            let mods = MOD_CONTROL | MOD_ALT | MOD_NOREPEAT;
            // Virtual-Key codes: 'G' = 0x47, 'F' = 0x46, 'C' = 0x43
            let _ = RegisterHotKey(HWND::default(), HOTKEY_TOGGLE_OVERLAY, mods, 0x47);
            let _ = RegisterHotKey(HWND::default(), HOTKEY_TOGGLE_FOCUS, mods, 0x46);
            let _ = RegisterHotKey(HWND::default(), HOTKEY_TOGGLE_CROSSHAIR, mods, 0x43);

            let mut msg = MSG::default();
            // Blocks at ~0% CPU until Windows delivers a hotkey message
            while GetMessageW(&mut msg, HWND::default(), 0, 0).as_bool() {
                if msg.message == WM_HOTKEY {
                    on_hotkey(&app, msg.wParam.0 as i32);
                }
            }

            let _ = UnregisterHotKey(HWND::default(), HOTKEY_TOGGLE_OVERLAY);
            let _ = UnregisterHotKey(HWND::default(), HOTKEY_TOGGLE_FOCUS);
            let _ = UnregisterHotKey(HWND::default(), HOTKEY_TOGGLE_CROSSHAIR);
        })
        .expect("failed to spawn zeronoise-hotkeys thread");
}

#[cfg(not(windows))]
pub fn start_global_hotkeys<F>(_app: AppHandle, _on_hotkey: F)
where
    F: Fn(&AppHandle, i32) + Send + 'static,
{
}
