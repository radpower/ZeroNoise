<p align="center">
  <img src="docs/assets/banner.jpg" alt="ZeroNoise Banner" width="100%" />
</p>

<h1 align="center">ZeroNoise</h1>

<p align="center">
  <strong>Zero background noise. Maximum gaming focus. ~0% CPU in standby.</strong><br />
  A native Windows desktop utility built in <strong>Rust + Tauri v2</strong> combining lightweight telemetry, Game / Focus Mode (with EcoQoS &amp; Auto-Trigger), a Steam/Epic Game Library Launcher, and 100% reversible, anti-cheat-safe Windows gaming &amp; debloat tweaks.
</p>

<p align="center">
  <a href="https://github.com/radpower/ZeroNoise/releases/latest">
    <img src="https://img.shields.io/github/v/release/radpower/ZeroNoise?style=flat-square&color=10b981&label=Latest%20Release" alt="Latest Release" />
  </a>
  <img src="https://img.shields.io/badge/Platform-Windows%2010%20%2F%2011-0ea5e9?style=flat-square" alt="Windows 10/11" />
  <img src="https://img.shields.io/badge/Core-Rust%20%2B%20Tauri%20v2-18181b?style=flat-square&logo=rust" alt="Rust + Tauri v2" />
  <img src="https://img.shields.io/badge/Anti--Cheat-100%25%20Safe-10b981?style=flat-square" alt="100% Anti-Cheat Safe" />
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
  <strong>Dashboard &amp; Delta Telemetry</strong><br />
  <img src="docs/assets/dashboard.png" alt="ZeroNoise Dashboard" width="92%" />
</p>

<p align="center">
  <strong>Game Library &amp; 1-Click Profile Launcher (Official Steam Artwork)</strong><br />
  <img src="docs/assets/game-library.png" alt="ZeroNoise Game Library" width="92%" />
</p>

<p align="center">
  <strong>Game / Focus Mode — Freeze, EcoQoS (E-Cores) &amp; Dynamic Gaming Boosts</strong><br />
  <img src="docs/assets/focus-mode.png" alt="ZeroNoise Focus Mode" width="92%" />
</p>

---

## Features

### 1. Ultra-Light Telemetry, GPU Metrics & Gaming Health Score
- **~0% CPU in Standby:** Closing the frameless Dark OLED window hides ZeroNoise to the Windows System Tray and blocks the Rust telemetry thread on a `Condvar` (**0 wakeups/sec**).
- **Delta-Only CPU, RAM & GPU Polling:** Live CPU %, RAM (used/available GB), **NVIDIA NVML GPU Usage %, Temperature °C, and VRAM GB** (with automatic Registry fallback for AMD/Intel GPUs), sending only changed values over IPC.
- **Gaming Health Score (0–100) & Rig Specs:** Live readiness gauge inspecting your core gaming settings with 1-click Fix actions.
- **One-Click Standby RAM Trim:** Safely invokes Win32 `EmptyWorkingSet` across eligible background processes (strictly skipping games, system processes, and anti-cheats).

### 2. Floating Mini Game Bar Overlay & Global Hotkeys
- **Zero-Injection Game Bar (`Ctrl+Alt+G`):** Native transparent, always-on-top Tauri window showing live CPU %, RAM GB, and GPU %/°C with 1-click Focus Mode and RAM Trim controls — zero DirectX hooks or DLL injection.
- **Instant Focus Toggle (`Ctrl+Alt+F`):** Toggle Game / Focus Mode from anywhere using zero-CPU Win32 `RegisterHotKey`.

### 3. System Tools (Speedtester, DNS Benchmark, Cleaner & Startup Manager)
- **Built-in Internet Speedtester:** Measures live Ping (ms), Jitter (ms), Download (Mbps), and Upload (Mbps) directly against Cloudflare Edge servers.
- **Gaming DNS Benchmark & Switcher:** Benchmarks Cloudflare (`1.1.1.1`), Google (`8.8.8.8`), Quad9 (`9.9.9.9`), and OpenDNS with 1-click apply, Flush DNS, and instant ISP DHCP restore.
- **Safe Temp & GPU Shader Cache Cleaner:** Scans and cleans `%TEMP%`, `C:\Windows\Temp`, DirectX Shader Cache, NVIDIA `DXCache`/`GLCache`, AMD `DxCache`/`GLCache`, and Delivery Optimization Cache while skipping locked files.
- **Windows Startup Apps Manager:** Reversible toggle switches using official `StartupApproved\Run` flags with Safety Lock protection.

### 4. Game / Focus Mode & Dynamic Boosts
- **Per-App Control (`Freeze` vs `EcoQoS`):**
  - **Freeze (`NtSuspendProcess` / `NtResumeProcess`):** Suspends heavy background browsers, launchers, and updaters at 0% CPU and resumes them seamlessly right where they were.
  - **EcoQoS / Efficiency Mode (`ProcessPowerThrottling` + `BELOW_NORMAL_PRIORITY_CLASS`):** Pushes apps like Discord and Spotify onto **E-Cores** without cutting voice comms or audio.
- **Dynamic In-Game Boosts (Auto-Reverted on Exit):**
  - **0.5 ms Timer Resolution** (`NtSetTimerResolution` active only while gaming).
  - **Auto Ultimate Performance Power Plan** (restores your previous power plan automatically).
  - **Auto Standby RAM Trim** on activation.
  - **Optional Pause of Noisy Disk Services** (`WSearch` and `SysMain`, automatically restarted on exit).
- **Auto-Trigger by `.exe`:** Lightweight Win32 `CreateToolhelp32Snapshot` watcher (~0.15ms scan) automatically enables Focus Mode when a configured game starts and restores everything when it closes.

### 5. Game Library Pro (Top 100+ Famous Games DB)
- **Steam, Epic & Riot Auto-Detection:** Scans all **Steam**, **Epic Games**, and **Riot Games** (VALORANT, League of Legends) installs with canonical deduplication, plus any custom `.exe`.
- **Top 100+ PC Games Catalog:** Built-in database mapping the 100+ most played PC games to their exact executables (e.g. `cs2.exe`, `valorant-win64-shipping.exe`, `r5apex.exe`) and official artwork.
- **Favorites & Per-Game Profiles:** Pin favorite titles to the top and link each game to its own local ZeroNoise boost profile.
- **De-Elevated Launch:** Launches games under your standard desktop user token via `explorer.exe` / official store launchers for seamless anti-cheat compatibility.

### 6. Local User Identity, Profiles & Signed Auto-Updater
- **Customizable Identity:** Set your own username and custom avatar photo directly in the title bar popover, stored 100% locally.
- **Unlimited Local Profiles:** Switch presets in one click, create custom profiles, and export/import profile JSONs.
- **Signed In-App Auto-Updater:** Custom Dark OLED NSIS installer (`ZeroNoise_*_x64-setup.exe`) with Minisign-verified GitHub Releases updates right inside the app.

### 7. Surgical & 100% Reversible Gaming & Debloat Tweaks
- **Mandatory Safety Backup:** One-click **Windows Restore Point** (`Checkpoint-Computer`) directly at the top of the panel.
- **16 Live-Inspected Registry Tweaks** (`winreg`, every toggle reads real Registry state and reverts cleanly):
  - **Gaming:** Disable Xbox Game DVR, MMCSS Gaming Priority & Disable Network Throttling, Disable Mouse Acceleration (1:1 Raw Feel), Enable Windows Game Mode & HAGS, Disable Nagle's Algorithm (`TCPNoDelay`), Disable Windows Update P2P Upload, Disable Sticky Keys (Shift 5x), Disable Audio Ducking, Optimize Fullscreen Behavior & Hide Game Bar Tips.
  - **Privacy & System:** Disable Windows Telemetry, Disable Bing Search & Start Menu Ads, Disable Taskbar Widgets & Copilot (official Win11 24H2+ policy), Disable Background UWP Apps, Disable Transparency Effects (Acrylic/Mica), Disable Window & Taskbar Animations, Permanent Ultimate Performance Power Plan.
- **Curated Appx Bloatware Cleanup:** Strict backend allowlist (`Clipchamp`, `BingNews`, `BingWeather`, `Solitaire`, `Cortana`, `BingSearch`, `Tips`, `Feedback Hub`, `Microsoft 365 Promo Hub`).

---

## Anti-Cheat & Safety Guarantees

ZeroNoise is engineered to stay **100% compliant with every major anti-cheat** (Riot Vanguard, Easy Anti-Cheat, BattlEye, FACEIT, Ricochet, EA AntiCheat):
- **Never** opens handles to game executables or anti-cheat processes.
- **Never** injects DLLs, hooks APIs, or modifies game memory.
- **Never** touches `bcdedit`, kernel security mitigations, Windows Defender, Windows Update, Edge WebView2, or core Microsoft Store / Xbox services.
- **Hard-coded Safety Lock** prevents suspending critical Windows processes (`csrss.exe`, `lsass.exe`, `dwm.exe`, `explorer.exe`, `svchost.exe`, etc.) and automatically restores every managed process and boost on exit.

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Core / Backend** | Rust, Tauri v2, `sysinfo`, `windows`, `libloading`, `winreg`, `tauri-plugin-updater`, `tauri-plugin-process`, `tauri-plugin-shell` |
| **Frontend** | React 19, TypeScript, Tailwind CSS v4, Lucide Icons, `Space Grotesk` + `Plus Jakarta Sans` + `JetBrains Mono` |
| **Installer & Distribution** | Custom Dark OLED NSIS Installer (`LZMA`), Minisign-verified GitHub Releases |

---

## Building from Source

### Prerequisites
- Windows 10 / 11 (x64)
- [Rust toolchain (MSVC)](https://rustup.rs/) + Visual Studio C++ Build Tools
- [Node.js](https://nodejs.org/) (v20+)

```bash
# Install frontend dependencies
npm install

# Run in development mode
npm run tauri dev

# Build optimized release binary (.exe + NSIS installer with LTO)
npm run tauri build
```

---

## License

MIT
