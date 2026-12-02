import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  Activity,
  Cpu,
  Gamepad2,
  Layers,
  Lock,
  MemoryStick,
  Minimize2,
  RotateCcw,
  Shield,
  Sparkles,
  Zap,
} from "lucide-react";
import { TitleBar } from "./components/TitleBar";
import { Sidebar } from "./components/Sidebar";
import type {
  AppEnvironmentInfo,
  NavTab,
  PollingStatusPayload,
} from "./types/system";

const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>("dashboard");
  const [envInfo, setEnvInfo] = useState<AppEnvironmentInfo>({
    version: "0.1.0",
    isElevated: false,
    pollingActive: true,
    pollingIntervalMs: 1500,
  });
  const [polling, setPolling] = useState<PollingStatusPayload>({
    active: true,
    intervalMs: 1500,
    tickCount: 0,
  });

  useEffect(() => {
    if (!isTauriRuntime()) return;

    let mounted = true;
    const unlisteners: Array<() => void> = [];

    const bootstrap = async () => {
      try {
        const [env, status] = await Promise.all([
          invoke<AppEnvironmentInfo>("get_app_environment"),
          invoke<PollingStatusPayload>("get_polling_status"),
        ]);
        if (!mounted) return;
        setEnvInfo(env);
        setPolling(status);
      } catch {
        // Ignore outside Tauri context
      }

      const unlistenStatus = await listen<PollingStatusPayload>(
        "polling-status",
        (event) => {
          if (mounted) setPolling(event.payload);
        }
      );

      const unlistenTick = await listen<PollingStatusPayload>(
        "polling-tick",
        (event) => {
          if (mounted) setPolling(event.payload);
        }
      );

      unlisteners.push(unlistenStatus, unlistenTick);
    };

    bootstrap();

    return () => {
      mounted = false;
      unlisteners.forEach((fn) => fn());
    };
  }, []);

  const handleTestTray = async () => {
    if (!isTauriRuntime()) return;
    await invoke("hide_to_tray");
  };

  return (
    <div className="h-screen w-screen flex flex-col bg-[#09090B] text-zinc-100 overflow-hidden border border-white/[0.06]">
      {/* Subtle OLED ambient glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden"
      >
        <div className="absolute -top-32 left-1/3 w-96 h-64 rounded-full bg-emerald-500/[0.04] blur-3xl" />
        <div className="absolute -bottom-32 right-1/4 w-96 h-64 rounded-full bg-cyan-500/[0.03] blur-3xl" />
      </div>

      {/* Custom Frameless Title Bar */}
      <TitleBar
        version={envInfo.version}
        isElevated={envInfo.isElevated}
        pollingActive={polling.active}
        pollingIntervalMs={polling.intervalMs}
      />

      {/* Main App Shell */}
      <div className="relative z-10 flex-1 flex min-h-0">
        <Sidebar activeTab={activeTab} onSelectTab={setActiveTab} />

        <main className="flex-1 overflow-y-auto p-6">
          {activeTab === "dashboard" && (
            <section
              key="dashboard"
              className="animate-view-enter max-w-4xl mx-auto space-y-6"
            >
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h1 className="text-xl font-semibold tracking-tight text-zinc-100">
                    Monitorização Leve
                  </h1>
                  <p className="text-[13px] text-zinc-400 mt-1">
                    Visão geral em tempo real com consumo mínimo de CPU e pausa
                    automática na System Tray.
                  </p>
                </div>

                <button
                  type="button"
                  disabled
                  title="Disponível na Fase 2 (EmptyWorkingSet)"
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-[12.5px] font-medium bg-white/[0.04] border border-white/[0.08] text-zinc-400 cursor-not-allowed"
                >
                  <Sparkles className="w-3.5 h-3.5 text-emerald-400/70" />
                  <span>Limpar RAM em Espera</span>
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/[0.05] text-zinc-500">
                    Fase 2
                  </span>
                </button>
              </div>

              {/* Metric Cards Skeleton (Ready for Phase 2 sysinfo delta stream) */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="glass-panel glass-panel-hover rounded-2xl p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-medium text-zinc-400">
                      Uso de CPU
                    </span>
                    <Cpu className="w-4 h-4 text-emerald-400/80" />
                  </div>
                  <div className="mt-3 flex items-baseline gap-2">
                    <span className="text-2xl font-semibold font-mono tracking-tight text-zinc-200">
                      — %
                    </span>
                    <span className="text-[11px] text-zinc-500">
                      sysinfo (Fase 2)
                    </span>
                  </div>
                </div>

                <div className="glass-panel glass-panel-hover rounded-2xl p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-medium text-zinc-400">
                      Memória RAM
                    </span>
                    <MemoryStick className="w-4 h-4 text-cyan-400/80" />
                  </div>
                  <div className="mt-3 flex items-baseline gap-2">
                    <span className="text-2xl font-semibold font-mono tracking-tight text-zinc-200">
                      — / — GB
                    </span>
                    <span className="text-[11px] text-zinc-500">
                      sysinfo (Fase 2)
                    </span>
                  </div>
                </div>

                <div className="glass-panel glass-panel-hover rounded-2xl p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-medium text-zinc-400">
                      Processos Ativos
                    </span>
                    <Layers className="w-4 h-4 text-zinc-400" />
                  </div>
                  <div className="mt-3 flex items-baseline gap-2">
                    <span className="text-2xl font-semibold font-mono tracking-tight text-zinc-200">
                      —
                    </span>
                    <span className="text-[11px] text-zinc-500">
                      Em execução
                    </span>
                  </div>
                </div>
              </div>

              {/* Phase 1 Active Runtime Card: Zero-CPU Tray Polling Verification */}
              <div className="glass-panel rounded-2xl p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <Activity className="w-4 h-4 text-emerald-400" />
                      <h2 className="text-[14px] font-semibold text-zinc-100">
                        Motor de Polling &amp; System Tray (Ativo)
                      </h2>
                    </div>
                    <p className="text-[12.5px] text-zinc-400 max-w-xl leading-relaxed">
                      A thread de monitorização em Rust usa uma{" "}
                      <code className="px-1.5 py-0.5 rounded bg-white/[0.05] text-zinc-200 text-[11.5px]">
                        Condvar
                      </code>{" "}
                      bloqueante: quando a janela é fechada para a bandeja do
                      sistema, o ciclo para completamente (0 wakeups/seg).
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={handleTestTray}
                    className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-[12.5px] font-medium bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 transition-colors cursor-pointer"
                  >
                    <Minimize2 className="w-3.5 h-3.5" />
                    <span>Esconder na Tray</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-5 pt-4 border-t border-white/[0.06]">
                  <div>
                    <p className="text-[11px] text-zinc-500">Estado do Polling</p>
                    <p className="text-[13px] font-medium text-emerald-400 mt-0.5">
                      {polling.active ? "Ativo" : "Pausado (0% CPU)"}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-zinc-500">Intervalo</p>
                    <p className="text-[13px] font-mono text-zinc-200 mt-0.5">
                      {polling.intervalMs} ms
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-zinc-500">Ciclos Emitidos</p>
                    <p className="text-[13px] font-mono text-zinc-200 mt-0.5">
                      #{polling.tickCount}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-zinc-500">Privilégios UAC</p>
                    <p className="text-[13px] font-medium text-zinc-200 mt-0.5">
                      {envInfo.isElevated ? "Administrador" : "Padrão"}
                    </p>
                  </div>
                </div>
              </div>
            </section>
          )}

          {activeTab === "focus" && (
            <section
              key="focus"
              className="animate-view-enter max-w-4xl mx-auto space-y-6"
            >
              <div>
                <h1 className="text-xl font-semibold tracking-tight text-zinc-100">
                  Game / Focus Mode
                </h1>
                <p className="text-[13px] text-zinc-400 mt-1">
                  Suspensão instantânea de processos pesados em background via{" "}
                  <code className="text-zinc-300">NtSuspendProcess</code> e
                  retoma exata via{" "}
                  <code className="text-zinc-300">NtResumeProcess</code>.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="glass-panel rounded-2xl p-5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-emerald-400">
                      <Gamepad2 className="w-4 h-4" />
                      <h2 className="text-[14px] font-semibold text-zinc-100">
                        Suspensão em 1 Clique
                      </h2>
                    </div>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-white/[0.05] text-zinc-400">
                      Fase 2
                    </span>
                  </div>
                  <p className="text-[12.5px] text-zinc-400 leading-relaxed">
                    Lista configurável de browsers, launchers secundários e
                    atualizadores para congelar durante sessões de jogo ou foco
                    sem fechar janelas nem perder contexto.
                  </p>
                </div>

                <div className="glass-panel rounded-2xl p-5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-cyan-400">
                      <Zap className="w-4 h-4" />
                      <h2 className="text-[14px] font-semibold text-zinc-100">
                        Auto-Trigger por .exe
                      </h2>
                    </div>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-white/[0.05] text-zinc-400">
                      Fase 4
                    </span>
                  </div>
                  <p className="text-[12.5px] text-zinc-400 leading-relaxed">
                    Deteta automaticamente quando um jogo ou aplicação escolhida
                    arranca, ativa o Focus Mode e retoma tudo assim que fecha.
                  </p>
                </div>
              </div>

              <div className="glass-panel rounded-2xl p-4 flex items-start gap-3 border-emerald-500/15">
                <Lock className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <p className="text-[12px] text-zinc-400 leading-relaxed">
                  <strong className="text-zinc-200 font-medium">
                    Safety Lock ativo por omissão:
                  </strong>{" "}
                  Processos críticos do Windows (<code>csrss.exe</code>,{" "}
                  <code>lsass.exe</code>, <code>dwm.exe</code>,{" "}
                  <code>explorer.exe</code>) e motores anti-cheat estão
                  permanentemente bloqueados contra suspensão.
                </p>
              </div>
            </section>
          )}

          {activeTab === "debloat" && (
            <section
              key="debloat"
              className="animate-view-enter max-w-4xl mx-auto space-y-6"
            >
              <div>
                <h1 className="text-xl font-semibold tracking-tight text-zinc-100">
                  Debloat Seguro e Reversível
                </h1>
                <p className="text-[13px] text-zinc-400 mt-1">
                  Controlo cirúrgico sobre o Registo do Windows e pacotes Appx,
                  com leitura do estado real e proteção por Ponto de Restauro.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="glass-panel rounded-2xl p-5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-emerald-400">
                      <RotateCcw className="w-4 h-4" />
                      <h2 className="text-[14px] font-semibold text-zinc-100">
                        Ponto de Restauro + Registo
                      </h2>
                    </div>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-white/[0.05] text-zinc-400">
                      Fase 3
                    </span>
                  </div>
                  <p className="text-[12.5px] text-zinc-400 leading-relaxed">
                    Criação de Ponto de Restauro (<code>Checkpoint-Computer</code>)
                    e toggles reversíveis via <code>winreg</code> para Telemetria,
                    Bing/Anúncios no Menu Iniciar, Widgets/Copilot, Apps em
                    Background e plano <em>Ultimate Performance</em>.
                  </p>
                </div>

                <div className="glass-panel rounded-2xl p-5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-cyan-400">
                      <Shield className="w-4 h-4" />
                      <h2 className="text-[14px] font-semibold text-zinc-100">
                        Limpeza Seletiva de Appx
                      </h2>
                    </div>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-white/[0.05] text-zinc-400">
                      Fase 3
                    </span>
                  </div>
                  <p className="text-[12.5px] text-zinc-400 leading-relaxed">
                    Remoção segura apenas de bloatware opcional (Clipchamp,
                    BingNews, BingWeather, Solitaire, Cortana). Nunca toca no
                    Windows Defender, Windows Update, WebView2 ou serviços
                    Microsoft Store/Xbox.
                  </p>
                </div>
              </div>
            </section>
          )}
        </main>
      </div>
    </div>
  );
}
