import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { RotateCcw, Shield } from "lucide-react";
import { TitleBar } from "./components/TitleBar";
import { Sidebar } from "./components/Sidebar";
import { DashboardView } from "./components/DashboardView";
import { FocusModeView } from "./components/FocusModeView";
import type {
  AppEnvironmentInfo,
  FocusModeStatus,
  MetricsDelta,
  NavTab,
  PollingStatusPayload,
  RamTrimResult,
  SystemSnapshot,
} from "./types/system";

const HISTORY_LIMIT = 30;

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
  const [metrics, setMetrics] = useState<SystemSnapshot | null>(null);
  const [cpuHistory, setCpuHistory] = useState<number[]>([]);
  const [ramHistory, setRamHistory] = useState<number[]>([]);
  const [focusStatus, setFocusStatus] = useState<FocusModeStatus | null>(null);

  const pushHistory = useCallback((cpu: number, ram: number) => {
    setCpuHistory((prev) => [...prev.slice(-(HISTORY_LIMIT - 1)), cpu]);
    setRamHistory((prev) => [...prev.slice(-(HISTORY_LIMIT - 1)), ram]);
  }, []);

  useEffect(() => {
    if (!isTauriRuntime()) return;

    let mounted = true;
    const unlisteners: Array<() => void> = [];

    const bootstrap = async () => {
      try {
        const [env, status, snap, focus] = await Promise.all([
          invoke<AppEnvironmentInfo>("get_app_environment"),
          invoke<PollingStatusPayload>("get_polling_status"),
          invoke<SystemSnapshot>("get_system_snapshot"),
          invoke<FocusModeStatus>("get_focus_status"),
        ]);
        if (!mounted) return;
        setEnvInfo(env);
        setPolling(status);
        setMetrics(snap);
        setFocusStatus(focus);
        pushHistory(snap.cpuPercent, snap.ramPercent);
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

      const unlistenDelta = await listen<MetricsDelta>(
        "metrics-delta",
        (event) => {
          if (!mounted) return;
          const delta = event.payload;
          setMetrics((prev) => {
            const next: SystemSnapshot = {
              cpuPercent: delta.cpuPercent ?? prev?.cpuPercent ?? 0,
              ramUsedGb: delta.ramUsedGb ?? prev?.ramUsedGb ?? 0,
              ramFreeGb: delta.ramFreeGb ?? prev?.ramFreeGb ?? 0,
              ramTotalGb: delta.ramTotalGb ?? prev?.ramTotalGb ?? 0,
              ramPercent: delta.ramPercent ?? prev?.ramPercent ?? 0,
              processCount: delta.processCount ?? prev?.processCount ?? 0,
              cpuCores: delta.cpuCores ?? prev?.cpuCores ?? 0,
            };
            pushHistory(next.cpuPercent, next.ramPercent);
            return next;
          });
        }
      );

      const unlistenFocus = await listen<FocusModeStatus>(
        "focus-status-changed",
        (event) => {
          if (mounted) setFocusStatus(event.payload);
        }
      );

      unlisteners.push(
        unlistenStatus,
        unlistenTick,
        unlistenDelta,
        unlistenFocus
      );
    };

    bootstrap();

    return () => {
      mounted = false;
      unlisteners.forEach((fn) => fn());
    };
  }, [pushHistory]);

  const handleRamTrimmed = useCallback((result: RamTrimResult) => {
    setMetrics((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        ramUsedGb: result.ramUsedGbAfter,
        ramFreeGb: result.ramFreeGbAfter,
        ramPercent: result.ramPercentAfter,
      };
    });
  }, []);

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
        <Sidebar
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          focusActive={Boolean(focusStatus?.active)}
        />

        <main className="flex-1 overflow-y-auto p-6">
          {activeTab === "dashboard" && (
            <DashboardView
              metrics={metrics}
              cpuHistory={cpuHistory}
              ramHistory={ramHistory}
              polling={polling}
              envInfo={envInfo}
              focusStatus={focusStatus}
              onRamTrimmed={handleRamTrimmed}
              onNavigate={setActiveTab}
            />
          )}

          {activeTab === "focus" && (
            <FocusModeView
              status={focusStatus}
              onStatusChange={setFocusStatus}
            />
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
                    Criação de Ponto de Restauro (
                    <code>Checkpoint-Computer</code>) e toggles reversíveis via{" "}
                    <code>winreg</code> para Telemetria, Bing/Anúncios no Menu
                    Iniciar, Widgets/Copilot, Apps em Background e plano{" "}
                    <em>Ultimate Performance</em>.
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
