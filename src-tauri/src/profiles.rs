//! Local User Profiles & Application Preferences store.
//!
//! Allows the user to create, switch, duplicate, rename, delete, export, and import
//! local profiles — each storing its own Focus Mode targets (Suspend vs EcoQoS)
//! and Gaming Boost settings — plus global ZeroNoise preferences (autostart, tray start, polling).

use crate::gaming_boost::GamingBoostConfig;
use crate::process_control::{default_targets, FocusTarget, TargetActionMode};
use crate::safety::is_protected_process;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppPreferences {
    pub polling_interval_ms: u64,
    pub start_with_windows: bool,
    pub start_minimized: bool,
}

impl Default for AppPreferences {
    fn default() -> Self {
        Self {
            polling_interval_ms: 1500,
            start_with_windows: false,
            start_minimized: false,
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
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfilesStateSnapshot {
    pub active_profile_id: String,
    pub profiles: Vec<UserProfile>,
    pub preferences: AppPreferences,
}

pub struct ProfileManager {
    active_profile_id: String,
    profiles: Vec<UserProfile>,
    preferences: AppPreferences,
    config_path: Option<PathBuf>,
}

fn build_preset_profiles() -> Vec<UserProfile> {
    let balanced_targets = default_targets();

    let competitive_targets: Vec<FocusTarget> = default_targets()
        .into_iter()
        .map(|mut t| {
            t.enabled = true;
            // Keep Discord on EcoQoS so voice comms never drop; freeze everything else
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
            let is_distraction = matches!(
                t.category.as_str(),
                "Launcher" | "Multimédia"
            );
            t.enabled = is_distraction;
            t.mode = TargetActionMode::Suspend;
            t
        })
        .collect();

    vec![
        UserProfile {
            id: "balanced-gaming".into(),
            name: "Gaming Equilibrado".into(),
            description: "Congela browsers/launchers, mantém Discord e Spotify em EcoQoS (E-Cores) com Timer 0.5ms e Auto Power Plan.".into(),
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
            name: "Competitivo FPS".into(),
            description: "Prioridade máxima para 1% lows: congela todas as apps de background (Discord em EcoQoS), Timer 0.5ms, Ultimate Power, RAM Trim e pausa WSearch/SysMain.".into(),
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
            name: "Trabalho & Foco".into(),
            description: "Suspende launchers de jogos e multimédia sem alterar o plano de energia nem o timer do sistema.".into(),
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
        "perfil".to_string()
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

        let (active_id, profiles, mut preferences) = match loaded {
            Some(mut data) if !data.profiles.is_empty() => {
                // Sanitize targets against Safety Lock
                for prof in &mut data.profiles {
                    prof.targets
                        .retain(|t| !is_protected_process(&t.exe_name, None));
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
                (active, data.profiles, data.preferences)
            }
            _ => {
                let presets = build_preset_profiles();
                (
                    presets[0].id.clone(),
                    presets,
                    AppPreferences::default(),
                )
            }
        };

        // Sync real Windows Startup registry state
        preferences.start_with_windows = read_windows_autostart();
        preferences.polling_interval_ms = preferences.polling_interval_ms.clamp(1000, 5000);

        let mgr = Self {
            active_profile_id: active_id,
            profiles,
            preferences,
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
        }
    }

    pub fn active_profile(&self) -> Option<&UserProfile> {
        self.profiles.iter().find(|p| p.id == self.active_profile_id)
    }

    pub fn preferences(&self) -> AppPreferences {
        self.preferences.clone()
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
            .ok_or_else(|| format!("Perfil '{profile_id}' não encontrado."))?;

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
            return Err("Indica um nome para o novo perfil.".to_string());
        }

        let id = slugify_id(&clean_name, &self.profiles);
        let profile = UserProfile {
            id: id.clone(),
            name: clean_name,
            description: description
                .map(|d| d.trim().to_string())
                .filter(|d| !d.is_empty())
                .unwrap_or_else(|| "Perfil local personalizado.".to_string()),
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
            return Err("O nome do perfil não pode estar vazio.".to_string());
        }

        let prof = self
            .profiles
            .iter_mut()
            .find(|p| p.id == profile_id)
            .ok_or_else(|| format!("Perfil '{profile_id}' não encontrado."))?;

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
            return Err("Tens de manter pelo menos um perfil local.".to_string());
        }

        let before = self.profiles.len();
        self.profiles.retain(|p| p.id != profile_id);
        if self.profiles.len() == before {
            return Err(format!("Perfil '{profile_id}' não encontrado."));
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
            .ok_or_else(|| format!("Perfil '{profile_id}' não encontrado."))?;
        serde_json::to_string_pretty(prof).map_err(|e| format!("Erro ao exportar perfil: {e}"))
    }

    pub fn import_profile_json(&mut self, json_str: &str) -> Result<UserProfile, String> {
        let mut parsed: UserProfile = serde_json::from_str(json_str)
            .map_err(|e| format!("JSON de perfil inválido: {e}"))?;

        if parsed.name.trim().is_empty() {
            parsed.name = "Perfil Importado".to_string();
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
        set_windows_autostart(next.start_with_windows, next.start_minimized)?;
        self.preferences = next.clone();
        self.persist();
        Ok(next)
    }
}

#[cfg(windows)]
fn read_windows_autostart() -> bool {
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;

    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    hkcu.open_subkey(r"SOFTWARE\Microsoft\Windows\CurrentVersion\Run")
        .ok()
        .and_then(|k| k.get_value::<String, _>("ZeroNoise").ok())
        .is_some()
}

#[cfg(windows)]
fn set_windows_autostart(enable: bool, start_minimized: bool) -> Result<(), String> {
    use std::io::ErrorKind;
    use winreg::enums::{HKEY_CURRENT_USER, KEY_SET_VALUE};
    use winreg::RegKey;

    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let subkey = r"SOFTWARE\Microsoft\Windows\CurrentVersion\Run";

    if enable {
        let exe = std::env::current_exe()
            .map_err(|e| format!("Não foi possível obter o caminho do ZeroNoise: {e}"))?;
        let value = if start_minimized {
            format!("\"{}\" --minimized", exe.display())
        } else {
            format!("\"{}\"", exe.display())
        };
        let (key, _) = hkcu
            .create_subkey(subkey)
            .map_err(|e| format!("Erro ao abrir chave de arranque: {e}"))?;
        key.set_value("ZeroNoise", &value)
            .map_err(|e| format!("Erro ao configurar arranque com o Windows: {e}"))?;
    } else if let Ok(key) = hkcu.open_subkey_with_flags(subkey, KEY_SET_VALUE) {
        match key.delete_value("ZeroNoise") {
            Ok(()) => {}
            Err(e) if e.kind() == ErrorKind::NotFound => {}
            Err(e) => return Err(format!("Erro ao remover arranque com o Windows: {e}")),
        }
    }
    Ok(())
}

#[cfg(not(windows))]
fn read_windows_autostart() -> bool {
    false
}

#[cfg(not(windows))]
fn set_windows_autostart(_enable: bool, _start_minimized: bool) -> Result<(), String> {
    Ok(())
}
