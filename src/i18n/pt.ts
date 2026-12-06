import type { TranslationDict } from "./en";

export const pt: TranslationDict = {
  nav: {
    groupGaming: "Gaming",
    groupSystem: "Sistema",
    dashboard: "Resumo",
    games: "Biblioteca",
    focus: "Modo Foco",
    debloat: "Otimizações",
    tools: "Ferramentas",
    benchmark: "Benchmark",
    profiles: "Definições",
    checkUpdates: "Procurar Atualizações",
    checkingUpdates: "A verificar...",
    quit: "Sair do ZeroNoise",
  },
  titlebar: {
    searchPlaceholder: "Pesquisa Rápida (Ctrl+K)",
    miniBar: "Mini Barra de Jogo",
    privacyOn: "Modo Privacidade Ativo",
    privacyOff: "Modo Privacidade",
    minimize: "Minimizar",
    maximize: "Maximizar",
    closeToTray: "Esconder na Barra de Sistema",
  },
  settings: {
    languageTitle: "Idioma da Interface",
    languageDesc: "Alterna a interface do ZeroNoise entre Inglês e Português (PT-PT).",
    hotkeysTitle: "Atalhos Globais",
    hotkeysDesc:
      "Personaliza os atalhos do sistema (0% CPU em espera). Conflitos com outras apps são detetados em tempo real.",
    hotkeyOverlay: "Alternar Mini Barra Overlay",
    hotkeyFocus: "Alternar Modo Jogo / Foco",
    hotkeyCrosshair: "Alternar Mira Overlay",
    hotkeyRecording: "Prime o atalho...",
    hotkeyReset: "Repor Padrão",
    hotkeyRegistered: "Ativo",
    hotkeyConflict: "Conflito",
    overlayMonitor: "Monitor Alvo do Overlay",
    overlayShowCpuTemp: "Temp CPU °C",
    overlayShowPing: "Ping (ms)",
    autostartDesc:
      "Usa o Agendador de Tarefas do Windows (Nível Máximo) para arrancar sem bloqueios de UAC.",
    reopenOnboarding: "Abrir Assistente Inicial",
  },
  crosshair: {
    targetMonitor: "Monitor Alvo",
    primaryAuto: "Monitor Principal (Auto)",
  },
  games: {
    crosshairPreset: "Mira Automática",
    crosshairNone: "Nenhuma",
    crosshairCurrent: "Personalizada Atual",
  },
  backups: {
    restore: "Restaurar",
    restoring: "A restaurar...",
    restoreConfirm:
      "Restaurar este backup? O ZeroNoise cria automaticamente uma cópia de segurança dos teus ficheiros atuais antes de restaurar.",
  },
  onboarding: {
    badge: "Configuração Rápida",
    stepOf: "Passo {step} de 3",
    skip: "Saltar por agora",
    back: "Voltar",
    next: "Continuar",
    finish: "Começar a Usar o ZeroNoise",
    step1Title: "Bem-vindo ao ZeroNoise",
    step1Desc:
      "Escolhe o teu idioma, cor OLED e nome local. Todos os dados ficam 100% guardados no teu PC.",
    languageLabel: "Idioma",
    usernameLabel: "Nome de Utilizador",
    themeLabel: "Tema OLED",
    step2Title: "Detetar a Tua Biblioteca de Jogos",
    step2Desc:
      "Deteta jogos da Steam, Epic, Riot, Xbox Game Pass, Battle.net, EA, Ubisoft e GOG e ativa o Auto-Trigger.",
    scanNow: "Detetar Jogos Instalados",
    scanning: "A procurar...",
    scannedCount: "{count} jogo(s) detetado(s)",
    autoTriggerLabel: "Ativar Auto-Trigger do Modo Foco",
    autoTriggerDesc:
      "Otimiza o PC automaticamente ao abrir um jogo e restaura tudo ao fechar.",
    step3Title: "Segurança Primeiro & Perfil Base",
    step3Desc:
      "Cria um Ponto de Restauro do Windows antes de aplicar tweaks e escolhe o teu perfil inicial.",
    restorePointBtn: "Criar Ponto de Restauro do Windows",
    creatingRestore: "A criar Ponto de Restauro...",
    restorePointDone: "Ponto de Restauro criado!",
    profileLabel: "Perfil de Otimização Inicial",
  },
} as const;
