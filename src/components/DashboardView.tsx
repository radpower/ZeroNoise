import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  Cpu,
  Flame,
  Gamepad2,
  Loader2,
  MemoryStick,
  Minimize2,
  Monitor,
  ShieldCheck,
  Sparkles,
  Wrench,
  XCircle,
} from "lucide-react";
import { AnimatedNumber } from "./AnimatedNumber";
import { Sparkline } from "./Sparkline";
import { RigSpecsModal } from "./RigSpecsModal";
import type {
  AppEnvironmentInfo,
  AutoTriggerStatus,
  FocusModeStatus,
  GamingHealthSummary,
  HardwareRigSpecs,
  NavTab,
  PollingStatusPayload,
  RamTrimResult,
  SystemSnapshot,
} from "../types/system";

interface DashboardViewProps {
  metrics: SystemSnapshot | null;
  cpuHistory: number[];
  ramHistory: number[];
  gpuHistory: number[];
  polling: PollingStatusPayload;
  envInfo: AppEnvironmentInfo;
  focusStatus: FocusModeStatus | null;
  triggerStatus: AutoTriggerStatus | null;
  health: GamingHealthSummary | null;
  onRefreshHealth: () => void;
  onRamTrimmed: (result: RamTrimResult) => void;
  onNavigate: (tab: NavTab) => void;
  onNotify: (kind: "success" | "info" | "error", text: string) => void;
}

const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export function DashboardView({
  metrics,
  cpuHistory,
  ramHistory,
  gpuHistory,
  polling,
  focusStatus,
  triggerStatus,
  health,
  onRefreshHealth,
  onRamTrimmed,
  onNavigate,
  onNotify,
}: DashboardViewProps) {
  const [trimming, setTrimming] = useState(false);
  const [trimResult, setTrimResult] = useState<RamTrimResult | null>(null);
  const [fixingCheckId, setFixingCheckId] = useState<string | null>(null);
  const [specsOpen, setSpecsOpen] = useState(false);
  const [rigSpecs, setRigSpecs] = useState<HardwareRigSpecs | null>(null);
  const [loadingSpecs, setLoadingSpecs] = useState(false);

  const handleOpenRigSpecs = async () => {
    setSpecsOpen(true);
    if (rigSpecs || !isTauriRuntime()) return;
    setLoadingSpecs(true);
    try {
      const s = await invoke<HardwareRigSpecs>("get_hardware_rig_specs");
      setRigSpecs(s);
    } catch {
      // ignore
    } finally {
      setLoadingSpecs(false);
    }
  };

  const handleTrimRam = async () => {
    if (!isTauriRuntime() || trimming) return;
    setTrimming(true);
    try {
      const result = await invoke<RamTrimResult>("trim_standby_ram");
      setTrimResult(result);
      onRamTrimmed(result);
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Failed to trim standby RAM."
      );
    } finally {
      setTrimming(false);
    }
  };

  const handleToggleOverlay = async () => {
    if (!isTauriRuntime()) {
      onNotify("info", "Mini Game Bar toggles via Ctrl+Alt+G in desktop mode.");
      return;
    }
    await invoke("toggle_mini_overlay");
  };

  const handleHideToTray = async () => {
    if (!isTauriRuntime()) return;
    await invoke("hide_to_tray");
  };

  const handleQuickFixCheck = async (
    checkId: string,
    tweakId: string | null,
    actionTab: string
  ) => {
    if (!tweakId) {
      onNavigate(actionTab as NavTab);
      return;
    }
    if (!isTauriRuntime() || fixingCheckId) return;
    setFixingCheckId(checkId);
    try {
      await invoke("set_debloat_tweak", { tweakId, enable: true });
      onRefreshHealth();
      onNotify("success", "Gaming tweak applied — Health Score updated.");
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Could not apply tweak."
      );
    } finally {
      setFixingCheckId(null);
    }
  };

  const cpuPct = metrics?.cpuPercent ?? 0;
  const ramPct = metrics?.ramPercent ?? 0;
  const gpu = metrics?.gpu ?? null;
  const gpuUsage = gpu?.usagePercent ?? 0;
  const score = health?.score ?? 0;

  const radius = 32;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (score / 100) * circumference;

  return (
    <section
      key="dashboard"
      className="animate-view-enter max-w-4xl mx-auto space-y-6 pb-8"
    >
      {/* Clean Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight text-zinc-100">
            Overview
          </h1>
          <p className="text-[13px] text-zinc-400 mt-0.5">
            Live hardware telemetry with zero-CPU standby in the System Tray.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleToggleOverlay}
            title="Toggle floating Mini Game Bar (Ctrl+Alt+G)"
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-[12.5px] font-medium bg-white/[0.04] hover:bg-white/[0.09] text-zinc-200 border border-white/[0.08] transition-all cursor-pointer"
          >
            <Monitor className="w-3.5 h-3.5 text-cyan-400" />
            <span>Game Bar</span>
          </button>

          <button
            type="button"
            onClick={handleTrimRam}
            disabled={trimming}
            className="btn-motion inline-flex items-center gap-2 px-4 py-2 rounded-xl text-[12.5px] font-semibold bg-emerald-500 hover:bg-emerald-400 active:scale-[0.98] text-zinc-950 shadow-md shadow-emerald-500/25 transition-all cursor-pointer disabled:opacity-60"
          >
            {trimming ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            <span>{trimming ? "Trimming..." : "Trim RAM"}</span>
          </button>
        </div>
      </div>

      {/* Slim RAM Trim Confirmation */}
      {trimResult && (
        <div className="glass-panel rounded-xl px-4 py-2.5 border-emerald-500/25 flex items-center justify-between gap-2 text-[12.5px] animate-view-enter">
          <div className="flex items-center gap-2 text-emerald-300">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
            <span>
              Freed{" "}
              <strong className="font-mono text-zinc-100">
                {trimResult.freedMb.toFixed(0)} MB
              </strong>{" "}
              across {trimResult.trimmedProcesses} background processes.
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

      {/* Row 1: Clean 3-Column Primary Telemetry (CPU, RAM, GPU) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 stagger-grid">
        {/* CPU */}
        <div className="glass-panel glass-panel-hover rounded-2xl p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-medium text-zinc-400">CPU</span>
              <Cpu className="w-4 h-4 text-emerald-400" />
            </div>

            <div className="mt-3 flex items-baseline justify-between">
              <span className="text-3xl font-semibold font-mono tabular-nums tracking-tight text-zinc-100">
                {metrics ? `${cpuPct.toFixed(1)}%` : "—"}
              </span>
              {metrics && (
                <span className="text-[11px] font-mono text-zinc-500">
                  {metrics.cpuCores} threads
                  {metrics.cpuTempCelsius !== null &&
                  metrics.cpuTempCelsius !== undefined
                    ? ` · ${metrics.cpuTempCelsius}°C`
                    : ""}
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

          <div className="mt-4 pt-3 border-t border-white/[0.05]">
            <Sparkline
              data={cpuHistory}
              strokeColor="#10b981"
              fillColor="rgba(16, 185, 129, 0.1)"
            />
          </div>
        </div>

        {/* RAM */}
        <div className="glass-panel glass-panel-hover rounded-2xl p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-medium text-zinc-400">
                Memory
              </span>
              <MemoryStick className="w-4 h-4 text-cyan-400" />
            </div>

            <div className="mt-3 flex items-baseline justify-between">
              <span className="text-3xl font-semibold font-mono tabular-nums tracking-tight text-zinc-100">
                {metrics ? metrics.ramUsedGb.toFixed(1) : "—"}
                <span className="text-sm font-normal text-zinc-500 ml-1">
                  {metrics ? `/ ${metrics.ramTotalGb.toFixed(0)} GB` : "GB"}
                </span>
              </span>
              <span className="text-[11px] font-mono tabular-nums text-cyan-300/90">
                {metrics ? `${metrics.ramFreeGb.toFixed(1)}G free` : ""}
              </span>
            </div>

            <div className="mt-3 h-1.5 w-full rounded-full bg-white/[0.06] overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-sky-400 transition-all duration-500"
                style={{ width: `${Math.min(ramPct, 100)}%` }}
              />
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-white/[0.05]">
            <Sparkline
              data={ramHistory}
              strokeColor="#06b6d4"
              fillColor="rgba(6, 182, 212, 0.1)"
            />
          </div>
        </div>

        {/* GPU */}
        <div className="glass-panel glass-panel-hover rounded-2xl p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-medium text-zinc-400 truncate">
                {gpu?.name
                  ? gpu.name.replace(/^NVIDIA GeForce\s+/i, "")
                  : "Graphics"}
              </span>
              <Flame className="w-4 h-4 text-amber-400 shrink-0" />
            </div>

            <div className="mt-3 flex items-baseline justify-between gap-2">
              <span className="text-3xl font-semibold font-mono tabular-nums tracking-tight text-zinc-100">
                {gpu?.usagePercent !== null && gpu?.usagePercent !== undefined
                  ? `${gpu.usagePercent}%`
                  : gpu
                  ? "Ready"
                  : "—"}
              </span>
              <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums">
                {gpu?.tempCelsius !== null && gpu?.tempCelsius !== undefined && (
                  <span
                    title="GPU Core Temperature"
                    className={
                      gpu.tempCelsius >= 80
                        ? "text-rose-400"
                        : gpu.tempCelsius >= 68
                        ? "text-amber-300"
                        : "text-emerald-300"
                    }
                  >
                    {gpu.tempCelsius}°C
                  </span>
                )}
                {gpu?.hotspotTempCelsius !== null &&
                  gpu?.hotspotTempCelsius !== undefined && (
                    <span
                      title="GPU Hotspot (Junction) Temperature"
                      className={
                        gpu.hotspotTempCelsius >= 95
                          ? "text-rose-400"
                          : gpu.hotspotTempCelsius >= 85
                          ? "text-amber-300"
                          : "text-orange-300/90"
                      }
                    >
                      HS {gpu.hotspotTempCelsius}°
                    </span>
                  )}
                {gpu?.vramTotalGb !== null && gpu?.vramTotalGb !== undefined && (
                  <span className="text-zinc-500">
                    {gpu.vramUsedGb !== null && gpu.vramUsedGb !== undefined
                      ? `${gpu.vramUsedGb.toFixed(1)}/`
                      : ""}
                    {gpu.vramTotalGb.toFixed(0)}G
                  </span>
                )}
              </div>
            </div>

            <div className="mt-3 h-1.5 w-full rounded-full bg-white/[0.06] overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-amber-500 to-orange-400 transition-all duration-500"
                style={{ width: `${Math.min(gpuUsage, 100)}%` }}
              />
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-white/[0.05]">
            <Sparkline
              data={gpuHistory.length > 1 ? gpuHistory : [0, 0]}
              strokeColor="#f59e0b"
              fillColor="rgba(245, 158, 11, 0.1)"
            />
          </div>
        </div>
      </div>

      {/* Row 2: Balanced 2-Column Bento (Gaming Health + Runtime Control) */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        {/* Left (3 cols): Gaming Health Score */}
        {health && (
          <div className="lg:col-span-3 glass-panel rounded-2xl p-5 flex flex-col justify-between space-y-4">
            <div className="flex items-center gap-4">
              <div className="relative w-18 h-18 shrink-0 flex items-center justify-center">
                <svg className="w-18 h-18 -rotate-90 overflow-visible" viewBox="0 0 76 76">
                  <circle
                    cx="38"
                    cy="38"
                    r={radius}
                    fill="none"
                    stroke="rgba(255,255,255,0.07)"
                    strokeWidth="5.5"
                  />
                  <circle
                    cx="38"
                    cy="38"
                    r={radius}
                    fill="none"
                    stroke={
                      score >= 80
                        ? "var(--color-emerald-500, #10b981)"
                        : score >= 50
                        ? "#f59e0b"
                        : "#f43f5e"
                    }
                    strokeWidth="5.5"
                    strokeLinecap="round"
                    strokeDasharray={circumference}
                    strokeDashoffset={dashOffset}
                    className="transition-all duration-700 ease-out"
                  />
                </svg>
                <span className="absolute text-lg font-bold font-mono tabular-nums text-zinc-100">
                  <AnimatedNumber value={score} durationMs={480} />
                </span>
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                    <h2 className="text-[15px] font-semibold text-zinc-100">
                      Gaming Health
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={handleOpenRigSpecs}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-medium bg-white/[0.04] hover:bg-white/[0.09] text-zinc-300 border border-white/[0.08] transition-colors cursor-pointer shrink-0"
                  >
                    Rig Specs &amp; XMP
                  </button>
                </div>
                <p className="text-[12px] text-zinc-400 mt-1 truncate">
                  {health.cpuBrand} • {health.totalRamGb.toFixed(0)} GB RAM
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-3 border-t border-white/[0.06]">
              {health.checks.map((item) => {
                const isFixing = fixingCheckId === item.id;
                return (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/[0.02] border border-white/[0.05] text-[12px]"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {item.passed ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      )}
                      <span
                        className={`truncate ${
                          item.passed ? "text-zinc-300" : "text-zinc-400"
                        }`}
                      >
                        {item.label}
                      </span>
                    </div>

                    {!item.passed && (
                      <button
                        type="button"
                        disabled={isFixing}
                        onClick={() =>
                          handleQuickFixCheck(
                            item.id,
                            item.tweakId,
                            item.actionTab
                          )
                        }
                        className="text-[11px] font-medium text-emerald-400 hover:text-emerald-300 cursor-pointer shrink-0 disabled:opacity-50"
                      >
                        {isFixing ? "..." : item.tweakId ? "Fix" : "Open"}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Right (2 cols): Quick Shortcuts & Engine Status */}
        <div
          className={`${
            health ? "lg:col-span-2" : "lg:col-span-5"
          } glass-panel rounded-2xl p-5 flex flex-col justify-between space-y-4`}
        >
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-emerald-400" />
                <h2 className="text-[15px] font-semibold text-zinc-100">
                  Engine &amp; Quick Access
                </h2>
              </div>
              <span className="text-[10.5px] font-mono text-zinc-500">
                {metrics ? `${metrics.processCount} procs` : ""}
              </span>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={() => onNavigate("focus")}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl border text-[12.5px] transition-colors cursor-pointer ${
                  focusStatus?.active
                    ? "bg-emerald-500/12 border-emerald-500/30 text-emerald-300"
                    : "bg-white/[0.025] hover:bg-white/[0.05] border-white/[0.06] text-zinc-200"
                }`}
              >
                <span className="flex items-center gap-2.5 font-medium">
                  <Gamepad2 className="w-4 h-4 text-emerald-400" />
                  <span>
                    {focusStatus?.active
                      ? `Focus Active (${
                          focusStatus.suspendedPidCount + focusStatus.ecoPidCount
                        } PIDs)`
                      : "Focus Mode"}
                  </span>
                </span>
                <ArrowRight className="w-3.5 h-3.5 opacity-60" />
              </button>

              <button
                type="button"
                onClick={() => onNavigate("tools")}
                className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-white/[0.025] hover:bg-white/[0.05] border border-white/[0.06] text-[12.5px] text-zinc-200 transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2.5 font-medium">
                  <Wrench className="w-4 h-4 text-cyan-400" />
                  <span>Speedtest, Cleaner &amp; Startup</span>
                </span>
                <ArrowRight className="w-3.5 h-3.5 opacity-60" />
              </button>
            </div>
          </div>

          <div className="pt-3 border-t border-white/[0.06] flex items-center justify-between gap-2 text-[11.5px]">
            <div className="text-zinc-400 truncate">
              <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-400 mr-1.5 align-middle" />
              {triggerStatus?.activeTrigger
                ? `Auto: ${triggerStatus.activeTrigger}`
                : `Delta ${(polling.intervalMs / 1000).toFixed(1)}s • 0% in Tray`}
            </div>
            <button
              type="button"
              onClick={handleHideToTray}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] text-zinc-300 border border-white/[0.07] transition-colors cursor-pointer shrink-0"
            >
              <Minimize2 className="w-3 h-3 text-emerald-400" />
              <span>Tray</span>
            </button>
          </div>
        </div>
      </div>
      <RigSpecsModal
        open={specsOpen}
        specs={rigSpecs}
        loading={loadingSpecs}
        onClose={() => setSpecsOpen(false)}
        onCopied={() =>
          onNotify("success", "PC Rig Specs copied to clipboard!")
        }
      />
    </section>
  );
}
