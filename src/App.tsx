import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { TitleBar } from "./components/TitleBar";
import { Sidebar } from "./components/Sidebar";
import { DashboardView } from "./components/DashboardView";
import { FocusModeView } from "./components/FocusModeView";
import { DebloatView } from "./components/DebloatView";
import { Toast } from "./components/Toast";
import { UpdateBanner, type AvailableUpdateInfo } from "./components/UpdateBanner";
import type {
  AppEnvironmentInfo,
  AutoTriggerStatus,
  FocusModeStatus,
  GamingBoostStatus,
  MetricsDelta,
  NavTab,
  PollingStatusPayload,
  RamTrimResult,
  SystemSnapshot,
  ToastMessage,
} from "./types/system";

const HISTORY_LIMIT = 30;

const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>("dashboard");
  const [envInfo, setEnvInfo] = useState<AppEnvironmentInfo>({
    version: "0.2.0",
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
  const [boostStatus, setBoostStatus] = useState<GamingBoostStatus | null>(null);
  const [triggerStatus, setTriggerStatus] = useState<AutoTriggerStatus | null>(
    null
  );
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Auto-updater state (GitHub Releases)
  const pendingUpdateRef = useRef<Update | null>(null);
  const [availableUpdate, setAvailableUpdate] =
    useState<AvailableUpdateInfo | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [downloadingUpdate, setDownloadingUpdate] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState(0);

  const showToast = useCallback(
    (kind: "success" | "info" | "error", text: string) => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      setToast({ id: Date.now(), kind, text });
      toastTimerRef.current = window.setTimeout(() => {
        setToast(null);
      }, 4200);
    },
    []
  );

  const checkForAppUpdates = useCallback(
    async (silent: boolean) => {
      if (!isTauriRuntime() || checkingUpdate) return;
      setCheckingUpdate(true);
      try {
        const update = await check();
        if (update) {
          pendingUpdateRef.current = update;
          setAvailableUpdate({
            version: update.version,
            body: update.body ?? undefined,
          });
          if (!silent) {
            showToast(
              "info",
              `Nova versão v${update.version} encontrada no GitHub!`
            );
          }
        } else {
          pendingUpdateRef.current = null;
          setAvailableUpdate(null);
          if (!silent) {
            showToast("success", "O ZeroNoise já está na versão mais recente.");
          }
        }
      } catch {
        if (!silent) {
          showToast(
            "error",
            "Não foi possível verificar atualizações no GitHub neste momento."
          );
        }
      } finally {
        setCheckingUpdate(false);
      }
    },
    [checkingUpdate, showToast]
  );

  const handleInstallUpdate = useCallback(async () => {
    const update = pendingUpdateRef.current;
    if (!update || downloadingUpdate) return;

    setDownloadingUpdate(true);
    setDownloadProgress(0);
    try {
      let totalBytes = 0;
      let downloadedBytes = 0;
      await update.downloadAndInstall((event) => {
        if (event.event === "Started") {
          totalBytes = event.data.contentLength ?? 0;
        } else if (event.event === "Progress") {
          downloadedBytes += event.data.chunkLength;
          if (totalBytes > 0) {
            setDownloadProgress(
              Math.min(Math.round((downloadedBytes / totalBytes) * 100), 100)
            );
          }
        } else if (event.event === "Finished") {
          setDownloadProgress(100);
        }
      });
      await relaunch();
    } catch {
      setDownloadingUpdate(false);
      showToast(
        "error",
        "Falha ao descarregar ou instalar a atualização. Tenta novamente."
      );
    }
  }, [downloadingUpdate, showToast]);

  const pushHistory = useCallback((cpu: number, ram: number) => {
    setCpuHistory((prev) => [...prev.slice(-(HISTORY_LIMIT - 1)), cpu]);
    setRamHistory((prev) => [...prev.slice(-(HISTORY_LIMIT - 1)), ram]);
  }, []);

  // Keyboard shortcuts: Ctrl+1 / Ctrl+2 / Ctrl+3
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey || e.shiftKey) return;
      if (e.key === "1") {
        e.preventDefault();
        setActiveTab("dashboard");
      } else if (e.key === "2") {
        e.preventDefault();
        setActiveTab("focus");
      } else if (e.key === "3") {
        e.preventDefault();
        setActiveTab("debloat");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!isTauriRuntime()) return;

    let mounted = true;
    const unlisteners: Array<() => void> = [];

    const bootstrap = async () => {
      try {
        const [env, status, snap, focus, boost, triggers] = await Promise.all([
          invoke<AppEnvironmentInfo>("get_app_environment"),
          invoke<PollingStatusPayload>("get_polling_status"),
          invoke<SystemSnapshot>("get_system_snapshot"),
          invoke<FocusModeStatus>("get_focus_status"),
          invoke<GamingBoostStatus>("get_gaming_boost_status"),
          invoke<AutoTriggerStatus>("get_auto_trigger_status"),
        ]);
        if (!mounted) return;
        setEnvInfo(env);
        setPolling(status);
        setMetrics(snap);
        setFocusStatus(focus);
        setBoostStatus(boost);
        setTriggerStatus(triggers);
        pushHistory(snap.cpuPercent, snap.ramPercent);
      } catch {
        // Ignore outside Tauri context
      }

      // Single lightweight silent check for GitHub updates on startup (zero polling)
      checkForAppUpdates(true);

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

      const unlistenBoost = await listen<GamingBoostStatus>(
        "gaming-boost-status",
        (event) => {
          if (mounted) setBoostStatus(event.payload);
        }
      );

      const unlistenTriggers = await listen<AutoTriggerStatus>(
        "auto-trigger-status",
        (event) => {
          if (!mounted) return;
          setTriggerStatus((prev) => {
            const next = event.payload;
            if (!prev?.activeTrigger && next.activeTrigger) {
              showToast(
                "info",
                `Auto-Trigger: Focus Mode + Gaming Boost ativados por ${next.activeTrigger}.`
              );
            } else if (prev?.activeTrigger && !next.activeTrigger) {
              showToast(
                "success",
                `Auto-Trigger: ${prev.activeTrigger} fechou — processos e boosts restaurados.`
              );
            }
            return next;
          });
        }
      );

      unlisteners.push(
        unlistenStatus,
        unlistenTick,
        unlistenDelta,
        unlistenFocus,
        unlistenBoost,
        unlistenTriggers
      );
    };

    bootstrap();

    return () => {
      mounted = false;
      unlisteners.forEach((fn) => fn());
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, [pushHistory, showToast]);

  const handleRamTrimmed = useCallback(
    (result: RamTrimResult) => {
      setMetrics((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          ramUsedGb: result.ramUsedGbAfter,
          ramFreeGb: result.ramFreeGbAfter,
          ramPercent: result.ramPercentAfter,
        };
      });
      showToast(
        "success",
        `RAM otimizada: ${result.freedMb.toFixed(0)} MB libertados em ${
          result.trimmedProcesses
        } processos.`
      );
    },
    [showToast]
  );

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

      {/* In-App GitHub Auto-Updater Banner */}
      <UpdateBanner
        update={availableUpdate}
        downloading={downloadingUpdate}
        progressPercent={downloadProgress}
        onInstall={handleInstallUpdate}
        onDismiss={() => setAvailableUpdate(null)}
      />

      {/* Main App Shell */}
      <div className="relative z-10 flex-1 flex min-h-0">
        <Sidebar
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          focusActive={Boolean(focusStatus?.active)}
          activeTrigger={triggerStatus?.activeTrigger ?? null}
          checkingUpdate={checkingUpdate}
          availableUpdateVersion={availableUpdate?.version ?? null}
          onCheckUpdates={() => checkForAppUpdates(false)}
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
              triggerStatus={triggerStatus}
              onRamTrimmed={handleRamTrimmed}
              onNavigate={setActiveTab}
            />
          )}

          {activeTab === "focus" && (
            <FocusModeView
              status={focusStatus}
              boostStatus={boostStatus}
              triggerStatus={triggerStatus}
              onStatusChange={setFocusStatus}
              onBoostStatusChange={setBoostStatus}
              onTriggerStatusChange={setTriggerStatus}
              onNotify={showToast}
            />
          )}

          {activeTab === "debloat" && (
            <DebloatView isElevated={envInfo.isElevated} />
          )}
        </main>
      </div>

      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}
