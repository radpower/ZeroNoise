import type {
  DebloatTweakStatus,
  GameEntry,
  GamingHealthSummary,
} from "../types/system";

// Browser-only preview fixtures (never used in native Tauri runtime)
export const BROWSER_PREVIEW_GAMES: GameEntry[] = [
  {
    id: "steam-730",
    name: "Counter-Strike 2",
    source: "steam",
    launchTarget: "steam://rungameid/730",
    processName: "cs2.exe",
    profileId: "competitive-fps",
    coverUrl:
      "https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/730/header.jpg",
    favorite: true,
    launchCount: 42,
    lastPlayedAt: null,
    totalPlaytimeSecs: 152400,
    lastSessionSecs: 5400,
    peakGpuTemp: 64,
    crosshairPreset: "CS2 Pro Static",
  },
  {
    id: "riot-valorant",
    name: "VALORANT",
    source: "riot",
    launchTarget: "C:\\Riot Games\\Riot Client\\RiotClientServices.exe",
    processName: "valorant-win64-shipping.exe",
    profileId: "competitive-fps",
    coverUrl:
      "https://cmsassets.rgpub.io/sanity/images/dsfx7636/news_live/4c621d201c906d4df93ff9f11a91bf1f4c7bc4c0-1920x1080.jpg",
    favorite: true,
    launchCount: 31,
    lastPlayedAt: null,
    totalPlaytimeSecs: 88200,
    lastSessionSecs: 3600,
    peakGpuTemp: 59,
    crosshairPreset: "VALORANT Cyan Dot",
  },
  {
    id: "steam-1091500",
    name: "Cyberpunk 2077",
    source: "steam",
    launchTarget: "steam://rungameid/1091500",
    processName: "cyberpunk2077.exe",
    profileId: "balanced-gaming",
    coverUrl:
      "https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/1091500/header.jpg",
    favorite: false,
    launchCount: 18,
    lastPlayedAt: null,
    totalPlaytimeSecs: 46800,
    lastSessionSecs: 7200,
    peakGpuTemp: 71,
    crosshairPreset: null,
  },
  {
    id: "steam-1172470",
    name: "Apex Legends",
    source: "steam",
    launchTarget: "steam://rungameid/1172470",
    processName: "r5apex.exe",
    profileId: "competitive-fps",
    coverUrl:
      "https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/1172470/header.jpg",
    favorite: false,
    launchCount: 27,
    lastPlayedAt: null,
    totalPlaytimeSecs: 61200,
    lastSessionSecs: 4200,
    peakGpuTemp: 66,
    crosshairPreset: null,
  },
];

export const BROWSER_PREVIEW_TWEAKS: DebloatTweakStatus[] = [
  {
    id: "disable_game_dvr",
    category: "gaming",
    title: "Disable Xbox Game DVR (Background Capture)",
    description:
      "Turns off continuous background GPU video capture to reduce 1% low drops and input lag while keeping Store & Xbox intact.",
    registryHint: "GameDVR_Enabled = 0 & AppCaptureEnabled = 0",
    enabled: true,
    requiresAdmin: true,
    applyMode: "next-launch",
  },
  {
    id: "mmcss_gaming_priority",
    category: "gaming",
    title: "MMCSS Gaming Priority & Disable Network Throttling",
    description:
      "Prioritizes the Windows Multimedia Class Scheduler for games (High GPU/CPU priority) and removes network packet throttling.",
    registryHint: "HKLM\\...\\Multimedia\\SystemProfile\\Tasks\\Games",
    enabled: true,
    requiresAdmin: true,
    applyMode: "reboot",
  },
  {
    id: "disable_mouse_acceleration",
    category: "gaming",
    title: "Disable Mouse Acceleration (1:1 Raw Feel)",
    description:
      "Disables 'Enhance pointer precision' acceleration curve via live Win32 SPI_SETMOUSE for instant consistent aim.",
    registryHint: "SPI_SETMOUSE + HKCU\\Control Panel\\Mouse",
    enabled: true,
    requiresAdmin: false,
    applyMode: "instant",
  },
  {
    id: "disable_delivery_opt_p2p",
    category: "gaming",
    title: "Disable Windows Update P2P Upload (Stable Ping)",
    description:
      "Prevents Windows from uploading updates to other PCs using your bandwidth (keeps Windows Update working normally).",
    registryHint: "HKLM\\...\\DeliveryOptimization\\DODownloadMode = 0",
    enabled: true,
    requiresAdmin: true,
    applyMode: "instant",
  },
  {
    id: "disable_widgets_copilot",
    category: "privacy",
    title: "Disable Taskbar Widgets & Copilot",
    description:
      "Applies official Windows 11 policies to disable Widgets and Copilot persistently without Explorer reverting them.",
    registryHint:
      "HKLM\\...\\Dsh\\AllowNewsAndInterests = 0 & TurnOffWindowsCopilot = 1",
    enabled: true,
    requiresAdmin: true,
    applyMode: "explorer",
  },
];

export const BROWSER_PREVIEW_HEALTH: GamingHealthSummary = {
  score: 88,
  cpuBrand: "AMD Ryzen 7 7800X3D 8-Core",
  gpuName: "NVIDIA GeForce RTX 4070 Ti",
  totalRamGb: 32,
  checks: [
    {
      id: "game_mode",
      label: "Windows Game Mode & HAGS",
      passed: true,
      actionTab: "debloat",
      tweakId: "enable_game_mode_hags",
    },
    {
      id: "game_dvr",
      label: "Xbox Game DVR Disabled",
      passed: true,
      actionTab: "debloat",
      tweakId: "disable_game_dvr",
    },
    {
      id: "mmcss",
      label: "MMCSS Priority & No Throttling",
      passed: true,
      actionTab: "debloat",
      tweakId: "mmcss_gaming_priority",
    },
    {
      id: "mouse_accel",
      label: "1:1 Raw Mouse (No Accel)",
      passed: true,
      actionTab: "debloat",
      tweakId: "disable_mouse_acceleration",
    },
    {
      id: "power_plan",
      label: "Ultimate Performance Power",
      passed: false,
      actionTab: "debloat",
      tweakId: "ultimate_performance_plan",
    },
    {
      id: "auto_trigger",
      label: "Auto-Trigger Active",
      passed: true,
      actionTab: "focus",
      tweakId: null,
    },
  ],
};
