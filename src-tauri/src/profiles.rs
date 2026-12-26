//! Local User Identity, Profiles & Application Preferences store.

use crate::gaming_boost::GamingBoostConfig;
use crate::process_control::{default_targets, FocusTarget, TargetActionMode};
use crate::safety::is_protected_process;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;

const MAX_AVATAR_DATA_URL_BYTES: usize = 400_000;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserIdentity {
    pub username: String,
    pub avatar_data_url: Option<String>,
}

impl Default for UserIdentity {
    fn default() -> Self {
        let username = std::env::var("USERNAME")
            .ok()
            .map(|u| u.trim().to_string())
            .filter(|u| !u.is_empty())
            .unwrap_or_else(|| "Player".to_string());
        Self {
            username,
            avatar_data_url: None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OverlaySettings {
    // Metrics visibility
    #[serde(default = "default_true")]
    pub show_brand: bool,
    #[serde(default = "default_true")]
    pub show_cpu: bool,
    #[serde(default = "default_true")]
    pub show_ram: bool,
    #[serde(default = "default_true")]
    pub show_gpu: bool,
    #[serde(default)]
    pub show_gpu_hotspot: bool,
    #[serde(default)]
    pub show_vram: bool,
    #[serde(default)]
    pub show_clock: bool,
    #[serde(default)]
    pub show_cpu_temp: bool,
    #[serde(default)]
    pub show_ping: bool,

    // Action buttons visibility (each independently toggleable)
    #[serde(default = "default_true")]
    pub show_focus_btn: bool,
    #[serde(default = "default_true")]
    pub show_ram_btn: bool,
    #[serde(default = "default_true")]
    pub show_audio_btn: bool,
    #[serde(default)]
    pub show_crosshair_btn: bool,
    #[serde(default = "default_true")]
    pub show_open_app_btn: bool,
    #[serde(default = "default_true")]
    pub show_close_btn: bool,

    // Typography, sizing & styling
    #[serde(default = "default_overlay_font")]
    pub font_family: String, // "mono" | "sans" | "display" | "system"
    #[serde(default = "default_overlay_font_size")]
    pub font_size: u8, // 10..=18 px
    #[serde(default = "default_overlay_scale")]
    pub scale: u8, // 75..=150 %
    #[serde(default)]
    pub compact_mode: bool,
    #[serde(default = "default_opacity")]
    pub opacity: u8, // 0..=100 %
    #[serde(default = "default_overlay_radius")]
    pub border_radius: u8, // 0..=24 px
    #[serde(default = "default_true")]
    pub show_border: bool,
    #[serde(default = "default_overlay_bg")]
    pub background_color: String,
    #[serde(default = "default_overlay_text")]
    pub text_color: String,
    #[serde(default = "default_ch_color")]
    pub accent_color: String,

    // Layout, positioning & behavior
    #[serde(default = "default_overlay_orientation")]
    pub orientation: String, // "horizontal" | "vertical"
    #[serde(default = "default_overlay_position")]
    pub position: String, // "top-center" | "top-left" | "top-right" | "bottom-center" | "bottom-left" | "bottom-right" | "custom"
    #[serde(default)]
    pub monitor_index: Option<usize>,
    #[serde(default)]
    pub click_through: bool,
}

fn default_true() -> bool {
    true
}
fn default_opacity() -> u8 {
    92
}
fn default_overlay_position() -> String {
    "top-center".to_string()
}
fn default_overlay_font() -> String {
    "mono".to_string()
}
fn default_overlay_font_size() -> u8 {
    12
}
fn default_overlay_scale() -> u8 {
    100
}
fn default_overlay_radius() -> u8 {
    16
}
fn default_overlay_bg() -> String {
    "#0b0b0f".to_string()
}
fn default_overlay_text() -> String {
    "#f4f4f5".to_string()
}
fn default_overlay_orientation() -> String {
    "horizontal".to_string()
}

impl Default for OverlaySettings {
    fn default() -> Self {
        Self {
            show_brand: true,
            show_cpu: true,
            show_ram: true,
            show_gpu: true,
            show_gpu_hotspot: false,
            show_vram: false,
            show_clock: false,
            show_cpu_temp: false,
            show_ping: false,
            show_focus_btn: true,
            show_ram_btn: true,
            show_audio_btn: true,
            show_crosshair_btn: false,
            show_open_app_btn: true,
            show_close_btn: true,
            font_family: default_overlay_font(),
            font_size: default_overlay_font_size(),
            scale: default_overlay_scale(),
            compact_mode: false,
            opacity: default_opacity(),
            border_radius: default_overlay_radius(),
            show_border: true,
            background_color: default_overlay_bg(),
            text_color: default_overlay_text(),
            accent_color: default_ch_color(),
            orientation: default_overlay_orientation(),
            position: default_overlay_position(),
            monitor_index: None,
            click_through: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GuardSettings {
    #[serde(default)]
    pub auto_ram_trim_enabled: bool,
    #[serde(default = "default_min_free_gb")]
    pub auto_ram_trim_min_free_gb: f64,
    #[serde(default = "default_true")]
    pub gpu_temp_alert_enabled: bool,
    #[serde(default = "default_gpu_temp_c")]
    pub gpu_temp_threshold_c: u32,
}

fn default_min_free_gb() -> f64 {
    2.0
}
fn default_gpu_temp_c() -> u32 {
    83
}

impl Default for GuardSettings {
    fn default() -> Self {
        Self {
            auto_ram_trim_enabled: false,
            auto_ram_trim_min_free_gb: 2.0,
            gpu_temp_alert_enabled: true,
            gpu_temp_threshold_c: 83,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CrosshairSettings {
    #[serde(default)]
    pub enabled: bool,
    #[serde(default = "default_ch_style")]
    pub style: String, // "cross" | "dot" | "circle_dot" | "t_shape" | "chevron" | "x_cross"
    #[serde(default = "default_ch_color")]
    pub color: String,
    #[serde(default = "default_ch_opacity")]
    pub opacity: u8,
    #[serde(default = "default_ch_length")]
    pub line_length: u8,
    #[serde(default = "default_ch_thickness")]
    pub line_thickness: u8,
    #[serde(default = "default_ch_gap")]
    pub center_gap: u8,
    #[serde(default = "default_true")]
    pub center_dot: bool,
    #[serde(default = "default_ch_dot_size")]
    pub center_dot_size: u8,
    #[serde(default = "default_true")]
    pub outline_enabled: bool,
    #[serde(default = "default_ch_outline")]
    pub outline_thickness: u8,
    #[serde(default = "default_ch_outline_opacity")]
    pub outline_opacity: u8,
    #[serde(default = "default_ch_radius")]
    pub circle_radius: u8,
    #[serde(default)]
    pub rotation_deg: i16,
    #[serde(default)]
    pub offset_x: i16,
    #[serde(default)]
    pub offset_y: i16,
    #[serde(default)]
    pub t_style_top_missing: bool,
    #[serde(default = "default_ch_preset")]
    pub preset_name: String,
    #[serde(default)]
    pub monitor_index: Option<usize>,
    #[serde(default)]
    pub ads_auto_hide: bool,
    #[serde(default)]
    pub secondary_preset: Option<String>,
}

fn default_ch_style() -> String {
    "cross".to_string()
}
fn default_ch_color() -> String {
    "#10b981".to_string()
}
fn default_ch_opacity() -> u8 {
    95
}
fn default_ch_length() -> u8 {
    10
}
fn default_ch_thickness() -> u8 {
    2
}
fn default_ch_gap() -> u8 {
    4
}
fn default_ch_dot_size() -> u8 {
    2
}
fn default_ch_outline() -> u8 {
    1
}
fn default_ch_outline_opacity() -> u8 {
    85
}
fn default_ch_radius() -> u8 {
    14
}
fn default_ch_preset() -> String {
    "CS2 Pro Static".to_string()
}
fn default_accent_theme() -> String {
    "emerald".to_string()
}
fn default_language() -> String {
    "en".to_string()
}
fn default_hotkey_overlay() -> String {
    "Ctrl+Alt+G".to_string()
}
fn default_hotkey_focus() -> String {
    "Ctrl+Alt+F".to_string()
}
fn default_hotkey_crosshair() -> String {
    "Ctrl+Alt+C".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HotkeySettings {
    #[serde(default = "default_hotkey_overlay")]
    pub toggle_overlay: String,
    #[serde(default = "default_hotkey_focus")]
    pub toggle_focus: String,
    #[serde(default = "default_hotkey_crosshair")]
    pub toggle_crosshair: String,
}

impl Default for HotkeySettings {
    fn default() -> Self {
        Self {
            toggle_overlay: default_hotkey_overlay(),
            toggle_focus: default_hotkey_focus(),
            toggle_crosshair: default_hotkey_crosshair(),
        }
    }
}

impl Default for CrosshairSettings {
    fn default() -> Self {
        Self {
            enabled: false,
            style: default_ch_style(),
            color: default_ch_color(),
            opacity: default_ch_opacity(),
            line_length: default_ch_length(),
            line_thickness: default_ch_thickness(),
            center_gap: default_ch_gap(),
            center_dot: true,
            center_dot_size: default_ch_dot_size(),
            outline_enabled: true,
            outline_thickness: default_ch_outline(),
            outline_opacity: default_ch_outline_opacity(),
            circle_radius: default_ch_radius(),
            rotation_deg: 0,
            offset_x: 0,
            offset_y: 0,
            t_style_top_missing: false,
            preset_name: default_ch_preset(),
            monitor_index: None,
            ads_auto_hide: false,
            secondary_preset: Some("VALORANT Cyan Dot".to_string()),
        }
    }
}

fn default_duck_percent() -> u8 {
    15
}

fn default_wireless_poll_secs() -> u64 {
    45
}

fn default_low_battery_threshold() -> u8 {
    20
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WirelessBatterySettings {
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default = "default_true")]
    pub show_taskbar_badge: bool,
    #[serde(default)]
    pub pinned_device_id: Option<String>,
    #[serde(default = "default_wireless_poll_secs")]
    pub poll_interval_secs: u64,
    #[serde(default = "default_low_battery_threshold")]
    pub low_battery_threshold: u8,
    #[serde(default)]
    pub hide_when_empty: bool,
}

impl Default for WirelessBatterySettings {
    fn default() -> Self {
        Self {
            enabled: true,
            show_taskbar_badge: true,
            pinned_device_id: None,
            poll_interval_secs: default_wireless_poll_secs(),
            low_battery_threshold: default_low_battery_threshold(),
            hide_when_empty: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppPreferences {
    pub polling_interval_ms: u64,
    pub start_with_windows: bool,
    pub start_minimized: bool,
    #[serde(default)]
    pub overlay: OverlaySettings,
    #[serde(default)]
    pub guard: GuardSettings,
    #[serde(default)]
    pub gaming_audio_device_id: Option<String>,
    #[serde(default = "default_accent_theme")]
    pub accent_theme: String,
    #[serde(default)]
    pub discord_rpc_enabled: bool,
    #[serde(default)]
    pub discord_app_id: Option<String>,
    #[serde(default)]
    pub crosshair: CrosshairSettings,
    #[serde(default)]
    pub privacy_mode: bool,
    #[serde(default)]
    pub reduced_motion: bool,
    #[serde(default)]
    pub hotkeys: HotkeySettings,
    #[serde(default = "default_language")]
    pub language: String,
    #[serde(default)]
    pub onboarding_completed: bool,
    #[serde(default = "default_true")]
    pub auto_dnd_on_focus: bool,
    #[serde(default)]
    pub auto_volume_duck_enabled: bool,
    #[serde(default = "default_duck_percent")]
    pub auto_volume_duck_percent: u8,
    #[serde(default)]
    pub stream_safe_auto_guard: bool,
    #[serde(default)]
    pub laptop_auto_battery_mode: bool,
    #[serde(default)]
    pub weekly_maintenance_enabled: bool,
    #[serde(default)]
    pub wireless_battery: WirelessBatterySettings,
}

impl Default for AppPreferences {
    fn default() -> Self {
        Self {
            polling_interval_ms: 1500,
            start_with_windows: false,
            start_minimized: false,
            overlay: OverlaySettings::default(),
            guard: GuardSettings::default(),
            gaming_audio_device_id: None,
            accent_theme: default_accent_theme(),
            discord_rpc_enabled: false,
            discord_app_id: None,
            crosshair: CrosshairSettings::default(),
            privacy_mode: false,
            reduced_motion: false,
            hotkeys: HotkeySettings::default(),
            language: default_language(),
            onboarding_completed: false,
            auto_dnd_on_focus: true,
            auto_volume_duck_enabled: false,
            auto_volume_duck_percent: default_duck_percent(),
            stream_safe_auto_guard: false,
            laptop_auto_battery_mode: false,
            weekly_maintenance_enabled: false,
            wireless_battery: WirelessBatterySettings::default(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserProfile {
    pub id: String,
    pub name: String,
    pub description: String,
    pub accent: String,
    pub targets: Vec<FocusTarget>,
    pub boost_config: GamingBoostConfig,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PersistedProfilesData {
    active_profile_id: String,
    profiles: Vec<UserProfile>,
    #[serde(default)]
    preferences: AppPreferences,
    #[serde(default)]
    identity: UserIdentity,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfilesStateSnapshot {
    pub active_profile_id: String,
    pub profiles: Vec<UserProfile>,
    pub preferences: AppPreferences,
    pub identity: UserIdentity,
}

pub struct ProfileManager {
    active_profile_id: String,
    profiles: Vec<UserProfile>,
    preferences: AppPreferences,
    identity: UserIdentity,
    config_path: Option<PathBuf>,
}

fn build_preset_profiles() -> Vec<UserProfile> {
    let balanced_targets = default_targets();

    let competitive_targets: Vec<FocusTarget> = default_targets()
        .into_iter()
        .map(|mut t| {
            t.enabled = true;
            if t.exe_name.eq_ignore_ascii_case("discord.exe") {
                t.mode = TargetActionMode::EcoQos;
            } else {
                t.mode = TargetActionMode::Suspend;
            }
            t
        })
        .collect();

    let work_targets: Vec<FocusTarget> = default_targets()
        .into_iter()
        .map(|mut t| {
            let is_distraction = matches!(t.category.as_str(), "Launcher" | "Media");
            t.enabled = is_distraction;
            t.mode = TargetActionMode::Suspend;
            t
        })
        .collect();

    vec![
        UserProfile {
            id: "balanced-gaming".into(),
            name: "Balanced Gaming".into(),
            description: "Suspends heavy browsers & launchers while keeping Discord/Spotify on EcoQoS (E-Cores) with 0.5ms timer & Auto Power Plan.".into(),
            accent: "emerald".into(),
            targets: balanced_targets,
            boost_config: GamingBoostConfig {
                timer_resolution_05ms: true,
                auto_power_plan: true,
                auto_trim_ram: true,
                pause_noisy_services: false,
            },
        },
        UserProfile {
            id: "competitive-fps".into(),
            name: "Competitive FPS".into(),
            description: "Maximum 1% low consistency: freezes background apps (Discord on EcoQoS), 0.5ms timer, Ultimate Performance, RAM trim & pauses WSearch/SysMain.".into(),
            accent: "cyan".into(),
            targets: competitive_targets,
            boost_config: GamingBoostConfig {
                timer_resolution_05ms: true,
                auto_power_plan: true,
                auto_trim_ram: true,
                pause_noisy_services: true,
            },
        },
        UserProfile {
            id: "quiet-focus".into(),
            name: "Work & Quiet Focus".into(),
            description: "Suspends game launchers and media apps without changing your Windows power plan or system timer.".into(),
            accent: "violet".into(),
            targets: work_targets,
            boost_config: GamingBoostConfig {
                timer_resolution_05ms: false,
                auto_power_plan: false,
                auto_trim_ram: true,
                pause_noisy_services: false,
            },
        },
    ]
}

fn slugify_id(name: &str, existing: &[UserProfile]) -> String {
    let base: String = name
        .to_ascii_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect::<String>()
        .trim_matches('-')
        .to_string();

    let clean = if base.is_empty() {
        "profile".to_string()
    } else {
        base
    };

    if !existing.iter().any(|p| p.id == clean) {
        return clean;
    }

    for n in 2..1000 {
        let candidate = format!("{clean}-{n}");
        if !existing.iter().any(|p| p.id == candidate) {
            return candidate;
        }
    }

    format!("{clean}-custom")
}

impl ProfileManager {
    pub fn new(config_dir: Option<PathBuf>) -> Self {
        let config_path = config_dir.map(|d| d.join("profiles.json"));
        let loaded = config_path
            .as_ref()
            .and_then(|p| fs::read_to_string(p).ok())
            .and_then(|raw| serde_json::from_str::<PersistedProfilesData>(&raw).ok());

        let (active_id, profiles, mut preferences, identity) = match loaded {
            Some(mut data) if !data.profiles.is_empty() => {
                for prof in &mut data.profiles {
                    prof.targets
                        .retain(|t| !is_protected_process(&t.exe_name, None));

                    // Auto-migrate legacy Portuguese preset names/descriptions/categories to English
                    match prof.name.as_str() {
                        "Gaming Equilibrado" => {
                            prof.name = "Balanced Gaming".into();
                            prof.description = "Suspends heavy browsers & launchers while keeping Discord/Spotify on EcoQoS (E-Cores) with 0.5ms timer & Auto Power Plan.".into();
                        }
                        "Competitivo FPS" => {
                            prof.name = "Competitive FPS".into();
                            prof.description = "Maximum 1% low consistency: freezes background apps (Discord on EcoQoS), 0.5ms timer, Ultimate Performance, RAM trim & pauses WSearch/SysMain.".into();
                        }
                        "Trabalho & Foco" => {
                            prof.name = "Work & Quiet Focus".into();
                            prof.description = "Suspends game launchers and media apps without changing your Windows power plan or system timer.".into();
                        }
                        _ => {}
                    }
                    if prof.description == "Perfil local personalizado." {
                        prof.description = "Custom local profile.".into();
                    }
                    for t in &mut prof.targets {
                        match t.category.as_str() {
                            "Comunicação" => t.category = "Communication".into(),
                            "Multimédia" => t.category = "Media".into(),
                            "Sync / Atualizador" => t.category = "Sync / Updater".into(),
                            "Personalizado" => t.category = "Custom".into(),
                            _ => {}
                        }
                    }
                }
                // Deduplicate profiles by ID so imported/corrupted files never show duplicates
                let mut seen_ids = std::collections::HashSet::new();
                data.profiles
                    .retain(|p| seen_ids.insert(p.id.to_ascii_lowercase()));
                if data.profiles.is_empty() {
                    data.profiles = build_preset_profiles();
                }

                let active = if data
                    .profiles
                    .iter()
                    .any(|p| p.id == data.active_profile_id)
                {
                    data.active_profile_id
                } else {
                    data.profiles[0].id.clone()
                };
                (active, data.profiles, data.preferences, data.identity)
            }
            _ => {
                let presets = build_preset_profiles();
                (
                    presets[0].id.clone(),
                    presets,
                    AppPreferences::default(),
                    UserIdentity::default(),
                )
            }
        };

        // Auto-migrate legacy HKCU\...\Run\ZeroNoise entry to Task Scheduler on upgrade
        #[cfg(not(test))]
        {
            if !read_windows_autostart() && has_legacy_run_key() {
                let _ = set_windows_autostart(true, preferences.start_minimized);
            }
            preferences.start_with_windows = read_windows_autostart();
        }
        preferences.polling_interval_ms = preferences.polling_interval_ms.clamp(1000, 5000);

        let mgr = Self {
            active_profile_id: active_id,
            profiles,
            preferences,
            identity,
            config_path,
        };
        mgr.persist();
        mgr
    }

    fn persist(&self) {
        if let Some(path) = &self.config_path {
            if let Some(parent) = path.parent() {
                let _ = fs::create_dir_all(parent);
            }
            let data = PersistedProfilesData {
                active_profile_id: self.active_profile_id.clone(),
                profiles: self.profiles.clone(),
                preferences: self.preferences.clone(),
                identity: self.identity.clone(),
            };
            if let Ok(json) = serde_json::to_string_pretty(&data) {
                let _ = fs::write(path, json);
            }
        }
    }

    pub fn snapshot(&self) -> ProfilesStateSnapshot {
        ProfilesStateSnapshot {
            active_profile_id: self.active_profile_id.clone(),
            profiles: self.profiles.clone(),
            preferences: self.preferences.clone(),
            identity: self.identity.clone(),
        }
    }

    pub fn active_profile(&self) -> Option<&UserProfile> {
        self.profiles.iter().find(|p| p.id == self.active_profile_id)
    }

    pub fn preferences(&self) -> AppPreferences {
        self.preferences.clone()
    }

    pub fn update_identity(
        &mut self,
        username: String,
        avatar_data_url: Option<String>,
    ) -> Result<ProfilesStateSnapshot, String> {
        let clean_name = username.trim().to_string();
        if clean_name.is_empty() {
            return Err("Username cannot be empty.".to_string());
        }
        if clean_name.chars().count() > 28 {
            return Err("Username must be 28 characters or fewer.".to_string());
        }

        let clean_avatar = match avatar_data_url {
            Some(url) if !url.trim().is_empty() => {
                if url.len() > MAX_AVATAR_DATA_URL_BYTES {
                    return Err("Avatar image is too large. Please pick a smaller image.".to_string());
                }
                if !url.starts_with("data:image/") {
                    return Err("Invalid avatar image format.".to_string());
                }
                Some(url)
            }
            _ => None,
        };

        self.identity = UserIdentity {
            username: clean_name,
            avatar_data_url: clean_avatar,
        };
        self.persist();
        Ok(self.snapshot())
    }

    pub fn sync_active_profile_settings(
        &mut self,
        targets: Option<Vec<FocusTarget>>,
        boost_config: Option<GamingBoostConfig>,
    ) {
        if let Some(prof) = self
            .profiles
            .iter_mut()
            .find(|p| p.id == self.active_profile_id)
        {
            if let Some(t) = targets {
                prof.targets = t;
            }
            if let Some(b) = boost_config {
                prof.boost_config = b;
            }
            self.persist();
        }
    }

    pub fn switch_profile(&mut self, profile_id: &str) -> Result<UserProfile, String> {
        let target = self
            .profiles
            .iter()
            .find(|p| p.id == profile_id)
            .cloned()
            .ok_or_else(|| format!("Profile '{profile_id}' not found."))?;

        self.active_profile_id = target.id.clone();
        self.persist();
        Ok(target)
    }

    pub fn create_profile(
        &mut self,
        name: String,
        description: Option<String>,
        accent: Option<String>,
        current_targets: Vec<FocusTarget>,
        current_boost: GamingBoostConfig,
    ) -> Result<UserProfile, String> {
        let clean_name = name.trim().to_string();
        if clean_name.is_empty() {
            return Err("Please enter a name for the new profile.".to_string());
        }

        let id = slugify_id(&clean_name, &self.profiles);
        let profile = UserProfile {
            id: id.clone(),
            name: clean_name,
            description: description
                .map(|d| d.trim().to_string())
                .filter(|d| !d.is_empty())
                .unwrap_or_else(|| "Custom local profile.".to_string()),
            accent: accent
                .filter(|a| matches!(a.as_str(), "emerald" | "cyan" | "amber" | "violet" | "rose"))
                .unwrap_or_else(|| "emerald".to_string()),
            targets: current_targets,
            boost_config: current_boost,
        };

        self.profiles.push(profile.clone());
        self.active_profile_id = id;
        self.persist();
        Ok(profile)
    }

    pub fn update_profile_meta(
        &mut self,
        profile_id: &str,
        name: String,
        description: String,
        accent: String,
    ) -> Result<ProfilesStateSnapshot, String> {
        let clean_name = name.trim().to_string();
        if clean_name.is_empty() {
            return Err("Profile name cannot be empty.".to_string());
        }

        let prof = self
            .profiles
            .iter_mut()
            .find(|p| p.id == profile_id)
            .ok_or_else(|| format!("Profile '{profile_id}' not found."))?;

        prof.name = clean_name;
        prof.description = description.trim().to_string();
        if matches!(
            accent.as_str(),
            "emerald" | "cyan" | "amber" | "violet" | "rose"
        ) {
            prof.accent = accent;
        }
        self.persist();
        Ok(self.snapshot())
    }

    pub fn delete_profile(&mut self, profile_id: &str) -> Result<UserProfile, String> {
        if self.profiles.len() <= 1 {
            return Err("You must keep at least one local profile.".to_string());
        }

        let before = self.profiles.len();
        self.profiles.retain(|p| p.id != profile_id);
        if self.profiles.len() == before {
            return Err(format!("Profile '{profile_id}' not found."));
        }

        if self.active_profile_id == profile_id {
            self.active_profile_id = self.profiles[0].id.clone();
        }
        self.persist();
        Ok(self
            .active_profile()
            .cloned()
            .unwrap_or_else(|| self.profiles[0].clone()))
    }

    pub fn export_profile_json(&self, profile_id: &str) -> Result<String, String> {
        let prof = self
            .profiles
            .iter()
            .find(|p| p.id == profile_id)
            .ok_or_else(|| format!("Profile '{profile_id}' not found."))?;
        serde_json::to_string_pretty(prof).map_err(|e| format!("Failed to export profile: {e}"))
    }

    pub fn import_profile_json(&mut self, json_str: &str) -> Result<UserProfile, String> {
        let mut parsed: UserProfile =
            serde_json::from_str(json_str).map_err(|e| format!("Invalid profile JSON: {e}"))?;

        if parsed.name.trim().is_empty() {
            parsed.name = "Imported Profile".to_string();
        }
        parsed.id = slugify_id(&parsed.name, &self.profiles);
        parsed
            .targets
            .retain(|t| !is_protected_process(&t.exe_name, None));

        self.profiles.push(parsed.clone());
        self.active_profile_id = parsed.id.clone();
        self.persist();
        Ok(parsed)
    }

    pub fn update_preferences(&mut self, mut next: AppPreferences) -> Result<AppPreferences, String> {
        next.polling_interval_ms = next.polling_interval_ms.clamp(1000, 5000);
        if !matches!(
            next.accent_theme.as_str(),
            "emerald" | "cyan" | "crimson" | "amber" | "violet"
        ) {
            next.accent_theme = "emerald".to_string();
        }
        if !matches!(next.language.as_str(), "en" | "pt") {
            next.language = "en".to_string();
        }
        if next.start_with_windows != self.preferences.start_with_windows
            || (next.start_with_windows && next.start_minimized != self.preferences.start_minimized)
        {
            set_windows_autostart(next.start_with_windows, next.start_minimized)?;
        }
        self.preferences = next.clone();
        self.persist();
        Ok(next)
    }

    pub fn update_crosshair(&mut self, mut ch: CrosshairSettings) -> CrosshairSettings {
        ch.opacity = ch.opacity.clamp(10, 100);
        ch.line_length = ch.line_length.clamp(2, 40);
        ch.line_thickness = ch.line_thickness.clamp(1, 10);
        ch.center_gap = ch.center_gap.clamp(0, 32);
        ch.center_dot_size = ch.center_dot_size.clamp(1, 14);
        ch.outline_thickness = ch.outline_thickness.clamp(1, 5);
        ch.outline_opacity = ch.outline_opacity.clamp(10, 100);
        ch.circle_radius = ch.circle_radius.clamp(4, 48);
        ch.rotation_deg = ch.rotation_deg.clamp(-45, 45);
        ch.offset_x = ch.offset_x.clamp(-200, 200);
        ch.offset_y = ch.offset_y.clamp(-200, 200);
        self.preferences.crosshair = ch.clone();
        self.persist();
        ch
    }

    pub fn export_full_config_json(&self) -> Result<String, String> {
        let data = PersistedProfilesData {
            active_profile_id: self.active_profile_id.clone(),
            profiles: self.profiles.clone(),
            preferences: self.preferences.clone(),
            identity: self.identity.clone(),
        };
        serde_json::to_string_pretty(&data)
            .map_err(|e| format!("Failed to serialize ZeroNoise config bundle: {e}"))
    }

    pub fn import_full_config_json(&mut self, raw: &str) -> Result<ProfilesStateSnapshot, String> {
        let mut parsed: PersistedProfilesData = serde_json::from_str(raw)
            .map_err(|e| format!("Invalid .zeronoise backup JSON: {e}"))?;
        if parsed.profiles.is_empty() {
            return Err("Backup contains no profiles.".into());
        }
        for prof in &mut parsed.profiles {
            prof.targets
                .retain(|t| !is_protected_process(&t.exe_name, None));
        }
        parsed.preferences.polling_interval_ms =
            parsed.preferences.polling_interval_ms.clamp(1000, 5000);
        // Preserve current machine's autostart flag to avoid unexpected Task Scheduler side-effects
        parsed.preferences.start_with_windows = self.preferences.start_with_windows;

        self.profiles = parsed.profiles;
        self.active_profile_id = if self.profiles.iter().any(|p| p.id == parsed.active_profile_id) {
            parsed.active_profile_id
        } else {
            self.profiles[0].id.clone()
        };
        self.preferences = parsed.preferences;
        if !parsed.identity.username.trim().is_empty() {
            self.identity = parsed.identity;
        }
        self.persist();
        Ok(self.snapshot())
    }
}

#[cfg(windows)]
const AUTOSTART_TASK_NAME: &str = "ZeroNoiseAutostart";

#[cfg(windows)]
#[allow(dead_code)]
fn has_legacy_run_key() -> bool {
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;

    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    hkcu.open_subkey(r"SOFTWARE\Microsoft\Windows\CurrentVersion\Run")
        .ok()
        .and_then(|k| k.get_value::<String, _>("ZeroNoise").ok())
        .is_some()
}

#[cfg(windows)]
fn cleanup_legacy_run_key() {
    use winreg::enums::{HKEY_CURRENT_USER, KEY_SET_VALUE};
    use winreg::RegKey;

    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    if let Ok(key) = hkcu.open_subkey_with_flags(
        r"SOFTWARE\Microsoft\Windows\CurrentVersion\Run",
        KEY_SET_VALUE,
    ) {
        let _ = key.delete_value("ZeroNoise");
    }
}

#[cfg(windows)]
#[allow(dead_code)]
fn read_windows_autostart() -> bool {
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    if let Ok(out) = Command::new("schtasks.exe")
        .args(["/Query", "/TN", AUTOSTART_TASK_NAME])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
    {
        if out.status.success() {
            let stdout = String::from_utf8_lossy(&out.stdout).to_ascii_lowercase();
            return !stdout.contains("disabled");
        }
    }
    false
}

/// Uses Windows Task Scheduler (`RunLevel = Highest`) so an elevated app with
/// `requireAdministrator` starts cleanly at logon without being silently blocked
/// by Windows `HKCU\...\Run` UAC filtering, and runs properly on laptop battery.
#[cfg(windows)]
fn set_windows_autostart(enable: bool, start_minimized: bool) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    if enable {
        let exe = std::env::current_exe()
            .map_err(|e| format!("Could not resolve ZeroNoise executable path: {e}"))?;
        let exe_str = exe.to_string_lossy().replace('\'', "''");
        let work_dir = exe
            .parent()
            .map(|p| p.to_string_lossy().replace('\'', "''"))
            .unwrap_or_default();
        let args_part = if start_minimized {
            "-Argument '--minimized'"
        } else {
            ""
        };
        let wd_part = if !work_dir.is_empty() {
            format!("-WorkingDirectory '{work_dir}'")
        } else {
            String::new()
        };

        let ps_script = format!(
            "$ErrorActionPreference='Stop'; \
             $user = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name; \
             $action = New-ScheduledTaskAction -Execute '{exe_str}' {args_part} {wd_part}; \
             $trigger = New-ScheduledTaskTrigger -AtLogOn -User $user; \
             $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Highest; \
             $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Seconds 0) -MultipleInstances IgnoreNew; \
             Register-ScheduledTask -TaskName '{AUTOSTART_TASK_NAME}' -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null"
        );

        let ps_out = Command::new("powershell.exe")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-Command",
                &ps_script,
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output();

        let mut ps_err = String::new();
        if let Ok(out) = ps_out {
            if out.status.success() {
                cleanup_legacy_run_key();
                return Ok(());
            }
            ps_err = String::from_utf8_lossy(&out.stderr).trim().to_string();
        }

        // Fallback to schtasks.exe directly if PowerShell ScheduledTasks module is restricted
        let tr = if start_minimized {
            format!("\"{}\" --minimized", exe.display())
        } else {
            format!("\"{}\"", exe.display())
        };
        let out = Command::new("schtasks.exe")
            .args([
                "/Create",
                "/F",
                "/TN",
                AUTOSTART_TASK_NAME,
                "/SC",
                "ONLOGON",
                "/RL",
                "HIGHEST",
                "/TR",
                &tr,
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| format!("Failed to register Windows startup task: {e}"))?;

        if !out.status.success() {
            let st_err = String::from_utf8_lossy(&out.stderr).trim().to_string();
            let detail = if !st_err.is_empty() { st_err } else { ps_err };
            return Err(format!(
                "Failed to configure Task Scheduler autostart (requires Administrator privileges): {detail}"
            ));
        }
        cleanup_legacy_run_key();
    } else {
        cleanup_legacy_run_key();
        let _ = Command::new("schtasks.exe")
            .args(["/Delete", "/TN", AUTOSTART_TASK_NAME, "/F"])
            .creation_flags(CREATE_NO_WINDOW)
            .output();
    }
    Ok(())
}

#[cfg(not(windows))]
fn has_legacy_run_key() -> bool {
    false
}

#[cfg(not(windows))]
fn read_windows_autostart() -> bool {
    false
}

#[cfg(not(windows))]
fn set_windows_autostart(_enable: bool, _start_minimized: bool) -> Result<(), String> {
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn profile_crud_and_clamping() {
        let tmp = std::env::temp_dir().join(format!("zn-prof-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);

        let mut mgr = ProfileManager::new(Some(tmp.clone()));
        assert!(mgr.snapshot().profiles.len() >= 3);

        let created = mgr
            .create_profile(
                "Ranked CS2".into(),
                Some("Low latency".into()),
                Some("cyan".into()),
                default_targets(),
                GamingBoostConfig::default(),
            )
            .unwrap();
        assert_eq!(created.name, "Ranked CS2");
        assert_eq!(mgr.snapshot().active_profile_id, created.id);

        let ch = mgr.update_crosshair(CrosshairSettings {
            opacity: 250,
            line_length: 99,
            offset_x: 999,
            ..CrosshairSettings::default()
        });
        assert_eq!(ch.opacity, 100);
        assert_eq!(ch.line_length, 40);
        assert_eq!(ch.offset_x, 200);

        let json = mgr.export_profile_json(&created.id).unwrap();
        let imported = mgr.import_profile_json(&json).unwrap();
        assert_ne!(imported.id, created.id);

        mgr.delete_profile(&imported.id).unwrap();
        let _ = fs::remove_dir_all(&tmp);
    }
}
