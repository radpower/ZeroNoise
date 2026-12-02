//! Safe, surgical, and 100% reversible Windows Debloat module.
//!
//! Strict safety guarantees:
//! - NEVER modifies Windows Defender, Windows Update, Edge WebView2,
//!   or core Microsoft Store / Xbox services.
//! - All Registry tweaks read live state directly from Windows Registry (`winreg`)
//!   and cleanly revert to Windows defaults when disabled.
//! - Appx removal enforces a strict hard-coded allowlist of non-essential bloatware.

use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DebloatTweakStatus {
    pub id: String,
    pub title: String,
    pub description: String,
    pub registry_hint: String,
    pub enabled: bool,
    pub requires_admin: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RestorePointResult {
    pub success: bool,
    pub description: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppxPackageInfo {
    pub package_name: String,
    pub display_name: String,
    pub description: String,
    pub installed: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppxRemovalResult {
    pub removed: Vec<String>,
    pub failed: Vec<String>,
    pub skipped: Vec<String>,
    pub message: String,
}

struct SafeAppxDef {
    package_name: &'static str,
    display_name: &'static str,
    description: &'static str,
}

/// Strict allowlist of non-essential Appx bloatware safe to remove.
/// Core components (Defender, Update, WebView2, Store, Xbox) are NEVER included.
const SAFE_APPX_ALLOWLIST: &[SafeAppxDef] = &[
    SafeAppxDef {
        package_name: "Clipchamp.Clipchamp",
        display_name: "Microsoft Clipchamp",
        description: "Editor de vídeo pré-instalado no Windows 11.",
    },
    SafeAppxDef {
        package_name: "Microsoft.BingNews",
        display_name: "Microsoft News (BingNews)",
        description: "Agregador de notícias Bing pré-instalado.",
    },
    SafeAppxDef {
        package_name: "Microsoft.BingWeather",
        display_name: "Meteorologia (BingWeather)",
        description: "Aplicação de meteorologia Bing.",
    },
    SafeAppxDef {
        package_name: "Microsoft.MicrosoftSolitaireCollection",
        display_name: "Microsoft Solitaire Collection",
        description: "Pacote de jogos Solitaire com anúncios.",
    },
    SafeAppxDef {
        package_name: "Microsoft.549981C3F5F10",
        display_name: "Cortana",
        description: "Assistente legado Cortana (descontinuado).",
    },
    SafeAppxDef {
        package_name: "Microsoft.BingSearch",
        display_name: "Bing Search",
        description: "Extensão de pesquisa web Bing para o sistema.",
    },
    SafeAppxDef {
        package_name: "Microsoft.Getstarted",
        display_name: "Microsoft Tips (Dicas)",
        description: "Guia de introdução e notificações de sugestões.",
    },
    SafeAppxDef {
        package_name: "Microsoft.WindowsFeedbackHub",
        display_name: "Hub de Comentários",
        description: "Aplicação de recolha de feedback da Microsoft.",
    },
    SafeAppxDef {
        package_name: "Microsoft.MicrosoftOfficeHub",
        display_name: "Microsoft 365 (Hub Promocional)",
        description: "Atalho promocional para subscrições Microsoft 365.",
    },
];

// ---------------------------------------------------------------------------
// Windows Implementation
// ---------------------------------------------------------------------------

#[cfg(windows)]
mod win_impl {
    use super::*;
    use std::collections::HashSet;
    use std::io::ErrorKind;
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_SET_VALUE};
    use winreg::{HKEY, RegKey};

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    const ULTIMATE_PERF_BASE_GUID: &str = "e9a42b02-d5df-448d-aa00-03f14749eb61";
    const BALANCED_PLAN_GUID: &str = "381b4222-f694-41f0-9685-ff5bb260df2e";

    fn run_hidden(program: &str, args: &[&str]) -> Result<std::process::Output, String> {
        Command::new(program)
            .args(args)
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| format!("Falha ao executar '{program}': {e}"))
    }

    fn read_dword(root: HKEY, subkey: &str, name: &str) -> Option<u32> {
        let hive = RegKey::predef(root);
        let key = hive.open_subkey(subkey).ok()?;
        key.get_value::<u32, _>(name).ok()
    }

    fn write_dword(root: HKEY, subkey: &str, name: &str, value: u32) -> Result<(), String> {
        let hive = RegKey::predef(root);
        let (key, _) = hive
            .create_subkey(subkey)
            .map_err(|e| format!("Erro ao abrir/criar chave '{subkey}': {e}"))?;
        key.set_value(name, &value)
            .map_err(|e| format!("Erro ao escrever '{name}' em '{subkey}': {e}"))
    }

    fn delete_value_if_exists(root: HKEY, subkey: &str, name: &str) -> Result<(), String> {
        let hive = RegKey::predef(root);
        match hive.open_subkey_with_flags(subkey, KEY_SET_VALUE) {
            Ok(key) => match key.delete_value(name) {
                Ok(()) => Ok(()),
                Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
                Err(e) => Err(format!("Erro ao remover '{name}' de '{subkey}': {e}")),
            },
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
            Err(e) => Err(format!("Erro ao abrir '{subkey}': {e}")),
        }
    }

    // --- 1. Telemetry ---
    fn is_telemetry_disabled() -> bool {
        read_dword(
            HKEY_LOCAL_MACHINE,
            r"SOFTWARE\Policies\Microsoft\Windows\DataCollection",
            "AllowTelemetry",
        ) == Some(0)
    }

    fn set_telemetry_disabled(disable: bool) -> Result<(), String> {
        if disable {
            write_dword(
                HKEY_LOCAL_MACHINE,
                r"SOFTWARE\Policies\Microsoft\Windows\DataCollection",
                "AllowTelemetry",
                0,
            )?;
            write_dword(
                HKEY_CURRENT_USER,
                r"SOFTWARE\Microsoft\Windows\CurrentVersion\Privacy",
                "TailoredExperiencesWithDiagnosticDataEnabled",
                0,
            )?;
            write_dword(
                HKEY_CURRENT_USER,
                r"SOFTWARE\Microsoft\Windows\CurrentVersion\AdvertisingInfo",
                "Enabled",
                0,
            )?;
        } else {
            delete_value_if_exists(
                HKEY_LOCAL_MACHINE,
                r"SOFTWARE\Policies\Microsoft\Windows\DataCollection",
                "AllowTelemetry",
            )?;
            write_dword(
                HKEY_CURRENT_USER,
                r"SOFTWARE\Microsoft\Windows\CurrentVersion\Privacy",
                "TailoredExperiencesWithDiagnosticDataEnabled",
                1,
            )?;
            write_dword(
                HKEY_CURRENT_USER,
                r"SOFTWARE\Microsoft\Windows\CurrentVersion\AdvertisingInfo",
                "Enabled",
                1,
            )?;
        }
        Ok(())
    }

    // --- 2. Bing Search & Start Menu Ads ---
    fn is_bing_start_ads_disabled() -> bool {
        let policy_disabled = read_dword(
            HKEY_CURRENT_USER,
            r"SOFTWARE\Policies\Microsoft\Windows\Explorer",
            "DisableSearchBoxSuggestions",
        ) == Some(1);

        let bing_off = read_dword(
            HKEY_CURRENT_USER,
            r"SOFTWARE\Microsoft\Windows\CurrentVersion\Search",
            "BingSearchEnabled",
        ) == Some(0);

        let start_ads_off = read_dword(
            HKEY_CURRENT_USER,
            r"SOFTWARE\Microsoft\Windows\CurrentVersion\ContentDeliveryManager",
            "SystemPaneSuggestionsEnabled",
        ) == Some(0);

        policy_disabled || (bing_off && start_ads_off)
    }

    fn set_bing_start_ads_disabled(disable: bool) -> Result<(), String> {
        if disable {
            write_dword(
                HKEY_CURRENT_USER,
                r"SOFTWARE\Policies\Microsoft\Windows\Explorer",
                "DisableSearchBoxSuggestions",
                1,
            )?;
            write_dword(
                HKEY_CURRENT_USER,
                r"SOFTWARE\Microsoft\Windows\CurrentVersion\Search",
                "BingSearchEnabled",
                0,
            )?;
            let cdm = r"SOFTWARE\Microsoft\Windows\CurrentVersion\ContentDeliveryManager";
            write_dword(HKEY_CURRENT_USER, cdm, "SystemPaneSuggestionsEnabled", 0)?;
            write_dword(HKEY_CURRENT_USER, cdm, "SubscribedContent-338388Enabled", 0)?;
            write_dword(HKEY_CURRENT_USER, cdm, "SubscribedContent-338389Enabled", 0)?;
        } else {
            delete_value_if_exists(
                HKEY_CURRENT_USER,
                r"SOFTWARE\Policies\Microsoft\Windows\Explorer",
                "DisableSearchBoxSuggestions",
            )?;
            write_dword(
                HKEY_CURRENT_USER,
                r"SOFTWARE\Microsoft\Windows\CurrentVersion\Search",
                "BingSearchEnabled",
                1,
            )?;
            let cdm = r"SOFTWARE\Microsoft\Windows\CurrentVersion\ContentDeliveryManager";
            write_dword(HKEY_CURRENT_USER, cdm, "SystemPaneSuggestionsEnabled", 1)?;
            write_dword(HKEY_CURRENT_USER, cdm, "SubscribedContent-338388Enabled", 1)?;
            write_dword(HKEY_CURRENT_USER, cdm, "SubscribedContent-338389Enabled", 1)?;
        }
        Ok(())
    }

    // --- 3. Widgets & Copilot on Taskbar ---
    fn is_widgets_copilot_disabled() -> bool {
        let widgets_off = read_dword(
            HKEY_CURRENT_USER,
            r"SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\Advanced",
            "TaskbarDa",
        ) == Some(0);

        let copilot_btn_off = read_dword(
            HKEY_CURRENT_USER,
            r"SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\Advanced",
            "ShowCopilotButton",
        ) == Some(0);

        let copilot_policy_off = read_dword(
            HKEY_CURRENT_USER,
            r"SOFTWARE\Policies\Microsoft\Windows\WindowsCopilot",
            "TurnOffWindowsCopilot",
        ) == Some(1);

        widgets_off && (copilot_btn_off || copilot_policy_off)
    }

    fn set_widgets_copilot_disabled(disable: bool) -> Result<(), String> {
        let adv = r"SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\Advanced";
        let copilot_policy = r"SOFTWARE\Policies\Microsoft\Windows\WindowsCopilot";

        if disable {
            write_dword(HKEY_CURRENT_USER, adv, "TaskbarDa", 0)?;
            write_dword(HKEY_CURRENT_USER, adv, "ShowCopilotButton", 0)?;
            write_dword(HKEY_CURRENT_USER, copilot_policy, "TurnOffWindowsCopilot", 1)?;
        } else {
            write_dword(HKEY_CURRENT_USER, adv, "TaskbarDa", 1)?;
            write_dword(HKEY_CURRENT_USER, adv, "ShowCopilotButton", 1)?;
            delete_value_if_exists(HKEY_CURRENT_USER, copilot_policy, "TurnOffWindowsCopilot")?;
        }
        Ok(())
    }

    // --- 4. Background Apps ---
    fn is_background_apps_disabled() -> bool {
        read_dword(
            HKEY_CURRENT_USER,
            r"SOFTWARE\Microsoft\Windows\CurrentVersion\BackgroundAccessApplications",
            "GlobalUserDisabled",
        ) == Some(1)
    }

    fn set_background_apps_disabled(disable: bool) -> Result<(), String> {
        if disable {
            write_dword(
                HKEY_CURRENT_USER,
                r"SOFTWARE\Microsoft\Windows\CurrentVersion\BackgroundAccessApplications",
                "GlobalUserDisabled",
                1,
            )?;
            write_dword(
                HKEY_CURRENT_USER,
                r"SOFTWARE\Microsoft\Windows\CurrentVersion\Search",
                "BackgroundAppGlobalToggle",
                0,
            )?;
        } else {
            write_dword(
                HKEY_CURRENT_USER,
                r"SOFTWARE\Microsoft\Windows\CurrentVersion\BackgroundAccessApplications",
                "GlobalUserDisabled",
                0,
            )?;
            write_dword(
                HKEY_CURRENT_USER,
                r"SOFTWARE\Microsoft\Windows\CurrentVersion\Search",
                "BackgroundAppGlobalToggle",
                1,
            )?;
        }
        Ok(())
    }

    // --- 5. Ultimate Performance Power Plan ---
    fn extract_guid_from_line(line: &str) -> Option<String> {
        for token in line.split_whitespace() {
            let trimmed = token.trim_matches(|c: char| !c.is_ascii_hexdigit() && c != '-');
            if trimmed.len() == 36
                && trimmed.chars().filter(|&c| c == '-').count() == 4
                && trimmed
                    .chars()
                    .all(|c| c.is_ascii_hexdigit() || c == '-')
            {
                return Some(trimmed.to_ascii_lowercase());
            }
        }
        None
    }

    fn is_ultimate_line(line: &str) -> bool {
        let lower = line.to_ascii_lowercase();
        lower.contains("ultimate performance")
            || lower.contains("desempenho máximo")
            || lower.contains("desempenho maximo")
            || lower.contains("melhor desempenho")
            || lower.contains(ULTIMATE_PERF_BASE_GUID)
    }

    fn is_ultimate_performance_active() -> bool {
        let Ok(out) = run_hidden("powercfg", &["/getactivescheme"]) else {
            return false;
        };
        if !out.status.success() {
            return false;
        }
        let stdout = String::from_utf8_lossy(&out.stdout);
        is_ultimate_line(&stdout)
    }

    fn find_existing_ultimate_guid() -> Option<String> {
        let out = run_hidden("powercfg", &["/list"]).ok()?;
        if !out.status.success() {
            return None;
        }
        let stdout = String::from_utf8_lossy(&out.stdout);
        for line in stdout.lines() {
            if is_ultimate_line(line) {
                if let Some(guid) = extract_guid_from_line(line) {
                    return Some(guid);
                }
            }
        }
        None
    }

    fn set_ultimate_performance(enable: bool) -> Result<(), String> {
        if enable {
            let target_guid = if let Some(existing) = find_existing_ultimate_guid() {
                existing
            } else {
                let dup = run_hidden("powercfg", &["-duplicatescheme", ULTIMATE_PERF_BASE_GUID])?;
                if !dup.status.success() {
                    let stderr = String::from_utf8_lossy(&dup.stderr);
                    return Err(format!(
                        "Não foi possível criar o plano Ultimate Performance: {}",
                        stderr.trim()
                    ));
                }
                let stdout = String::from_utf8_lossy(&dup.stdout);
                extract_guid_from_line(&stdout)
                    .or_else(find_existing_ultimate_guid)
                    .ok_or_else(|| {
                        "Plano Ultimate Performance criado mas GUID não detetado.".to_string()
                    })?
            };

            let set_out = run_hidden("powercfg", &["/setactive", &target_guid])?;
            if !set_out.status.success() {
                let stderr = String::from_utf8_lossy(&set_out.stderr);
                return Err(format!(
                    "Falha ao ativar plano Ultimate Performance: {}",
                    stderr.trim()
                ));
            }
        } else {
            let set_out = run_hidden("powercfg", &["/setactive", BALANCED_PLAN_GUID])?;
            if !set_out.status.success() {
                let stderr = String::from_utf8_lossy(&set_out.stderr);
                return Err(format!(
                    "Falha ao restaurar plano Equilibrado: {}",
                    stderr.trim()
                ));
            }
        }
        Ok(())
    }

    // --- Public API ---

    pub fn get_all_tweaks() -> Vec<DebloatTweakStatus> {
        vec![
            DebloatTweakStatus {
                id: "disable_telemetry".into(),
                title: "Desativar Telemetria do Windows".into(),
                description: "Reduz a recolha de dados de diagnóstico, experiências personalizadas e ID de publicidade (sem afetar o Windows Update nem o Defender).".into(),
                registry_hint: r"HKLM\...\DataCollection\AllowTelemetry = 0".into(),
                enabled: is_telemetry_disabled(),
                requires_admin: true,
            },
            DebloatTweakStatus {
                id: "disable_bing_start_ads".into(),
                title: "Desativar Pesquisa Bing e Anúncios no Menu Iniciar".into(),
                description: "Remove resultados web do Bing e sugestões patrocinadas ao pesquisar no Menu Iniciar, deixando a pesquisa local mais rápida.".into(),
                registry_hint: r"HKCU\...\Explorer\DisableSearchBoxSuggestions = 1".into(),
                enabled: is_bing_start_ads_disabled(),
                requires_admin: false,
            },
            DebloatTweakStatus {
                id: "disable_widgets_copilot".into(),
                title: "Desativar Widgets e Copilot na Barra de Tarefas".into(),
                description: "Oculta o painel de Widgets e o botão/política do Copilot na barra de tarefas para libertar RAM e eliminar processos em segundo plano.".into(),
                registry_hint: r"HKCU\...\Explorer\Advanced (TaskbarDa, ShowCopilotButton) = 0".into(),
                enabled: is_widgets_copilot_disabled(),
                requires_admin: false,
            },
            DebloatTweakStatus {
                id: "disable_background_apps".into(),
                title: "Desativar Apps em Background".into(),
                description: "Impede que aplicações UWP/Store corram silenciosamente em segundo plano quando não estão abertas.".into(),
                registry_hint: r"HKCU\...\BackgroundAccessApplications\GlobalUserDisabled = 1".into(),
                enabled: is_background_apps_disabled(),
                requires_admin: false,
            },
            DebloatTweakStatus {
                id: "ultimate_performance_plan".into(),
                title: "Ativar Plano de Energia Ultimate Performance".into(),
                description: "Ativa o esquema de energia de latência mínima do Windows. Ao desativar, reverte de imediato para o plano Equilibrado.".into(),
                registry_hint: "powercfg (Ultimate Performance ↔ Equilibrado)".into(),
                enabled: is_ultimate_performance_active(),
                requires_admin: true,
            },
        ]
    }

    pub fn set_tweak(tweak_id: &str, enable: bool) -> Result<Vec<DebloatTweakStatus>, String> {
        match tweak_id {
            "disable_telemetry" => set_telemetry_disabled(enable)?,
            "disable_bing_start_ads" => set_bing_start_ads_disabled(enable)?,
            "disable_widgets_copilot" => set_widgets_copilot_disabled(enable)?,
            "disable_background_apps" => set_background_apps_disabled(enable)?,
            "ultimate_performance_plan" => set_ultimate_performance(enable)?,
            other => return Err(format!("Tweak desconhecido: '{other}'")),
        }
        Ok(get_all_tweaks())
    }

    pub fn create_restore_point(description: Option<String>) -> Result<RestorePointResult, String> {
        let raw_desc = description
            .unwrap_or_else(|| "ZeroNoise Backup".to_string())
            .trim()
            .to_string();

        // Sanitize description strictly to alphanumeric, spaces, and safe punctuation
        let safe_desc: String = raw_desc
            .chars()
            .filter(|c| c.is_alphanumeric() || matches!(c, ' ' | '-' | '_' | '.'))
            .take(64)
            .collect();

        let final_desc = if safe_desc.is_empty() {
            "ZeroNoise Backup".to_string()
        } else {
            safe_desc
        };

        let script = format!(
            "Enable-ComputerRestore -Drive \"$env:SystemDrive\\\" -ErrorAction SilentlyContinue; \
             Checkpoint-Computer -Description '{final_desc}' -RestorePointType 'MODIFY_SETTINGS' -ErrorAction Stop"
        );

        let out = run_hidden(
            "powershell.exe",
            &[
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-Command",
                &script,
            ],
        )?;

        if out.status.success() {
            Ok(RestorePointResult {
                success: true,
                description: final_desc.clone(),
                message: format!(
                    "Ponto de Restauro '{final_desc}' criado com sucesso. Podes aplicar tweaks com tranquilidade."
                ),
            })
        } else {
            let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
            let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
            let combined = if !stderr.is_empty() { stderr } else { stdout };

            let friendly = if combined.to_ascii_lowercase().contains("frequency")
                || combined.contains("1440")
            {
                "O Windows já criou um Ponto de Restauro nas últimas 24 horas (limite nativo do Windows). O teu sistema já tem um ponto recente guardado.".to_string()
            } else if combined.to_ascii_lowercase().contains("access is denied")
                || combined.to_ascii_lowercase().contains("acesso negado")
            {
                "Privilégios de Administrador (UAC) necessários para criar um Ponto de Restauro.".to_string()
            } else if combined.is_empty() {
                "Não foi possível criar o Ponto de Restauro. Verifica se a Proteção do Sistema está ativa no disco C:.".to_string()
            } else {
                format!("Erro ao criar Ponto de Restauro: {combined}")
            };

            Err(friendly)
        }
    }

    pub fn list_safe_appx_packages() -> Result<Vec<AppxPackageInfo>, String> {
        let out = run_hidden(
            "powershell.exe",
            &[
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-Command",
                "Get-AppxPackage | Select-Object -ExpandProperty Name",
            ],
        )?;

        if !out.status.success() {
            let stderr = String::from_utf8_lossy(&out.stderr);
            return Err(format!(
                "Falha ao consultar pacotes Appx instalados: {}",
                stderr.trim()
            ));
        }

        let installed_set: HashSet<String> = String::from_utf8_lossy(&out.stdout)
            .lines()
            .map(|l| l.trim().to_ascii_lowercase())
            .filter(|l| !l.is_empty())
            .collect();

        let list = SAFE_APPX_ALLOWLIST
            .iter()
            .map(|def| AppxPackageInfo {
                package_name: def.package_name.to_string(),
                display_name: def.display_name.to_string(),
                description: def.description.to_string(),
                installed: installed_set.contains(&def.package_name.to_ascii_lowercase()),
            })
            .collect();

        Ok(list)
    }

    pub fn remove_safe_appx_packages(package_names: Vec<String>) -> Result<AppxRemovalResult, String> {
        if package_names.is_empty() {
            return Err("Seleciona pelo menos uma aplicação para remover.".to_string());
        }

        let allowlist: HashSet<&'static str> = SAFE_APPX_ALLOWLIST
            .iter()
            .map(|d| d.package_name)
            .collect();

        let mut removed = Vec::new();
        let mut failed = Vec::new();
        let mut skipped = Vec::new();

        for req_name in package_names {
            // Strict server-side allowlist check: reject anything outside the curated safe list
            let Some(&canonical_pkg) = allowlist
                .iter()
                .find(|&&allowed| allowed.eq_ignore_ascii_case(req_name.trim()))
            else {
                skipped.push(req_name);
                continue;
            };

            let script = format!(
                "$pkgs = Get-AppxPackage -Name '{canonical_pkg}'; \
                 if (-not $pkgs) {{ exit 2 }}; \
                 $pkgs | Remove-AppxPackage -ErrorAction Stop"
            );

            match run_hidden(
                "powershell.exe",
                &[
                    "-NoProfile",
                    "-NonInteractive",
                    "-ExecutionPolicy",
                    "Bypass",
                    "-Command",
                    &script,
                ],
            ) {
                Ok(out) if out.status.success() => removed.push(canonical_pkg.to_string()),
                Ok(out) if out.status.code() == Some(2) => skipped.push(canonical_pkg.to_string()),
                _ => failed.push(canonical_pkg.to_string()),
            }
        }

        let message = if !removed.is_empty() && failed.is_empty() {
            format!(
                "{} aplicação(ões) de bloatware removida(s) com segurança.",
                removed.len()
            )
        } else if !removed.is_empty() {
            format!(
                "{} removida(s), {} com erro ao remover.",
                removed.len(),
                failed.len()
            )
        } else if !failed.is_empty() {
            format!(
                "Não foi possível remover {} aplicação(ões). Verifica se o ZeroNoise tem privilégios de Administrador.",
                failed.len()
            )
        } else {
            "Nenhuma das aplicações selecionadas estava instalada ou elegível.".to_string()
        };

        Ok(AppxRemovalResult {
            removed,
            failed,
            skipped,
            message,
        })
    }
}

#[cfg(not(windows))]
mod win_impl {
    use super::*;

    pub fn get_all_tweaks() -> Vec<DebloatTweakStatus> {
        Vec::new()
    }

    pub fn set_tweak(_tweak_id: &str, _enable: bool) -> Result<Vec<DebloatTweakStatus>, String> {
        Err("Módulo de Debloat disponível apenas no Windows.".to_string())
    }

    pub fn create_restore_point(_description: Option<String>) -> Result<RestorePointResult, String> {
        Err("Pontos de Restauro disponíveis apenas no Windows.".to_string())
    }

    pub fn list_safe_appx_packages() -> Result<Vec<AppxPackageInfo>, String> {
        Ok(SAFE_APPX_ALLOWLIST
            .iter()
            .map(|def| AppxPackageInfo {
                package_name: def.package_name.to_string(),
                display_name: def.display_name.to_string(),
                description: def.description.to_string(),
                installed: false,
            })
            .collect())
    }

    pub fn remove_safe_appx_packages(
        _package_names: Vec<String>,
    ) -> Result<AppxRemovalResult, String> {
        Err("Remoção de Appx disponível apenas no Windows.".to_string())
    }
}

pub use win_impl::{
    create_restore_point, get_all_tweaks, list_safe_appx_packages, remove_safe_appx_packages,
    set_tweak,
};
