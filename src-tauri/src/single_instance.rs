//! Native Windows Single-Instance Guard + Zero-CPU Wakeup Event.
//!
//! Ensures only one ZeroNoise process runs at a time. When a user launches
//! ZeroNoise again while it is hidden in the System Tray, the new process
//! signals the existing instance via a named Win32 Event and exits immediately,
//! causing the running instance to show and focus its main window cleanly.

#[cfg(windows)]
mod win_single {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use tauri::AppHandle;
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::{CloseHandle, GetLastError, ERROR_ALREADY_EXISTS, HANDLE};
    use windows::Win32::System::Threading::{
        CreateEventW, CreateMutexW, OpenEventW, SetEvent, WaitForSingleObject,
        EVENT_MODIFY_STATE, INFINITE,
    };

    const MUTEX_NAME: &str = "Local\\ZeroNoise_SingleInstance_Mutex_v1";
    const WAKEUP_EVENT_NAME: &str = "Local\\ZeroNoise_SingleInstance_Wakeup_v1";

    fn to_wide(s: &str) -> Vec<u16> {
        OsStr::new(s).encode_wide().chain(Some(0)).collect()
    }

    pub struct SingleInstanceGuard {
        mutex_handle: HANDLE,
        event_handle: HANDLE,
    }

    // Handles are only held for process lifetime / closed on drop.
    unsafe impl Send for SingleInstanceGuard {}
    unsafe impl Sync for SingleInstanceGuard {}

    impl Drop for SingleInstanceGuard {
        fn drop(&mut self) {
            unsafe {
                if !self.event_handle.is_invalid() {
                    let _ = CloseHandle(self.event_handle);
                }
                if !self.mutex_handle.is_invalid() {
                    let _ = CloseHandle(self.mutex_handle);
                }
            }
        }
    }

    /// Acquires the single-instance lock.
    /// Retries briefly if another instance is in the middle of exiting (e.g. during
    /// `tauri-plugin-updater` relaunch) before signaling the existing instance and exiting.
    pub fn acquire_single_instance() -> Option<SingleInstanceGuard> {
        unsafe {
            let mutex_wide = to_wide(MUTEX_NAME);
            for attempt in 0..8 {
                let mutex_handle = CreateMutexW(None, true, PCWSTR(mutex_wide.as_ptr())).ok()?;
                if GetLastError() != ERROR_ALREADY_EXISTS {
                    let event_wide = to_wide(WAKEUP_EVENT_NAME);
                    let event_handle =
                        CreateEventW(None, false, false, PCWSTR(event_wide.as_ptr()))
                            .unwrap_or(HANDLE::default());
                    return Some(SingleInstanceGuard {
                        mutex_handle,
                        event_handle,
                    });
                }
                let _ = CloseHandle(mutex_handle);
                // On first collision, signal the running instance; if it's shutting down
                // during an update relaunch, retrying briefly lets us claim the mutex cleanly.
                if attempt == 0 {
                    signal_existing_instance();
                }
                std::thread::sleep(std::time::Duration::from_millis(120));
            }
            None
        }
    }

    fn signal_existing_instance() {
        unsafe {
            let event_wide = to_wide(WAKEUP_EVENT_NAME);
            if let Ok(evt) = OpenEventW(EVENT_MODIFY_STATE, false, PCWSTR(event_wide.as_ptr())) {
                let _ = SetEvent(evt);
                let _ = CloseHandle(evt);
            }
        }
    }

    /// Starts a zero-CPU background waiter thread that invokes `on_wakeup`
    /// whenever a secondary launch signals this primary instance.
    pub fn start_wakeup_listener<F>(guard: &SingleInstanceGuard, app: AppHandle, on_wakeup: F)
    where
        F: Fn(&AppHandle) + Send + 'static,
    {
        if guard.event_handle.is_invalid() {
            return;
        }
        let raw_handle = guard.event_handle.0 as usize;
        let _ = std::thread::Builder::new()
            .name("zeronoise-single-instance".into())
            .spawn(move || unsafe {
                let handle = HANDLE(raw_handle as *mut core::ffi::c_void);
                loop {
                    let res = WaitForSingleObject(handle, INFINITE);
                    if res.0 != 0 {
                        // WAIT_OBJECT_0 == 0; exit thread if handle was closed on shutdown
                        break;
                    }
                    on_wakeup(&app);
                }
            });
    }
}

#[cfg(not(windows))]
mod win_single {
    use tauri::AppHandle;

    pub struct SingleInstanceGuard;

    pub fn acquire_single_instance() -> Option<SingleInstanceGuard> {
        Some(SingleInstanceGuard)
    }

    pub fn start_wakeup_listener<F>(_guard: &SingleInstanceGuard, _app: AppHandle, _on_wakeup: F)
    where
        F: Fn(&AppHandle) + Send + 'static,
    {
    }
}

pub use win_single::{acquire_single_instance, start_wakeup_listener};
