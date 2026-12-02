import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { TitleBar } from "./components/TitleBar";
import { Sidebar } from "./components/Sidebar";
import { DashboardView } from "./components/DashboardView";
import { FocusModeView } from "./components/FocusModeView";
import { DebloatView } from "./components/DebloatView";
import { Toast } from "./components/Toast";
import type {
  AppEnvironmentInfo,
  AutoTriggerStatus,
  FocusModeStatus,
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
  const [triggerStatus, setTriggerStatus] = useState<AutoTriggerStatus | null>(
    null
  );
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastTimerRef = useRef<number | null>(null);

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
        const [env, status, snap, focus, triggers] = await Promise.all([
          invoke<AppEnvironmentInfo>("get_app_environment"),
          invoke<PollingStatusPayload>("get_polling_status"),
          invoke<SystemSnapshot>("get_system_snapshot"),
          invoke<FocusModeStatus>("get_focus_status"),
          invoke<AutoTriggerStatus>("get_auto_trigger_status"),
        ]);
        if (!mounted) return;
        setEnvInfo(env);
        setPolling(status);
        setMetrics(snap);
        setFocusStatus(focus);
        setTriggerStatus(triggers);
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

      const unlistenTriggers = await listen<AutoTriggerStatus>(
        "auto-trigger-status",
        (event) => {
          if (!mounted) return;
          setTriggerStatus((prev) => {
            const next = event.payload;
            if (!prev?.activeTrigger && next.activeTrigger) {
              showToast(
                "info",
                `Auto-Trigger: Focus Mode ativado por ${next.activeTrigger}.`
              );
            } else if (prev?.activeTrigger && !next.activeTrigger) {
              showToast(
                "success",
                `Auto-Trigger: ${prev.activeTrigger} fechou — processos restaurados.`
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

      {/* Main App Shell */}
      <div className="relative z-10 flex-1 flex min-h-0">
        <Sidebar
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          focusActive={Boolean(focusStatus?.active)}
          activeTrigger={triggerStatus?.activeTrigger ?? null}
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
              triggerStatus={triggerStatus}
              onStatusChange={setFocusStatus}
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
