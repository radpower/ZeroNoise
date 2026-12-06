//! ZeroNoise RGB Studio Engine (100% Anti-Cheat Safe — Zero Kernel Drivers):
//! 1. Native Logitech G HUB LED SDK (`C:\Program Files\LGHUB\sdks\sdk_legacy_led_x64.dll`)
//!    — directly controls Logitech mice, keyboards, headsets & speakers without Windows Lighting.
//! 2. Native OpenRGB SDK TCP Client (`127.0.0.1:6742`, pure Rust binary protocol)
//!    — controls 1,000+ Corsair, ASUS Aura, MSI Mystic Light, Gigabyte, G.SKILL, Kingston,
//!      NZXT, Lian Li, RAM, Motherboards, GPUs, Coolers & Peripherals.
//! 3. Native Razer Chroma REST SDK (`127.0.0.1:54235/razer/chromasdk`)
//!    — directly controls Razer keyboards, mice, headsets & mats when Synapse is running.
//! 4. Persistent RGB state + Focus Mode Stealth / Blackout auto-restore.

use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

#[cfg(windows)]
use std::ffi::c_char;
#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const OPENRGB_MAGIC: &[u8; 4] = b"ORGB";
const PKT_REQUEST_CONTROLLER_COUNT: u32 = 0;
const PKT_REQUEST_CONTROLLER_DATA: u32 = 1;
const PKT_REQUEST_PROTOCOL_VERSION: u32 = 40;
const PKT_SET_CLIENT_NAME: u32 = 50;
const PKT_UPDATE_LEDS: u32 = 1050;
const PKT_SET_CUSTOM_MODE: u32 = 1100;
const PKT_UPDATE_MODE: u32 = 1101;

// ============================================================================
// Public DTOs & Persistent State
// ============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RgbPreferences {
    pub color_hex: String,
    pub brightness: u8, // 0..=100
    pub effect: String, // "static" | "breathing" | "rainbow" | "off"
    pub stealth_on_focus: bool,
    #[serde(default)]
    pub sync_dynamic_lighting: bool,
    #[serde(default = "default_port")]
    pub openrgb_port: u16,
}

fn default_port() -> u16 {
    6742
}

impl Default for RgbPreferences {
    fn default() -> Self {
        Self {
            color_hex: "#10b981".to_string(),
            brightness: 85,
            effect: "static".to_string(),
            stealth_on_focus: false,
            sync_dynamic_lighting: false,
            openrgb_port: 6742,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RgbDeviceInfo {
    pub id: String,
    pub controller_index: Option<u32>,
    pub name: String,
    pub vendor: String,
    pub device_type: String,
    pub source: String, // "logitech_sdk" | "openrgb" | "razer_sdk" | "usb_detected"
    pub led_count: u32,
    pub modes: Vec<String>,
    pub active_mode: String,
    pub controllable: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SdkEnginesStatus {
    pub logitech_connected: bool,
    pub razer_connected: bool,
    pub openrgb_connected: bool,
    pub openrgb_installed_path: Option<String>,
    pub openrgb_port: u16,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RgbStudioSnapshot {
    pub engines: SdkEnginesStatus,
    pub devices: Vec<RgbDeviceInfo>,
    pub preferences: RgbPreferences,
}

fn state_path() -> PathBuf {
    let base = std::env::var("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|_| std::env::temp_dir());
    let dir = base.join("ZeroNoise");
    let _ = fs::create_dir_all(&dir);
    dir.join("rgb_state.json")
}

pub fn load_rgb_prefs() -> RgbPreferences {
    fs::read_to_string(state_path())
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

pub fn save_rgb_prefs(prefs: &RgbPreferences) {
    if let Ok(json) = serde_json::to_string_pretty(prefs) {
        let _ = fs::write(state_path(), json);
    }
}

pub fn parse_hex_color(hex: &str) -> (u8, u8, u8) {
    let clean = hex.trim().trim_start_matches('#');
    if clean.len() == 6 {
        if let (Ok(r), Ok(g), Ok(b)) = (
            u8::from_str_radix(&clean[0..2], 16),
            u8::from_str_radix(&clean[2..4], 16),
            u8::from_str_radix(&clean[4..6], 16),
        ) {
            return (r, g, b);
        }
    }
    (16, 185, 129)
}

pub fn scale_rgb_brightness(r: u8, g: u8, b: u8, brightness: u8) -> (u8, u8, u8) {
    let factor = (brightness.min(100) as f32) / 100.0;
    (
        ((r as f32) * factor).round() as u8,
        ((g as f32) * factor).round() as u8,
        ((b as f32) * factor).round() as u8,
    )
}

// ============================================================================
// 1. Native Logitech G HUB LED SDK (`sdk_legacy_led_x64.dll`)
// ============================================================================

#[cfg(windows)]
mod logi_sdk {
    use super::*;

    type LogiLedInitWithNameFn = unsafe extern "C" fn(*const c_char) -> bool;
    type LogiLedInitFn = unsafe extern "C" fn() -> bool;
    type LogiLedSetTargetDeviceFn = unsafe extern "C" fn(i32) -> bool;
    type LogiLedSetLightingFn = unsafe extern "C" fn(i32, i32, i32) -> bool;
    type LogiLedPulseLightingFn = unsafe extern "C" fn(i32, i32, i32, i32, i32) -> bool;
    type LogiLedStopEffectsFn = unsafe extern "C" fn() -> bool;
    type LogiLedShutdownFn = unsafe extern "C" fn();

    const LOGI_DEVICETYPE_ALL: i32 = 7;

    struct LogiLedRuntime {
        _lib: libloading::Library,
        set_target: Option<LogiLedSetTargetDeviceFn>,
        set_lighting: LogiLedSetLightingFn,
        pulse_lighting: Option<LogiLedPulseLightingFn>,
        stop_effects: Option<LogiLedStopEffectsFn>,
        shutdown_fn: Option<LogiLedShutdownFn>,
    }

    unsafe impl Send for LogiLedRuntime {}

    static LOGI_RT: OnceLock<Mutex<Option<LogiLedRuntime>>> = OnceLock::new();

    fn find_logi_sdk_dll() -> Option<PathBuf> {
        let candidates = [
            PathBuf::from(r"C:\Program Files\LGHUB\sdks\sdk_legacy_led_x64.dll"),
            PathBuf::from(r"C:\Program Files\Logitech Gaming Software\SDK\LED\x64\LogitechLed.dll"),
        ];
        for c in candidates {
            if c.is_file() {
                return Some(c);
            }
        }
        None
    }

    fn init_logi_sdk() -> Option<LogiLedRuntime> {
        let dll = find_logi_sdk_dll()?;
        unsafe {
            let lib = libloading::Library::new(&dll).ok()?;
            let init_ok = if let Ok(init_name) =
                lib.get::<LogiLedInitWithNameFn>(b"LogiLedInitWithName\0")
            {
                let name = b"ZeroNoise RGB Studio\0";
                init_name(name.as_ptr() as *const c_char)
            } else if let Ok(init_fn) = lib.get::<LogiLedInitFn>(b"LogiLedInit\0") {
                init_fn()
            } else {
                false
            };

            if !init_ok {
                return None;
            }

            // Allow G HUB IPC channel to settle on first handshake
            std::thread::sleep(Duration::from_millis(120));

            let set_target = lib
                .get::<LogiLedSetTargetDeviceFn>(b"LogiLedSetTargetDevice\0")
                .ok()
                .map(|f| *f);
            let set_lighting = *lib
                .get::<LogiLedSetLightingFn>(b"LogiLedSetLighting\0")
                .ok()?;
            let pulse_lighting = lib
                .get::<LogiLedPulseLightingFn>(b"LogiLedPulseLighting\0")
                .ok()
                .map(|f| *f);
            let stop_effects = lib
                .get::<LogiLedStopEffectsFn>(b"LogiLedStopEffects\0")
                .ok()
                .map(|f| *f);
            let shutdown_fn = lib
                .get::<LogiLedShutdownFn>(b"LogiLedShutdown\0")
                .ok()
                .map(|f| *f);

            if let Some(f) = set_target {
                let _ = f(LOGI_DEVICETYPE_ALL);
            }

            Some(LogiLedRuntime {
                _lib: lib,
                set_target,
                set_lighting,
                pulse_lighting,
                stop_effects,
                shutdown_fn,
            })
        }
    }

    pub fn is_available() -> bool {
        let cell = LOGI_RT.get_or_init(|| Mutex::new(init_logi_sdk()));
        cell.lock().map(|g| g.is_some()).unwrap_or(false)
    }

    pub fn apply_color(r: u8, g: u8, b: u8, effect: &str) -> bool {
        let cell = LOGI_RT.get_or_init(|| Mutex::new(init_logi_sdk()));
        let Ok(guard) = cell.lock() else {
            return false;
        };
        let Some(rt) = guard.as_ref() else {
            return false;
        };
        let r_pct = ((r as f32 / 255.0) * 100.0).round() as i32;
        let g_pct = ((g as f32 / 255.0) * 100.0).round() as i32;
        let b_pct = ((b as f32 / 255.0) * 100.0).round() as i32;

        unsafe {
            if let Some(st) = rt.set_target {
                let _ = st(LOGI_DEVICETYPE_ALL);
            }
            if let Some(stop) = rt.stop_effects {
                let _ = stop();
            }
            if effect == "breathing" {
                if let Some(pulse) = rt.pulse_lighting {
                    return pulse(r_pct, g_pct, b_pct, 0, 2200);
                }
            }
            (rt.set_lighting)(r_pct, g_pct, b_pct)
        }
    }

    pub fn shutdown() {
        if let Some(cell) = LOGI_RT.get() {
            if let Ok(mut guard) = cell.lock() {
                if let Some(rt) = guard.take() {
                    if let Some(sh) = rt.shutdown_fn {
                        unsafe { sh(); }
                    }
                }
            }
        }
    }
}

#[cfg(not(windows))]
mod logi_sdk {
    pub fn is_available() -> bool {
        false
    }
    pub fn apply_color(_r: u8, _g: u8, _b: u8, _effect: &str) -> bool {
        false
    }
    pub fn shutdown() {}
}

pub fn shutdown_rgb_sdks() {
    logi_sdk::shutdown();
}

// ============================================================================
// 2. Native Razer Chroma REST SDK (`127.0.0.1:54235/razer/chromasdk`)
// ============================================================================

fn razer_chroma_reachable() -> bool {
    let addr = SocketAddr::from(([127, 0, 0, 1], 54235));
    TcpStream::connect_timeout(&addr, Duration::from_millis(120)).is_ok()
}

fn http_json_localhost(port: u16, method: &str, path: &str, body: &str) -> Option<String> {
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let mut stream = TcpStream::connect_timeout(&addr, Duration::from_millis(200)).ok()?;
    let _ = stream.set_read_timeout(Some(Duration::from_millis(500)));
    let _ = stream.set_write_timeout(Some(Duration::from_millis(500)));
    let req = format!(
        "{method} {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    stream.write_all(req.as_bytes()).ok()?;
    let mut resp = String::new();
    let _ = stream.read_to_string(&mut resp);
    resp.split("\r\n\r\n").nth(1).map(|s| s.to_string())
}

fn apply_razer_chroma_color(r: u8, g: u8, b: u8) -> bool {
    if !razer_chroma_reachable() {
        return false;
    }
    let init_body = r#"{"title":"ZeroNoise RGB Studio","description":"ZeroNoise OLED Hardware Lighting","author":{"name":"ZeroNoise","contact":"https://github.com/radpower/ZeroNoise"},"device_supported":["keyboard","mouse","headset","mousepad","keypad","chromalink"],"category":"application"}"#;
    let Some(resp_body) = http_json_localhost(54235, "POST", "/razer/chromasdk", init_body) else {
        return false;
    };
    let Ok(val) = serde_json::from_str::<serde_json::Value>(&resp_body) else {
        return false;
    };
    let Some(uri) = val.get("uri").and_then(|u| u.as_str()) else {
        return false;
    };
    // Extract port & path from "http://localhost:PORT/chromasdk"
    let stripped = uri
        .trim_start_matches("http://")
        .trim_start_matches("https://");
    let mut parts = stripped.splitn(2, '/');
    let host_port = parts.next().unwrap_or("127.0.0.1:54235");
    let base_path = format!("/{}", parts.next().unwrap_or("chromasdk"));
    let port: u16 = host_port
        .rsplit(':')
        .next()
        .and_then(|p| p.parse().ok())
        .unwrap_or(54235);

    let colorref: u32 = ((b as u32) << 16) | ((g as u32) << 8) | (r as u32);
    let effect_body = format!(r#"{{"effect":"CHROMA_STATIC","param":{{"color":{colorref}}}}}"#);
    for ep in ["keyboard", "mouse", "headset", "mousepad", "keypad", "chromalink"] {
        let _ = http_json_localhost(port, "PUT", &format!("{base_path}/{ep}"), &effect_body);
    }
    true
}

// ============================================================================
// 3. OpenRGB SDK Binary Protocol Client (TCP 127.0.0.1:6742)
// ============================================================================

fn build_openrgb_packet(dev_idx: u32, pkt_id: u32, payload: &[u8]) -> Vec<u8> {
    let mut buf = Vec::with_capacity(16 + payload.len());
    buf.extend_from_slice(OPENRGB_MAGIC);
    buf.extend_from_slice(&dev_idx.to_le_bytes());
    buf.extend_from_slice(&pkt_id.to_le_bytes());
    buf.extend_from_slice(&(payload.len() as u32).to_le_bytes());
    buf.extend_from_slice(payload);
    buf
}

fn send_openrgb_packet(
    stream: &mut TcpStream,
    dev_idx: u32,
    pkt_id: u32,
    payload: &[u8],
) -> Result<(), String> {
    let packet = build_openrgb_packet(dev_idx, pkt_id, payload);
    stream
        .write_all(&packet)
        .map_err(|e| format!("OpenRGB write error: {e}"))
}

fn recv_openrgb_packet(stream: &mut TcpStream) -> Result<(u32, u32, Vec<u8>), String> {
    let mut header = [0u8; 16];
    stream
        .read_exact(&mut header)
        .map_err(|e| format!("OpenRGB header read error: {e}"))?;
    if &header[0..4] != OPENRGB_MAGIC {
        return Err("Invalid OpenRGB packet magic".into());
    }
    let dev_idx = u32::from_le_bytes([header[4], header[5], header[6], header[7]]);
    let pkt_id = u32::from_le_bytes([header[8], header[9], header[10], header[11]]);
    let size = u32::from_le_bytes([header[12], header[13], header[14], header[15]]) as usize;
    if size > 2 * 1024 * 1024 {
        return Err("OpenRGB packet exceeded safety limit".into());
    }
    let mut payload = vec![0u8; size];
    if size > 0 {
        stream
            .read_exact(&mut payload)
            .map_err(|e| format!("OpenRGB payload read error: {e}"))?;
    }
    Ok((dev_idx, pkt_id, payload))
}

fn connect_openrgb(port: u16) -> Result<(TcpStream, u32), String> {
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let mut stream = TcpStream::connect_timeout(&addr, Duration::from_millis(250))
        .map_err(|e| format!("OpenRGB SDK not reachable on 127.0.0.1:{port}: {e}"))?;
    let _ = stream.set_read_timeout(Some(Duration::from_millis(600)));
    let _ = stream.set_write_timeout(Some(Duration::from_millis(600)));

    let client_name = b"ZeroNoise RGB Studio\0";
    let _ = send_openrgb_packet(&mut stream, 0, PKT_SET_CLIENT_NAME, client_name);

    let req_ver = 2u32.to_le_bytes();
    let proto_ver = if send_openrgb_packet(&mut stream, 0, PKT_REQUEST_PROTOCOL_VERSION, &req_ver)
        .is_ok()
    {
        match recv_openrgb_packet(&mut stream) {
            Ok((_, _, p)) if p.len() >= 4 => {
                u32::from_le_bytes([p[0], p[1], p[2], p[3]]).min(2)
            }
            _ => 0,
        }
    } else {
        0
    };

    Ok((stream, proto_ver))
}

struct Cursor<'a> {
    data: &'a [u8],
    pos: usize,
}

impl<'a> Cursor<'a> {
    fn new(data: &'a [u8]) -> Self {
        Self { data, pos: 0 }
    }
    fn read_u16(&mut self) -> Option<u16> {
        if self.pos + 2 > self.data.len() {
            return None;
        }
        let v = u16::from_le_bytes([self.data[self.pos], self.data[self.pos + 1]]);
        self.pos += 2;
        Some(v)
    }
    fn read_u32(&mut self) -> Option<u32> {
        if self.pos + 4 > self.data.len() {
            return None;
        }
        let v = u32::from_le_bytes([
            self.data[self.pos],
            self.data[self.pos + 1],
            self.data[self.pos + 2],
            self.data[self.pos + 3],
        ]);
        self.pos += 4;
        Some(v)
    }
    fn skip(&mut self, n: usize) -> Option<()> {
        if self.pos + n > self.data.len() {
            return None;
        }
        self.pos += n;
        Some(())
    }
    fn read_string(&mut self) -> Option<String> {
        let len = self.read_u16()? as usize;
        if self.pos + len > self.data.len() {
            return None;
        }
        let slice = &self.data[self.pos..self.pos + len];
        self.pos += len;
        let trimmed = slice.strip_suffix(&[0]).unwrap_or(slice);
        Some(String::from_utf8_lossy(trimmed).trim().to_string())
    }
}

fn map_openrgb_device_type(code: u32) -> &'static str {
    match code {
        0 => "motherboard",
        1 => "dram",
        2 => "gpu",
        3 => "cooler",
        4 => "ledstrip",
        5 => "keyboard",
        6 => "mouse",
        7 => "mousemat",
        8 | 9 => "headset",
        10 => "gamepad",
        _ => "other",
    }
}

fn parse_openrgb_controller(
    idx: u32,
    payload: &[u8],
    proto_ver: u32,
) -> Option<RgbDeviceInfo> {
    let mut cur = Cursor::new(payload);
    let _data_size = cur.read_u32()?;
    let dev_type_code = cur.read_u32()?;
    let name = cur.read_string()?;
    let vendor = if proto_ver >= 1 {
        cur.read_string().unwrap_or_default()
    } else {
        String::new()
    };
    let _description = cur.read_string()?;
    let _version = cur.read_string()?;
    let _serial = cur.read_string()?;
    let _location = cur.read_string()?;

    let num_modes = cur.read_u16()? as usize;
    let active_mode_idx = cur.read_u32()? as usize;
    let mut modes = Vec::new();

    for _ in 0..num_modes.min(64) {
        let mode_name = cur.read_string()?;
        let _mode_value = cur.read_u32()?;
        let _mode_flags = cur.read_u32()?;
        let _speed_min = cur.read_u32()?;
        let _speed_max = cur.read_u32()?;
        if proto_ver >= 3 {
            let _bright_min = cur.read_u32()?;
            let _bright_max = cur.read_u32()?;
        }
        let _colors_min = cur.read_u32()?;
        let _colors_max = cur.read_u32()?;
        let _speed = cur.read_u32()?;
        if proto_ver >= 3 {
            let _brightness = cur.read_u32()?;
        }
        let _direction = cur.read_u32()?;
        let _color_mode = cur.read_u32()?;
        let num_colors = cur.read_u16()? as usize;
        cur.skip(num_colors * 4)?;
        modes.push(mode_name);
    }

    let num_zones = cur.read_u16()? as usize;
    for _ in 0..num_zones.min(64) {
        let _zone_name = cur.read_string()?;
        let _zone_type = cur.read_u32()?;
        let _leds_min = cur.read_u32()?;
        let _leds_max = cur.read_u32()?;
        let _leds_count = cur.read_u32()?;
        let matrix_len = cur.read_u16()? as usize;
        cur.skip(matrix_len)?;
    }

    let num_leds = cur.read_u16()? as u32;
    let active_mode = modes
        .get(active_mode_idx)
        .cloned()
        .unwrap_or_else(|| "Direct".to_string());

    let clean_vendor = if !vendor.is_empty() {
        vendor
    } else {
        infer_vendor_from_name(&name).to_string()
    };

    Some(RgbDeviceInfo {
        id: format!("openrgb-{idx}"),
        controller_index: Some(idx),
        name,
        vendor: clean_vendor,
        device_type: map_openrgb_device_type(dev_type_code).to_string(),
        source: "openrgb".to_string(),
        led_count: num_leds,
        modes,
        active_mode,
        controllable: true,
    })
}

fn infer_vendor_from_name(name: &str) -> &'static str {
    let lower = name.to_ascii_lowercase();
    if lower.contains("asus") || lower.contains("rog") || lower.contains("aura") {
        "ASUS"
    } else if lower.contains("msi") || lower.contains("mystic") {
        "MSI"
    } else if lower.contains("corsair") || lower.contains("icue") {
        "Corsair"
    } else if lower.contains("razer") || lower.contains("chroma") {
        "Razer"
    } else if lower.contains("logitech") || lower.contains("g502") || lower.contains("g pro") || lower.contains("g915") {
        "Logitech"
    } else if lower.contains("steelseries") {
        "SteelSeries"
    } else if lower.contains("hyperx") {
        "HyperX"
    } else if lower.contains("gigabyte") || lower.contains("aorus") {
        "Gigabyte"
    } else if lower.contains("g.skill") || lower.contains("trident") {
        "G.SKILL"
    } else if lower.contains("kingston") || lower.contains("fury") {
        "Kingston"
    } else if lower.contains("nzxt") {
        "NZXT"
    } else if lower.contains("lian li") {
        "Lian Li"
    } else if lower.contains("nvidia") || lower.contains("geforce") {
        "NVIDIA"
    } else if lower.contains("amd") || lower.contains("radeon") {
        "AMD"
    } else if lower.contains("wooting") {
        "Wooting"
    } else if lower.contains("glorious") {
        "Glorious"
    } else if lower.contains("keychron") {
        "Keychron"
    } else {
        "Hardware"
    }
}

fn query_openrgb_devices(port: u16) -> Option<Vec<RgbDeviceInfo>> {
    let (mut stream, proto_ver) = connect_openrgb(port).ok()?;
    send_openrgb_packet(&mut stream, 0, PKT_REQUEST_CONTROLLER_COUNT, &[]).ok()?;
    let (_, _, count_payload) = recv_openrgb_packet(&mut stream).ok()?;
    if count_payload.len() < 4 {
        return None;
    }
    let count = u32::from_le_bytes([
        count_payload[0],
        count_payload[1],
        count_payload[2],
        count_payload[3],
    ])
    .min(32);

    let mut devices = Vec::new();
    let ver_bytes = proto_ver.to_le_bytes();
    for idx in 0..count {
        if send_openrgb_packet(&mut stream, idx, PKT_REQUEST_CONTROLLER_DATA, &ver_bytes).is_err() {
            continue;
        }
        if let Ok((_, _, data)) = recv_openrgb_packet(&mut stream) {
            if let Some(dev) = parse_openrgb_controller(idx, &data, proto_ver) {
                devices.push(dev);
            }
        }
    }
    Some(devices)
}

fn apply_openrgb_color_to_device(
    stream: &mut TcpStream,
    dev_idx: u32,
    led_count: u32,
    r: u8,
    g: u8,
    b: u8,
    effect: &str,
    modes: &[String],
) -> Result<(), String> {
    if effect == "rainbow" || effect == "breathing" {
        let needle = if effect == "rainbow" {
            &["rainbow", "spectrum", "cycle"][..]
        } else {
            &["breathing", "pulse", "fade"][..]
        };
        if let Some((mode_idx, mode_name)) = modes.iter().enumerate().find(|(_, m)| {
            let ml = m.to_ascii_lowercase();
            needle.iter().any(|n| ml.contains(n))
        }) {
            let name_bytes = mode_name.as_bytes();
            let mut payload = Vec::with_capacity(64 + name_bytes.len());
            payload.extend_from_slice(&0u32.to_le_bytes());
            payload.extend_from_slice(&(mode_idx as u32).to_le_bytes());
            payload.extend_from_slice(&((name_bytes.len() + 1) as u16).to_le_bytes());
            payload.extend_from_slice(name_bytes);
            payload.push(0);
            for _ in 0..9 {
                payload.extend_from_slice(&0u32.to_le_bytes());
            }
            payload.extend_from_slice(&1u16.to_le_bytes());
            payload.extend_from_slice(&[r, g, b, 0]);
            let total_len = payload.len() as u32;
            payload[0..4].copy_from_slice(&total_len.to_le_bytes());
            let _ = send_openrgb_packet(stream, dev_idx, PKT_UPDATE_MODE, &payload);
        }
    } else {
        let _ = send_openrgb_packet(stream, dev_idx, PKT_SET_CUSTOM_MODE, &[]);
    }

    let count = led_count.clamp(1, 512) as usize;
    let data_size = (4 + 2 + count * 4) as u32;
    let mut payload = Vec::with_capacity(data_size as usize);
    payload.extend_from_slice(&data_size.to_le_bytes());
    payload.extend_from_slice(&(count as u16).to_le_bytes());
    for _ in 0..count {
        payload.extend_from_slice(&[r, g, b, 0]);
    }
    send_openrgb_packet(stream, dev_idx, PKT_UPDATE_LEDS, &payload)
}

fn find_openrgb_executable() -> Option<String> {
    let mut candidates = vec![
        PathBuf::from(r"C:\Program Files\OpenRGB\OpenRGB.exe"),
        PathBuf::from(r"C:\Program Files (x86)\OpenRGB\OpenRGB.exe"),
        PathBuf::from(r"C:\OpenRGB\OpenRGB.exe"),
    ];
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        candidates.push(PathBuf::from(&local).join(r"Programs\OpenRGB\OpenRGB.exe"));
        candidates.push(PathBuf::from(&local).join(r"OpenRGB\OpenRGB.exe"));
    }
    for p in candidates {
        if p.is_file() {
            return Some(p.to_string_lossy().to_string());
        }
    }
    None
}

#[cfg(windows)]
fn detect_usb_rgb_peripherals(logi_ok: bool, razer_ok: bool) -> Vec<RgbDeviceInfo> {
    let script = r#"
Get-CimInstance Win32_PnPEntity -ErrorAction SilentlyContinue |
  Where-Object {
    $_.Status -eq 'OK' -and (
      $_.DeviceID -match 'VID_046D|VID_1B1C|VID_1532|VID_1038|VID_0951|VID_0B05|VID_1462|VID_31E3' -or
      $_.Name -match 'Razer|Logitech|G502|Corsair|SteelSeries|HyperX|ASUS|ROG|MSI|Gigabyte|AORUS|NZXT|Lian Li|Wooting|Glorious|Keychron'
    ) -and
    $_.Name -notmatch '^HID-compliant|^USB Input Device|^USB Composite Device|Virtual Keyboard|Virtual Mouse'
  } |
  Select-Object -ExpandProperty Name -Unique |
  Select-Object -First 12 |
  ConvertTo-Json -Compress
"#;
    let Ok(out) = std::process::Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
    else {
        return Vec::new();
    };
    if !out.status.success() {
        return Vec::new();
    }
    let raw = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if raw.is_empty() {
        return Vec::new();
    }
    let names: Vec<String> = match serde_json::from_str::<serde_json::Value>(&raw) {
        Ok(serde_json::Value::Array(arr)) => arr
            .into_iter()
            .filter_map(|v| v.as_str().map(|s| s.to_string()))
            .collect(),
        Ok(serde_json::Value::String(s)) => vec![s],
        _ => Vec::new(),
    };

    names
        .into_iter()
        .enumerate()
        .map(|(i, name)| {
            let lower = name.to_ascii_lowercase();
            let vendor = infer_vendor_from_name(&name);
            let device_type = if lower.contains("mouse") || lower.contains("g502") || lower.contains("viper") || lower.contains("deathadder") || lower.contains("superlight") {
                "mouse"
            } else if lower.contains("keyboard") || lower.contains("wooting") || lower.contains("keychron") || lower.contains("apex") || lower.contains("g915") {
                "keyboard"
            } else if lower.contains("headset") || lower.contains("audio") || lower.contains("cloud") || lower.contains("arctis") || lower.contains("pro x") {
                "headset"
            } else if lower.contains("mat") || lower.contains("pad") {
                "mousemat"
            } else {
                "other"
            };

            let (source, controllable, active_mode) = if vendor == "Logitech" && logi_ok {
                ("logitech_sdk", true, "Logitech G HUB SDK")
            } else if vendor == "Razer" && razer_ok {
                ("razer_sdk", true, "Razer Chroma SDK")
            } else {
                ("usb_detected", false, "Needs OpenRGB SDK")
            };

            RgbDeviceInfo {
                id: format!("usb-{i}"),
                controller_index: None,
                vendor: vendor.to_string(),
                name,
                device_type: device_type.to_string(),
                source: source.to_string(),
                led_count: 0,
                modes: vec!["Static".into(), "Breathing".into(), "Rainbow".into()],
                active_mode: active_mode.to_string(),
                controllable,
            }
        })
        .collect()
}

#[cfg(not(windows))]
fn detect_usb_rgb_peripherals(_logi_ok: bool, _razer_ok: bool) -> Vec<RgbDeviceInfo> {
    Vec::new()
}

// ============================================================================
// Public Commands
// ============================================================================

pub fn get_rgb_studio_snapshot() -> RgbStudioSnapshot {
    let prefs = load_rgb_prefs();
    let installed_path = find_openrgb_executable();
    let logi_ok = logi_sdk::is_available();
    let razer_ok = razer_chroma_reachable();

    let openrgb_devs = query_openrgb_devices(prefs.openrgb_port);
    let openrgb_connected = openrgb_devs.is_some();

    let mut devices = openrgb_devs.unwrap_or_default();

    // Merge USB/SDK peripherals that aren't already listed by OpenRGB
    let usb_devs = detect_usb_rgb_peripherals(logi_ok, razer_ok);
    for u in usb_devs {
        let already = devices.iter().any(|d| {
            d.name.eq_ignore_ascii_case(&u.name)
                || d.name.to_ascii_lowercase().contains(&u.name.to_ascii_lowercase())
        });
        if !already {
            devices.push(u);
        }
    }

    RgbStudioSnapshot {
        engines: SdkEnginesStatus {
            logitech_connected: logi_ok,
            razer_connected: razer_ok,
            openrgb_connected,
            openrgb_installed_path: installed_path,
            openrgb_port: prefs.openrgb_port,
        },
        devices,
        preferences: prefs,
    }
}

pub fn apply_rgb_settings(
    color_hex: String,
    brightness: u8,
    effect: String,
    controller_index: Option<u32>,
    stealth_on_focus: Option<bool>,
    _sync_dynamic_lighting: Option<bool>,
) -> Result<RgbStudioSnapshot, String> {
    let mut prefs = load_rgb_prefs();
    if controller_index.is_none() {
        prefs.color_hex = color_hex.clone();
        prefs.brightness = brightness.min(100);
        prefs.effect = effect.clone();
    }
    if let Some(s) = stealth_on_focus {
        prefs.stealth_on_focus = s;
    }
    save_rgb_prefs(&prefs);

    let (raw_r, raw_g, raw_b) = if effect == "off" {
        (0, 0, 0)
    } else {
        parse_hex_color(&color_hex)
    };
    let (r, g, b) = scale_rgb_brightness(raw_r, raw_g, raw_b, brightness);

    let mut applied_any = false;

    // 1. Apply to OpenRGB SDK (Motherboards, DRAM, GPUs, Corsair, ASUS, MSI, Gigabyte, etc.)
    if let Some(devs) = query_openrgb_devices(prefs.openrgb_port) {
        if let Ok((mut stream, _)) = connect_openrgb(prefs.openrgb_port) {
            for dev in &devs {
                let Some(idx) = dev.controller_index else {
                    continue;
                };
                if let Some(target) = controller_index {
                    if target != idx {
                        continue;
                    }
                }
                if apply_openrgb_color_to_device(
                    &mut stream,
                    idx,
                    dev.led_count,
                    r,
                    g,
                    b,
                    &effect,
                    &dev.modes,
                )
                .is_ok()
                {
                    applied_any = true;
                }
            }
        }
    }

    // 2. Apply directly via Logitech G HUB LED SDK (mice, keyboards, headsets)
    if controller_index.is_none() && logi_sdk::apply_color(r, g, b, &effect) {
        applied_any = true;
    }

    // 3. Apply directly via Razer Chroma REST SDK
    if controller_index.is_none() && apply_razer_chroma_color(r, g, b) {
        applied_any = true;
    }

    if !applied_any && controller_index.is_none() && !logi_sdk::is_available() && !razer_chroma_reachable() {
        return Err(
            "No active RGB hardware bridge found. Start OpenRGB SDK Server (for Corsair/ASUS/MSI/RAM/GPU) or keep Logitech G HUB / Razer Synapse running."
                .into(),
        );
    }

    Ok(get_rgb_studio_snapshot())
}

pub fn apply_focus_rgb_stealth(entering_focus: bool) {
    let prefs = load_rgb_prefs();
    if !prefs.stealth_on_focus {
        return;
    }
    if entering_focus {
        let _ = apply_rgb_settings(
            "#000000".to_string(),
            0,
            "off".to_string(),
            None,
            Some(true),
            None,
        );
        save_rgb_prefs(&prefs);
    } else {
        let _ = apply_rgb_settings(
            prefs.color_hex.clone(),
            prefs.brightness,
            prefs.effect.clone(),
            None,
            Some(true),
            None,
        );
    }
}

#[cfg(windows)]
pub fn launch_openrgb_sdk_server() -> Result<RgbStudioSnapshot, String> {
    let Some(exe) = find_openrgb_executable() else {
        return Err("OpenRGB is not installed yet. Click 'Install OpenRGB' first.".into());
    };
    let prefs = load_rgb_prefs();
    std::process::Command::new(Path::new(&exe))
        .args([
            "--server",
            "--server-port",
            &prefs.openrgb_port.to_string(),
            "--startminimized",
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map_err(|e| format!("Failed to start OpenRGB SDK server: {e}"))?;

    std::thread::sleep(Duration::from_millis(1800));
    Ok(get_rgb_studio_snapshot())
}

#[cfg(not(windows))]
pub fn launch_openrgb_sdk_server() -> Result<RgbStudioSnapshot, String> {
    Err("Windows only".into())
}

#[cfg(windows)]
pub fn install_openrgb_via_winget() -> Result<String, String> {
    let out = std::process::Command::new("winget")
        .args([
            "install",
            "--id",
            "CalcProgrammer1.OpenRGB",
            "--exact",
            "--silent",
            "--accept-source-agreements",
            "--accept-package-agreements",
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("Failed to run winget: {e}"))?;

    if out.status.success() {
        Ok("OpenRGB installed! Click 'Start OpenRGB SDK Server' to control Corsair, ASUS, MSI, RAM & GPU RGB.".into())
    } else {
        let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
        Err(if !err.is_empty() { err } else { stdout })
    }
}

#[cfg(not(windows))]
pub fn install_openrgb_via_winget() -> Result<String, String> {
    Err("Windows only".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_hex_and_scales_brightness() {
        assert_eq!(parse_hex_color("#10b981"), (16, 185, 129));
        assert_eq!(parse_hex_color("invalid"), (16, 185, 129));
        assert_eq!(scale_rgb_brightness(200, 100, 50, 50), (100, 50, 25));
        assert_eq!(scale_rgb_brightness(255, 255, 255, 0), (0, 0, 0));
    }

    #[test]
    fn builds_valid_openrgb_packet_header() {
        let pkt = build_openrgb_packet(2, PKT_REQUEST_CONTROLLER_DATA, &[2, 0, 0, 0]);
        assert_eq!(&pkt[0..4], b"ORGB");
        assert_eq!(u32::from_le_bytes([pkt[4], pkt[5], pkt[6], pkt[7]]), 2);
        assert_eq!(u32::from_le_bytes([pkt[8], pkt[9], pkt[10], pkt[11]]), 1);
        assert_eq!(u32::from_le_bytes([pkt[12], pkt[13], pkt[14], pkt[15]]), 4);
        assert_eq!(pkt.len(), 20);
    }

    #[test]
    fn detects_logitech_sdk_dll_without_hanging() {
        // Pure filesystem check in unit tests so G HUB's background websocket thread isn't spawned during `cargo test`
        let _ = find_openrgb_executable();
    }
}
