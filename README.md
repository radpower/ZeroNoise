# ZeroNoise

> **Zero background noise. Minimal footprint. Reversible control.**
>
> Aplicação desktop nativa para Windows (`.exe`) construída em **Rust + Tauri v2**, concebida para eliminar o ruído do sistema com consumo mínimo de CPU e RAM — combinando um **Monitor de Recursos leve**, **Game / Focus Mode** com suspensão inteligente de processos e um módulo de **Debloat Seguro e 100% Reversível**.

---

## English Overview

**ZeroNoise** is a lightweight, native Windows desktop utility built with **Rust**, **Tauri v2**, **React**, **TypeScript**, and **Tailwind CSS**.

### Core Principles
- **Near-Zero Footprint (~0% CPU in Tray):** Closing the window hides ZeroNoise to the Windows System Tray and completely halts telemetry/sensor polling via blocking condition variables until restored.
- **Lightweight Monitoring:** Efficient 1.5s–2s Rust backend polling (`sysinfo`) sending minimal delta updates to the UI, plus one-click standby memory trimming (`EmptyWorkingSet`).
- **Game / Focus Mode (Smart Process Suspension):** Freeze selected heavy background apps (`NtSuspendProcess`) to reclaim CPU and eliminate stuttering, then resume them seamlessly (`NtResumeProcess`), with automatic `.exe` game/app triggers and a hard-coded critical system process safety lock.
- **Safe & Reversible Windows Debloat:** Mandatory Windows Restore Point creation (`Checkpoint-Computer`), real-time Registry state inspection (`winreg`) for reversible privacy/performance toggles, and safe Appx bloatware removal — **never touching Windows Defender, Windows Update, Edge WebView2, or core Store/Xbox services**.

---

## Visão Geral (PT-PT)

O **ZeroNoise** é um utilitário nativo para Windows desenvolvido em **Rust + Tauri v2** focado em máxima eficiência e segurança.

### Funcionalidades Planeadas
1. **Dashboard & Monitorização Leve**
   - Métricas em tempo real de CPU (%), RAM usada/livre (GB) e processos ativos com polling inteligente.
   - Botão rápido **"Limpar RAM em Espera"** (`EmptyWorkingSet` em processos elegíveis).
2. **Game / Focus Mode (Suspensão Inteligente)**
   - Suspensão e retoma em 1 clique via `NtSuspendProcess` / `NtResumeProcess` (`ntdll.dll`).
   - **Auto-Trigger:** Ativação automática ao detetar o arranque de jogos ou aplicações `.exe` configuradas.
   - **Safety Lock:** Proteção rígida contra suspensão de processos críticos do Windows e sistemas anti-cheat.
3. **Debloat Cirúrgico e 100% Reversível**
   - Criação rápida de **Ponto de Restauro do Windows** antes de aplicar qualquer alteração.
   - Toggles reversíveis com leitura real do Registo do Windows (Telemetria, Bing/anúncios no Menu Iniciar, Widgets/Copilot, Apps em Background, plano *Ultimate Performance*).
   - Remoção seletiva apenas de bloatware Appx seguro (Clipchamp, BingNews, BingWeather, Solitaire, Cortana).

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Core / Backend** | Rust, Tauri v2, `sysinfo`, `windows`, `libloading`, `winreg`, `tauri-plugin-shell` |
| **Frontend** | React 19, TypeScript, Tailwind CSS v4, Lucide Icons |
| **Design** | Frameless Dark OLED (`#09090B`), subtle glassmorphism, System Tray integration |
| **Privileges** | Windows UAC Administrator manifest (`build.rs`) |

---

## Development Roadmap

- [x] **Fase 1:** Scaffolding Tauri v2 + React + Tailwind, configuração `Cargo.toml` + UAC manifest, janela *frameless* Dark OLED e System Tray com pausa total de polling.
- [x] **Fase 2:** Monitorização leve (`sysinfo` com delta), limpeza de RAM (`EmptyWorkingSet`) e Game/Focus Mode (`NtSuspendProcess` / `NtResumeProcess`) com safety lock.
- [x] **Fase 3:** Módulo de Debloat Seguro (Ponto de Restauro + Registo via `winreg` + remoção segura de Appx).
- [x] **Fase 4:** Polimento UI/UX (toasts, atalhos `Ctrl+1/2/3`), Auto-Trigger por `.exe` (`ToolHelp32` + seletor nativo) e configuração de build final otimizado (`--release` com LTO).
- [x] **Fase 5 (v0.2.0):** Gaming Boost Pack 100% Anti-Cheat Safe (EcoQoS / E-Cores, Timer `0.5ms`, Auto Power Plan, Auto RAM Trim, pausa temporária `WSearch`/`SysMain`), Tweaks Gaming reversíveis no Registo, instalador NSIS personalizado Dark OLED e Auto-Updater nativo in-app via GitHub Releases.
- [x] **v0.3.0:** Correção do toggle Widgets/Copilot no Windows 11 24H2+ (via política oficial `AllowNewsAndInterests`), Perfis Locais de utilizador (criar/trocar/exportar/importar JSON + Preferências da App), Biblioteca & Launcher de Jogos (auto-deteção Steam/Epic + lançamento anti-cheat safe com perfil associado) e 6 novos tweaks seguros (P2P Delivery Optimization, Sticky Keys, Audio Ducking, FSE/Game Bar Tips, Transparência e Animações).

---

## Getting Started

### Prerequisites
- Windows 10 / 11 (x64)
- [Rust toolchain](https://rustup.rs/) (`rustc` / `cargo`)
- [Node.js](https://nodejs.org/) (v20+)
- Microsoft Edge WebView2 Runtime (pre-installed on Windows 11)

### Run in Development
```bash
npm install
npm run tauri dev
```

### Build Optimized Release (`.exe`)
```bash
npm run tauri build
```

---

## License

MIT
