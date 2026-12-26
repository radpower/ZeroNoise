//! Customizable Global Windows Hotkeys (`RegisterHotKey`) — zero-CPU message loop
//! with live rebinding and conflict detection.
//!
//! Defaults:
//! - Ctrl + Alt + G : Toggle ZeroNoise Mini Game Bar Overlay
//! - Ctrl + Alt + F : Toggle Game / Focus Mode directly from anywhere
//! - Ctrl + Alt + C : Toggle Custom Crosshair Overlay directly from anywhere

use crate::profiles::HotkeySettings;
use serde::Serialize;
use std::sync::{Arc, Condvar, Mutex};
use tauri::AppHandle;

pub const HOTKEY_TOGGLE_OVERLAY: i32 = 1;
pub const HOTKEY_TOGGLE_FOCUS: i32 = 2;
pub const HOTKEY_TOGGLE_CROSSHAIR: i32 = 3;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HotkeyBindingStatus {
    pub action: String,
    pub shortcut: String,
    pub registered: bool,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HotkeyStatusSnapshot {
    pub bindings: Vec<HotkeyBindingStatus>,
}

/// Parses a human-readable shortcut such as `"Ctrl+Alt+G"`, `"Ctrl+Shift+F9"`,
/// or `"Alt+X"` into `(win32_modifiers, virtual_key_code)`.
pub fn parse_hotkey_string(input: &str) -> Result<(u32, u32), String> {
    // Win32 MOD_* constants
    const MOD_ALT_VAL: u32 = 0x0001;
    const MOD_CONTROL_VAL: u32 = 0x0002;
    const MOD_SHIFT_VAL: u32 = 0x0004;
    const MOD_WIN_VAL: u32 = 0x0008;
    const MOD_NOREPEAT_VAL: u32 = 0x4000;

    let mut mods: u32 = MOD_NOREPEAT_VAL;
    let mut key_token: Option<String> = None;

    for raw_part in input.split('+') {
        let part = raw_part.trim();
        if part.is_empty() {
            continue;
        }
        match part.to_ascii_uppercase().as_str() {
            "CTRL" | "CONTROL" => mods |= MOD_CONTROL_VAL,
            "ALT" => mods |= MOD_ALT_VAL,
            "SHIFT" => mods |= MOD_SHIFT_VAL,
            "WIN" | "SUPER" | "META" => mods |= MOD_WIN_VAL,
            other => {
                if key_token.is_some() {
                    return Err(format!("Multiple main keys in shortcut '{input}'"));
                }
                key_token = Some(other.to_string());
            }
        }
    }

    let key = key_token.ok_or_else(|| format!("Shortcut '{input}' is missing a main key"))?;
    let vk = parse_virtual_key(&key)
        .ok_or_else(|| format!("Unsupported key '{key}' in shortcut '{input}'"))?;

    // Require at least one modifier unless it's a function key F1..F12
    let is_fn_key = (0x70..=0x7B).contains(&vk);
    let has_mod = (mods & (MOD_ALT_VAL | MOD_CONTROL_VAL | MOD_SHIFT_VAL | MOD_WIN_VAL)) != 0;
    if !has_mod && !is_fn_key {
        return Err("Shortcut must include Ctrl, Alt, or Shift (or be F1–F12).".into());
    }

    Ok((mods, vk))
}

fn parse_virtual_key(token: &str) -> Option<u32> {
    if token.len() == 1 {
        let ch = token.bytes().next()?;
        if ch.is_ascii_uppercase() || ch.is_ascii_digit() {
            return Some(ch as u32);
        }
    }
    match token {
        "F1" => Some(0x70),
        "F2" => Some(0x71),
        "F3" => Some(0x72),
        "F4" => Some(0x73),
        "F5" => Some(0x74),
        "F6" => Some(0x75),
        "F7" => Some(0x76),
        "F8" => Some(0x77),
        "F9" => Some(0x78),
        "F10" => Some(0x79),
        "F11" => Some(0x7A),
        "F12" => Some(0x7B),
        "SPACE" => Some(0x20),
        "TAB" => Some(0x09),
        "INSERT" | "INS" => Some(0x2D),
        "DELETE" | "DEL" => Some(0x2E),
        "HOME" => Some(0x24),
        "END" => Some(0x23),
        "PAGEUP" | "PGUP" => Some(0x21),
        "PAGEDOWN" | "PGDN" => Some(0x22),
        "NUMPAD0" | "NUM0" => Some(0x60),
        "NUMPAD1" | "NUM1" => Some(0x61),
        "NUMPAD2" | "NUM2" => Some(0x62),
        "NUMPAD3" | "NUM3" => Some(0x63),
        "NUMPAD4" | "NUM4" => Some(0x64),
        "NUMPAD5" | "NUM5" => Some(0x65),
        "NUMPAD6" | "NUM6" => Some(0x66),
        "NUMPAD7" | "NUM7" => Some(0x67),
        "NUMPAD8" | "NUM8" => Some(0x68),
        "NUMPAD9" | "NUM9" => Some(0x69),
        _ => None,
    }
}

struct HotkeyShared {
    settings: HotkeySettings,
    status: HotkeyStatusSnapshot,
    thread_id: Option<u32>,
    generation: u64,
    applied_generation: u64,
}

pub struct HotkeyController {
    shared: Arc<(Mutex<HotkeyShared>, Condvar)>,
}

impl HotkeyController {
    pub fn new(initial: HotkeySettings) -> Self {
        Self {
            shared: Arc::new((
                Mutex::new(HotkeyShared {
                    settings: initial,
                    status: HotkeyStatusSnapshot::default(),
                    thread_id: None,
                    generation: 0,
                    applied_generation: 0,
                }),
                Condvar::new(),
            )),
        }
    }

    pub fn status(&self) -> HotkeyStatusSnapshot {
        let guard = self.shared.0.lock().unwrap_or_else(|e| e.into_inner());
        guard.status.clone()
    }

    #[cfg(windows)]
    pub fn rebind(&self, next: HotkeySettings) -> HotkeyStatusSnapshot {
        use windows::Win32::Foundation::{LPARAM, WPARAM};
        use windows::Win32::UI::WindowsAndMessaging::{PostThreadMessageW, WM_APP};

        let (tid, target_gen) = {
            let mut guard = self.shared.0.lock().unwrap_or_else(|e| e.into_inner());
            guard.settings = next;
            guard.generation += 1;
            (guard.thread_id, guard.generation)
        };

        if let Some(thread_id) = tid {
            unsafe {
                let _ = PostThreadMessageW(thread_id, WM_APP + 1, WPARAM(0), LPARAM(0));
            }
            let mut guard = self.shared.0.lock().unwrap_or_else(|e| e.into_inner());
            let timeout = std::time::Duration::from_millis(800);
            while guard.applied_generation < target_gen {
                let (next_guard, wait_res) = self
                    .shared
                    .1
                    .wait_timeout(guard, timeout)
                    .unwrap_or_else(|e| e.into_inner());
                guard = next_guard;
                if wait_res.timed_out() {
                    break;
                }
            }
            return guard.status.clone();
        }
        self.status()
    }

    #[cfg(not(windows))]
    pub fn rebind(&self, next: HotkeySettings) -> HotkeyStatusSnapshot {
        let mut guard = self.shared.0.lock().unwrap_or_else(|e| e.into_inner());
        guard.settings = next;
        guard.status.clone()
    }

    #[cfg(windows)]
    pub fn start<F>(&self, app: AppHandle, on_hotkey: F)
    where
        F: Fn(&AppHandle, i32) + Send + 'static,
    {
        use windows::Win32::Foundation::HWND;
        use windows::Win32::System::Threading::GetCurrentThreadId;
        use windows::Win32::UI::Input::KeyboardAndMouse::{
            RegisterHotKey, UnregisterHotKey, HOT_KEY_MODIFIERS,
        };
        use windows::Win32::UI::WindowsAndMessaging::{
            GetMessageW, PeekMessageW, MSG, PM_NOREMOVE, WM_APP, WM_HOTKEY,
        };

        let shared = self.shared.clone();

        std::thread::Builder::new()
            .name("zeronoise-hotkeys".into())
            .spawn(move || unsafe {
                // Force creation of the thread message queue before publishing thread_id
                let mut init_msg = MSG::default();
                let _ = PeekMessageW(&mut init_msg, HWND::default(), 0, 0, PM_NOREMOVE);
                let tid = GetCurrentThreadId();

                let apply_bindings = |settings: &HotkeySettings| -> HotkeyStatusSnapshot {
                    let _ = UnregisterHotKey(HWND::default(), HOTKEY_TOGGLE_OVERLAY);
                    let _ = UnregisterHotKey(HWND::default(), HOTKEY_TOGGLE_FOCUS);
                    let _ = UnregisterHotKey(HWND::default(), HOTKEY_TOGGLE_CROSSHAIR);

                    let specs = [
                        (HOTKEY_TOGGLE_OVERLAY, "toggleOverlay", &settings.toggle_overlay),
                        (HOTKEY_TOGGLE_FOCUS, "toggleFocus", &settings.toggle_focus),
                        (
                            HOTKEY_TOGGLE_CROSSHAIR,
                            "toggleCrosshair",
                            &settings.toggle_crosshair,
                        ),
                    ];

                    let mut bindings = Vec::with_capacity(3);
                    for (id, action, shortcut) in specs {
                        match parse_hotkey_string(shortcut) {
                            Ok((mods, vk)) => {
                                match RegisterHotKey(
                                    HWND::default(),
                                    id,
                                    HOT_KEY_MODIFIERS(mods),
                                    vk,
                                ) {
                                    Ok(()) => bindings.push(HotkeyBindingStatus {
                                        action: action.to_string(),
                                        shortcut: shortcut.clone(),
                                        registered: true,
                                        error: None,
                                    }),
                                    Err(_) => bindings.push(HotkeyBindingStatus {
                                        action: action.to_string(),
                                        shortcut: shortcut.clone(),
                                        registered: false,
                                        error: Some(format!(
                                            "Conflict: '{shortcut}' is already claimed by another app."
                                        )),
                                    }),
                                }
                            }
                            Err(err) => bindings.push(HotkeyBindingStatus {
                                action: action.to_string(),
                                shortcut: shortcut.clone(),
                                registered: false,
                                error: Some(err),
                            }),
                        }
                    }

                    HotkeyStatusSnapshot { bindings }
                };

                {
                    let mut guard = shared.0.lock().unwrap_or_else(|e| e.into_inner());
                    guard.thread_id = Some(tid);
                    guard.status = apply_bindings(&guard.settings);
                    guard.applied_generation = guard.generation;
                    shared.1.notify_all();
                }

                let mut msg = MSG::default();
                // Blocks at ~0% CPU until Windows delivers a hotkey or rebind message.
                // Check `> 0` because GetMessageW returns -1 on error (which `.as_bool()` treats as true).
                while GetMessageW(&mut msg, HWND::default(), 0, 0).0 > 0 {
                    if msg.message == WM_HOTKEY {
                        on_hotkey(&app, msg.wParam.0 as i32);
                    } else if msg.message == WM_APP + 1 {
                        let guard = shared.0.lock().unwrap_or_else(|e| e.into_inner());
                        let next_settings = guard.settings.clone();
                        let gen = guard.generation;
                        drop(guard);

                        let new_status = apply_bindings(&next_settings);
                        let mut guard = shared.0.lock().unwrap_or_else(|e| e.into_inner());
                        guard.status = new_status;
                        guard.applied_generation = gen;
                        shared.1.notify_all();
                    }
                }

                let _ = UnregisterHotKey(HWND::default(), HOTKEY_TOGGLE_OVERLAY);
                let _ = UnregisterHotKey(HWND::default(), HOTKEY_TOGGLE_FOCUS);
                let _ = UnregisterHotKey(HWND::default(), HOTKEY_TOGGLE_CROSSHAIR);
            })
            .expect("failed to spawn zeronoise-hotkeys thread");
    }

    #[cfg(not(windows))]
    pub fn start<F>(&self, _app: AppHandle, _on_hotkey: F)
    where
        F: Fn(&AppHandle, i32) + Send + 'static,
    {
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_standard_and_function_hotkeys() {
        let (mods, vk) = parse_hotkey_string("Ctrl+Alt+G").unwrap();
        assert_eq!(vk, 0x47);
        assert_ne!(mods & 0x0002, 0); // CTRL
        assert_ne!(mods & 0x0001, 0); // ALT

        let (_, vk_fn) = parse_hotkey_string("F9").unwrap();
        assert_eq!(vk_fn, 0x78);

        let (mods2, vk2) = parse_hotkey_string("Ctrl+Shift+Num5").unwrap();
        assert_eq!(vk2, 0x65);
        assert_ne!(mods2 & 0x0004, 0); // SHIFT
    }

    #[test]
    fn rejects_invalid_or_unmodified_keys() {
        assert!(parse_hotkey_string("G").is_err());
        assert!(parse_hotkey_string("Ctrl+Alt").is_err());
        assert!(parse_hotkey_string("Ctrl+InvalidKey").is_err());
        assert!(parse_hotkey_string("").is_err());
    }
}
