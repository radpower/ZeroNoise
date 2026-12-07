<p align="center">
  <img src="./docs/assets/hero-v3.svg" alt="ZeroNoise — Native Windows Performance Monitor & Debloater" width="100%" />
</p>

<h1 align="center">ZeroNoise</h1>

<p align="center">
  <strong>Zero background noise. Maximum gaming focus. ~0% CPU in standby.</strong><br />
  A native Windows desktop utility built in <strong>Rust + Tauri v2</strong> combining lightweight hardware telemetry, Game / Focus Mode (with EcoQoS, Auto-Trigger &amp; Crash Recovery), a multi-store Game Library Launcher, Hardware Benchmarks, Crosshair Studio, Anti-Cheat Readiness, and 100% reversible Windows gaming tweaks.
</p>

<p align="center">
  <a href="https://github.com/radpower/ZeroNoise/releases/latest">
    <img src="https://img.shields.io/github/v/release/radpower/ZeroNoise?style=flat-square&color=10b981&label=Latest%20Release" alt="Latest Release" />
  </a>
  <img src="https://img.shields.io/badge/Platform-Windows%2010%20%2F%2011-0ea5e9?style=flat-square" alt="Windows 10/11" />
  <img src="https://img.shields.io/badge/Core-Rust%20%2B%20Tauri%20v2-18181b?style=flat-square&logo=rust" alt="Rust + Tauri v2" />
  <img src="https://img.shields.io/badge/Anti--Cheat-100%25%20Safe-10b981?style=flat-square" alt="100% Anti-Cheat Safe" />
  <img src="https://img.shields.io/badge/Languages-EN%20%7C%20PT-8b5cf6?style=flat-square" alt="English and Portuguese" />
  <img src="https://img.shields.io/badge/License-MIT-71717a?style=flat-square" alt="MIT License" />
</p>

<p align="center">
  <a href="https://github.com/radpower/ZeroNoise/releases/latest"><strong>⬇ Download Windows Installer (.exe)</strong></a>
  &nbsp;•&nbsp;
  <a href="#features">Features</a>
  &nbsp;•&nbsp;
  <a href="#screenshots">Screenshots</a>
  &nbsp;•&nbsp;
  <a href="#anti-cheat--safety-guarantees">Anti-Cheat Safety</a>
  &nbsp;•&nbsp;
  <a href="#building-from-source">Build from Source</a>
</p>

---

## Screenshots

<p align="center">
  <strong>Overview &amp; Live Hardware Telemetry (v2.1.1)</strong><br />
  <img src="docs/assets/dashboard.png?v=2" alt="ZeroNoise Overview Dashboard" width="94%" />
</p>

<p align="center">
  <strong>Game / Focus Mode — Freeze, EcoQoS &amp; Reversible Boosts</strong><br />
  <img src="docs/assets/focus-mode.png?v=2" alt="ZeroNoise Focus Mode" width="94%" />
</p>

<p align="center">
  <strong>Game Library &amp; 1-Click Profile Launcher</strong><br />
  <img src="docs/assets/game-library.png?v=2" alt="ZeroNoise Game Library" width="94%" />
</p>

<p align="center">
  <strong>Hardware Benchmarks &amp; System Tools</strong><br />
  <img src="docs/assets/benchmarks.png" alt="ZeroNoise Hardware Benchmarks" width="49%" />
  <img src="docs/assets/system-tools.png" alt="ZeroNoise System Tools" width="49%" />
</p>

---

## Features

### 1. Ultra-Light Telemetry, Multi-Vendor GPU Metrics & Gaming Health Score
- **~0% CPU in Standby & Single-Instance Guard:** Closing the frameless Dark OLED window hides ZeroNoise to the System Tray and blocks the Rust telemetry thread on a `Condvar` (**0 wakeups/sec**). Re-launching the app cleanly wakes the existing tray window instead of spawning duplicates.
- **Delta-Only CPU, RAM & GPU Polling:** Live CPU %, CPU Temperature °C (when supported), RAM (used/available GB), **NVIDIA NVML** (Usage %, Temp °C, VRAM GB) and **AMD Radeon / Intel Arc live Windows PDH** GPU Usage % &amp; Dedicated VRAM metrics.
- **Gaming Health Score (0–100) &amp; HTML PC Report:** Live readiness gauge inspecting your core gaming settings with 1-click Fix actions, full hardware specs viewer, and Stream/Privacy-aware HTML PC Report export.
- **One-Click Standby RAM Trim:** Safely invokes Win32 `EmptyWorkingSet` across eligible background processes (strictly skipping games, system processes, and anti-cheats).

### 2. Floating Mini Game Bar, Crosshair Overlay Studio & Customizable Hotkeys
- **Zero-Injection Mini Game Bar (Default `Ctrl+Alt+G`):** Transparent, always-on-top Tauri window showing live CPU %, CPU °C, RAM GB, GPU %/°C, live Ping (ms), clock, and 1-click Focus Mode / RAM Trim / Audio Switcher controls — with **Multi-Monitor target selection**.
- **Crosshair Overlay Studio (Default `Ctrl+Alt+C`):** Full vector SVG crosshair editor with 6 Pro presets, shareable `ZNCH:` codes, zero-disk real-time preview sliders, **Multi-Monitor placement**, and **Per-Game Auto-Crosshair switching** (auto-restores on game exit).
- **Customizable Global Hotkeys:** Rebind all system-wide shortcuts right in Settings with live **conflict detection** if another app already owns a shortcut.

### 3. Game / Focus Mode, Dynamic Boosts & Crash Recovery
- **Per-App Control (`Freeze` vs `EcoQoS`):**
  - **Freeze (`NtSuspendProcess` / `NtResumeProcess`):** Suspends heavy background browsers, launchers, and updaters at 0% CPU and resumes them seamlessly right where they were.
  - **EcoQoS / Efficiency Mode (`ProcessPowerThrottling` + `BELOW_NORMAL_PRIORITY_CLASS`):** Pushes apps like Discord and Spotify onto **E-Cores** without cutting voice comms or audio.
- **Dynamic In-Game Boosts (Auto-Reverted on Exit):**
  - **0.5 ms Timer Resolution** (`NtSetTimerResolution` active only while gaming).
  - **Auto Ultimate Performance Power Plan** &amp; optional **Auto Gaming Audio Device Switch** (restores previous settings automatically).
  - **Auto Standby RAM Trim** &amp; optional pause of noisy disk services (`WSearch` and `SysMain`).
- **Automatic Crash Recovery (`recovery_state.json`):** If your PC or ZeroNoise closes unexpectedly while Focus Mode is active, the next launch safely verifies PIDs and restores suspended apps, power plan, services, display resolution, and audio device automatically.
- **Auto-Trigger by `.exe`:** Lightweight Win32 `CreateToolhelp32Snapshot` watcher (~0.15ms scan) automatically activates boosts, per-game resolution, and per-game crosshair when a game starts and restores everything when it closes.

### 4. Multi-Store Game Library Pro (7 Launchers + Top 100+ Catalog)
- **7-Store Auto-Detection:** Scans **Steam**, **Epic Games**, **Riot Games** (VALORANT, League of Legends), **Xbox Game Pass**, **Battle.net**, **EA App**, **Ubisoft Connect**, and **GOG**, plus any custom `.exe`.
- **Per-Game Automation:** Assign a custom **Focus Profile**, **Auto-Resolution &amp; Hz override**, and **Auto-Crosshair Preset** per game — all restored automatically when you exit, with full **Session History** (duration, peak GPU °C, peak RAM %).
- **De-Elevated Launch:** Launches games under your standard desktop user token via `explorer.exe` / official store launchers for seamless anti-cheat compatibility.

### 5. Dedicated Full Hardware Benchmark Suite & Game FPS Estimator
- **Native Rust Benchmarks:** CPU Single-Core &amp; Multi-Core, RAM Read/Write/Copy GB/s + Randomized 64MB Latency (ns), Storage Sequential Read/Write &amp; 4K Random IOPS, and 3D GPU WebGL stress with persistent AppData history (`records.json`).
- **Game Benchmark Modal:** VRAM-aware FPS estimator across popular competitive and AAA titles at 1080p, 1440p, and 4K.

### 6. System, Network, Input & Security Tools
- **Network Diagnostics:** Built-in Cloudflare Edge Speedtester, **Bufferbloat** &amp; NIC Link Diagnostics, Bandwidth Hogs scanner, Game Server Ping monitor, and Gaming DNS Benchmark &amp; Switcher.
- **Anti-Cheat &amp; Security Readiness:** Checks TPM 2.0, Secure Boot, HVCI, VBS, DMA protection, Read-Only Hardware IDs viewer, and Windows Crash Event Viewer.
- **Config Backup &amp; 1-Click Restore:** Auto-discovers CS2, VALORANT, Apex, Fortnite &amp; R6 config folders, creates local ZIP snapshots, and supports **1-Click Restore** with an automatic pre-restore safety snapshot.
- **Peripheral &amp; Display Suite:** Monitor Refresh Rate Switcher &amp; Display Test Modal, S.M.A.R.T. Disk Lifespan Health, Safe Temp &amp; GPU Shader Cache Cleaner, Windows Startup Manager, Power Plan Manager, **Winget Apps &amp; Runtimes Updater**, Aim/Reflex &amp; Sens Converter, Keyboard NKRO &amp; Mouse Polling/Chatter testers.

### 7. Localization, Onboarding, Themes & Signed Auto-Updater
- **English &amp; Portuguese (PT-PT):** Live UI language switcher plus bilingual NSIS installer.
- **Quick Setup Wizard:** 3-step first-launch onboarding for language, OLED accent theme, game library scan, and Windows Restore Point.
- **Reliable Elevated Autostart:** Registers Windows startup via **Task Scheduler (`RunLevel Highest`)** so elevated ZeroNoise launches reliably at logon without UAC blocking.
- **Native Discord Rich Presence (Local IPC), Stream/Privacy Mode, OLED Accent Themes, Reduced Motion Mode &amp; Minisign-verified GitHub Auto-Updater.**

---

## Anti-Cheat & Safety Guarantees

<p align="center">
  <img src="./docs/assets/safety-animated.svg" alt="ZeroNoise Anti-Cheat and Safety Architecture" width="100%" />
</p>

ZeroNoise is engineered to stay **100% compliant with every major anti-cheat** (Riot Vanguard, Easy Anti-Cheat, BattlEye, FACEIT, Ricochet, EA AntiCheat):
- **Never** opens handles to game executables or anti-cheat processes.
- **Never** injects DLLs, hooks APIs, or modifies game memory.
- **Never** touches `bcdedit`, kernel security mitigations, Windows Defender, Windows Update, Edge WebView2, or core Microsoft Store / Xbox services.
- **Hard-coded Safety Lock** prevents suspending critical Windows processes (`csrss.exe`, `lsass.exe`, `dwm.exe`, `explorer.exe`, `svchost.exe`, etc.) and automatically restores every managed process and boost on exit or crash recovery.

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Core / Backend** | Rust, Tauri v2, `sysinfo`, `windows`, `libloading`, `winreg`, `tauri-plugin-updater`, `tauri-plugin-process`, `tauri-plugin-shell` |
| **Frontend** | React 19, TypeScript, Tailwind CSS v4, Lucide Icons, `Space Grotesk` + `Plus Jakarta Sans` + `JetBrains Mono` |
| **Quality &amp; CI/CD** | GitHub Actions CI (`tsc`, `vite build`, `npm test`, `cargo test`, `cargo clippy`), strict CSP, React Error Boundaries |
| **Installer &amp; Distribution** | Custom Dark OLED NSIS Installer (`LZMA`, EN/PT), Minisign-verified GitHub Releases (+ optional Authenticode CI hook) |

---

## Building & Testing from Source

### Prerequisites
- Windows 10 / 11 (x64)
- [Rust toolchain (MSVC)](https://rustup.rs/) + Visual Studio C++ Build Tools
- [Node.js](https://nodejs.org/) (v20+)

```bash
# Install frontend dependencies
npm install

# Run in development mode
npm run tauri dev

# Run verification suite (TypeScript, frontend tests & Rust unit tests)
npm run build
npm test
$env:ZERONOISE_NO_UAC_MANIFEST="1"; cargo test --manifest-path src-tauri/Cargo.toml

# Build optimized release binary (.exe + NSIS installer with LTO)
npm run tauri build
```

---

## License

MIT
