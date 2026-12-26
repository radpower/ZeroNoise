export const en = {
  nav: {
    groupGaming: "Gaming",
    groupOptimize: "Optimize",
    groupSystem: "System",
    dashboard: "Overview",
    games: "Game Library",
    focus: "Focus Mode",
    overlays: "Overlays",
    rgb: "RGB Studio",
    hookShield: "Hook Shield",
    debloat: "Tweaks",
    tools: "Tools",
    benchmark: "Benchmark",
    profiles: "Settings",
    checkUpdates: "Check for Updates",
    checkingUpdates: "Checking...",
    quit: "Quit ZeroNoise",
  },
  titlebar: {
    searchPlaceholder: "Quick Search (Ctrl+K)",
    miniBar: "Mini Game Bar",
    privacyOn: "Privacy Mode On",
    privacyOff: "Privacy Mode",
    minimize: "Minimize",
    maximize: "Maximize",
    closeToTray: "Hide to System Tray",
  },
  settings: {
    languageTitle: "Interface Language",
    languageDesc: "Switch ZeroNoise UI between English and Portuguese (PT-PT).",
    hotkeysTitle: "Global Hotkeys",
    hotkeysDesc:
      "Customize system-wide shortcuts (zero CPU idle). Conflicts with other apps are detected live.",
    hotkeyOverlay: "Toggle Mini Game Bar Overlay",
    hotkeyFocus: "Toggle Game / Focus Mode",
    hotkeyCrosshair: "Toggle Crosshair Overlay",
    hotkeyRecording: "Press shortcut...",
    hotkeyReset: "Reset Defaults",
    hotkeyRegistered: "Active",
    hotkeyConflict: "Conflict",
    overlayMonitor: "Overlay Target Monitor",
    overlayShowCpuTemp: "CPU Temp °C",
    overlayShowPing: "Live Ping (ms)",
    autostartDesc:
      "Uses Windows Task Scheduler (RunLevel Highest) so elevated ZeroNoise launches reliably at logon.",
    reopenOnboarding: "Run Quick Setup Wizard",
  },
  crosshair: {
    targetMonitor: "Target Monitor",
    primaryAuto: "Primary Monitor (Auto)",
  },
  games: {
    crosshairPreset: "Auto Crosshair",
    crosshairNone: "None",
    crosshairCurrent: "Current Custom",
  },
  backups: {
    restore: "Restore",
    restoring: "Restoring...",
    restoreConfirm:
      "Restore this backup? ZeroNoise will automatically save a pre-restore safety snapshot of your current config first.",
  },
  wirelessBattery: {
    title: "Wireless Battery Taskbar Indicator",
    subtitle:
      "Live battery percentage badge in the Windows taskbar notification area for Bluetooth, XInput & 2.4GHz peripherals.",
    trayEnabled: "Taskbar Indicator",
    trayActive: "Active in Taskbar",
    trayOff: "Disabled",
    rescan: "Rescan",
    scanning: "Scanning...",
    autoLowest: "Auto (Lowest)",
    pinned: "Pinned",
    pinToTaskbar: "Pin",
    charging: "Charging",
    lowBattery: "Low",
    showTaskbarBadge: "Show directly on Windows Taskbar (always visible)",
    hideWhenEmpty: "Hide icon when no wireless devices are connected",
    lowThreshold: "Low Alert",
    pollInterval: "Interval",
    emptyState:
      "No wireless battery-reporting devices detected yet. Connect a Bluetooth headset/mouse/keyboard, Xbox controller, DualSense, or Logitech 2.4GHz peripheral and click Rescan.",
    trayPreviewLabel: "Taskbar Badge",
    supportedProtocols:
      "Logitech G HUB • Razer Synapse • SteelSeries • Corsair • HyperX • Bluetooth • Xbox • DualSense",
  },
  onboarding: {
    badge: "Quick Setup",
    stepOf: "Step {step} of 3",
    skip: "Skip for now",
    back: "Back",
    next: "Continue",
    finish: "Start Using ZeroNoise",
    step1Title: "Welcome to ZeroNoise",
    step1Desc:
      "Personalize your language, OLED accent theme, and local gamer profile. Everything stays 100% local on your PC.",
    languageLabel: "Language",
    usernameLabel: "Display Name",
    themeLabel: "OLED Accent Theme",
    step2Title: "Scan Your Game Library",
    step2Desc:
      "Detect games installed on Steam, Epic, Riot, Xbox Game Pass, Battle.net, EA, Ubisoft & GOG and enable Auto-Trigger.",
    scanNow: "Scan Installed Games",
    scanning: "Scanning...",
    scannedCount: "{count} game(s) detected",
    autoTriggerLabel: "Enable Auto-Trigger Focus Mode",
    autoTriggerDesc:
      "Automatically boosts your PC when a game launches and restores everything when you exit.",
    step3Title: "Safety First & Default Profile",
    step3Desc:
      "Create a Windows System Restore Point before tweaking and choose your preferred optimization preset.",
    restorePointBtn: "Create Windows Restore Point",
    creatingRestore: "Creating Restore Point...",
    restorePointDone: "Restore Point created!",
    profileLabel: "Starting Optimization Profile",
  },
} as const;

export type DeepString<T> = {
  [K in keyof T]: T[K] extends string ? string : DeepString<T[K]>;
};

export type TranslationDict = DeepString<typeof en>;
