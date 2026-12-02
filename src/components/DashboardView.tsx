import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Activity,
  CheckCircle2,
  Cpu,
  Gamepad2,
  Layers,
  Loader2,
  MemoryStick,
  Minimize2,
  Sparkles,
} from "lucide-react";
import { Sparkline } from "./Sparkline";
import type {
  AppEnvironmentInfo,
  AutoTriggerStatus,
  FocusModeStatus,
  NavTab,
  PollingStatusPayload,
  RamTrimResult,
  SystemSnapshot,
} from "../types/system";

interface DashboardViewProps {
  metrics: SystemSnapshot | null;
  cpuHistory: number[];
  ramHistory: number[];
  polling: PollingStatusPayload;
  envInfo: AppEnvironmentInfo;
  focusStatus: FocusModeStatus | null;
  triggerStatus: AutoTriggerStatus | null;
  onRamTrimmed: (result: RamTrimResult) => void;
  onNavigate: (tab: NavTab) => void;
}

const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export function DashboardView({
  metrics,
  cpuHistory,
  ramHistory,
  polling,
  envInfo,
  focusStatus,
  triggerStatus,
  onRamTrimmed,
  onNavigate,
}: DashboardViewProps) {
  const [trimming, setTrimming] = useState(false);
  const [trimResult, setTrimResult] = useState<RamTrimResult | null>(null);
  const [trimError, setTrimError] = useState<string | null>(null);

  const handleTrimRam = async () => {
    if (!isTauriRuntime() || trimming) return;
    setTrimming(true);
    setTrimError(null);
    try {
      const result = await invoke<RamTrimResult>("trim_standby_ram");
      setTrimResult(result);
      onRamTrimmed(result);
    } catch (err) {
      setTrimError(
        typeof err === "string" ? err : "Failed to trim standby RAM."
      );
    } finally {
      setTrimming(false);
    }
  };

  const handleHideToTray = async () => {
    if (!isTauriRuntime()) return;
    await invoke("hide_to_tray");
  };

  const cpuPct = metrics?.cpuPercent ?? 0;
  const ramPct = metrics?.ramPercent ?? 0;

  return (
    <section
      key="dashboard"
      className="animate-view-enter max-w-4xl mx-auto space-y-5"
    >
      {/* Header + Quick Standby RAM Trim Button */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-100">
            Dashboard &amp; Telemetry
          </h1>
          <p className="text-[13px] text-zinc-400 mt-1">
            Lightweight Rust monitoring with delta-only updates and zero-CPU
            standby in the System Tray.
          </p>
        </div>

        <button
          type="button"
          onClick={handleTrimRam}
          disabled={trimming}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-[12.5px] font-medium bg-emerald-500/15 hover:bg-emerald-500/25 active:scale-[0.98] text-emerald-300 border border-emerald-500/30 transition-all cursor-pointer disabled:opacity-60 disabled:cursor-wait"
        >
          {trimming ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400" />
          ) : (
            <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
          )}
          <span>{trimming ? "Trimming RAM..." : "Trim Standby RAM"}</span>
        </button>
      </div>

      {/* Feedback Banner for EmptyWorkingSet */}
      {trimResult && (
        <div className="glass-panel rounded-xl px-4 py-3 border-emerald-500/25 flex flex-wrap items-center justify-between gap-2 text-[12.5px] animate-view-enter">
          <div className="flex items-center gap-2.5 text-emerald-300">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
            <span>
              RAM trimmed via{" "}
              <code className="text-emerald-200">EmptyWorkingSet</code>:{" "}
              <strong className="font-semibold text-zinc-100 tabular-nums">
                {trimResult.freedMb.toFixed(0)} MB
              </strong>{" "}
              freed across {trimResult.trimmedProcesses} eligible processes.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setTrimResult(null)}
            className="text-[11px] text-zinc-500 hover:text-zinc-300 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {trimError && (
        <div className="glass-panel rounded-xl px-4 py-3 border-rose-500/25 text-[12.5px] text-rose-300">
          {trimError}
        </div>
      )}

      {/* Primary Metrics Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* CPU Card */}
        <div className="glass-panel glass-panel-hover rounded-2xl p-4 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-medium text-zinc-400">
                CPU Usage
              </span>
              <Cpu className="w-4 h-4 text-emerald-400" />
            </div>

            <div className="mt-2.5 flex items-baseline justify-between">
              <span className="text-3xl font-semibold font-mono tabular-nums tracking-tight text-zinc-100">
                {metrics ? `${cpuPct.toFixed(1)}%` : "—"}
              </span>
              {metrics && (
                <span className="text-[11px] font-mono text-zinc-500">
                  {metrics.cpuCores} threads
                </span>
              )}
            </div>

            <div className="mt-3 h-1.5 w-full rounded-full bg-white/[0.06] overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-400 transition-all duration-500"
                style={{ width: `${Math.min(cpuPct, 100)}%` }}
              />
            </div>
          </div>

          <div className="mt-4 pt-2 border-t border-white/[0.05]">
            <Sparkline
              data={cpuHistory}
              strokeColor="#10b981"
              fillColor="rgba(16, 185, 129, 0.12)"
            />
          </div>
        </div>

        {/* RAM Card */}
        <div className="glass-panel glass-panel-hover rounded-2xl p-4 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-medium text-zinc-400">
                Memory (RAM)
              </span>
              <MemoryStick className="w-4 h-4 text-cyan-400" />
            </div>

            <div className="mt-2.5 flex items-baseline justify-between">
              <span className="text-3xl font-semibold font-mono tabular-nums tracking-tight text-zinc-100">
                {metrics ? `${metrics.ramUsedGb.toFixed(1)}` : "—"}
                <span className="text-base font-normal text-zinc-500 ml-1">
                  {metrics ? `/ ${metrics.ramTotalGb.toFixed(1)} GB` : "GB"}
                </span>
              </span>
            </div>

            <div className="mt-1 flex items-center justify-between text-[11px] text-zinc-400">
              <span>
                Available:{" "}
                <strong className="font-mono tabular-nums text-cyan-300 font-medium">
                  {metrics ? `${metrics.ramFreeGb.toFixed(1)} GB` : "—"}
                </strong>
              </span>
              <span className="font-mono tabular-nums text-zinc-500">
                {metrics ? `${ramPct.toFixed(1)}%` : "—"}
              </span>
            </div>

            <div className="mt-2 h-1.5 w-full rounded-full bg-white/[0.06] overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-sky-400 transition-all duration-500"
                style={{ width: `${Math.min(ramPct, 100)}%` }}
              />
            </div>
          </div>

          <div className="mt-4 pt-2 border-t border-white/[0.05]">
            <Sparkline
              data={ramHistory}
              strokeColor="#06b6d4"
              fillColor="rgba(6, 182, 212, 0.12)"
            />
          </div>
        </div>

        {/* Active Processes & Focus Mode Quick Card */}
        <div className="glass-panel glass-panel-hover rounded-2xl p-4 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-medium text-zinc-400">
                Active Processes
              </span>
              <Layers className="w-4 h-4 text-zinc-400" />
            </div>

            <div className="mt-2.5 flex items-baseline gap-2">
              <span className="text-3xl font-semibold font-mono tabular-nums tracking-tight text-zinc-100">
                {metrics ? metrics.processCount : "—"}
              </span>
              <span className="text-[11px] text-zinc-500">running</span>
            </div>

            <p className="text-[11.5px] text-zinc-500 mt-2 leading-relaxed">
              Sampled every {(polling.intervalMs / 1000).toFixed(1)}s with zero
              disk or network polling overhead.
            </p>
          </div>

          <button
            type="button"
            onClick={() => onNavigate("focus")}
            className={`mt-4 w-full flex items-center justify-between px-3 py-2.5 rounded-xl border text-[12px] transition-colors cursor-pointer ${
              focusStatus?.active
                ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-300"
                : "bg-white/[0.03] hover:bg-white/[0.06] border-white/[0.06] text-zinc-300"
            }`}
          >
            <span className="flex items-center gap-2 font-medium">
              <Gamepad2 className="w-3.5 h-3.5" />
              {focusStatus?.active
                ? `Focus Active (${
                    focusStatus.suspendedPidCount + focusStatus.ecoPidCount
                  } PIDs)`
                : "Open Game / Focus Mode"}
            </span>
            <span className="text-[11px] opacity-75">→</span>
          </button>
        </div>
      </div>

      {/* Zero-CPU Runtime Diagnostics Card */}
      <div className="glass-panel rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-emerald-400" />
              <h2 className="text-[14px] font-semibold text-zinc-100">
                Rust Engine Efficiency
              </h2>
            </div>
            <p className="text-[12px] text-zinc-400">
              Delta-only polling every{" "}
              <span className="font-mono text-zinc-200 tabular-nums">
                {polling.intervalMs} ms
              </span>{" "}
              while visible • full Condvar sleep (0 wakeups/s) in the System
              Tray.
            </p>
          </div>

          <button
            type="button"
            onClick={handleHideToTray}
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-[12px] font-medium bg-white/[0.04] hover:bg-white/[0.08] text-zinc-200 border border-white/[0.08] transition-colors cursor-pointer"
          >
            <Minimize2 className="w-3.5 h-3.5 text-emerald-400" />
            <span>Hide to Tray</span>
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4 pt-4 border-t border-white/[0.06]">
          <div>
            <p className="text-[11px] text-zinc-500">Polling Mode</p>
            <p className="text-[12.5px] font-medium text-emerald-400 mt-0.5">
              {polling.active ? "Active (Delta)" : "Standby (~0% CPU)"}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-zinc-500">Cycles</p>
            <p className="text-[12.5px] font-mono tabular-nums text-zinc-200 mt-0.5">
              #{polling.tickCount}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-zinc-500">UAC Elevation</p>
            <p className="text-[12.5px] font-medium text-zinc-200 mt-0.5">
              {envInfo.isElevated ? "Administrator" : "Standard"}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-zinc-500">Auto-Trigger</p>
            <p className="text-[12.5px] font-medium text-zinc-200 mt-0.5 truncate">
              {triggerStatus?.activeTrigger
                ? `Auto: ${triggerStatus.activeTrigger}`
                : triggerStatus?.watching
                ? `Watching (${
                    triggerStatus.triggers.filter((t) => t.enabled).length
                  } .exe)`
                : "Standby (0% CPU)"}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
