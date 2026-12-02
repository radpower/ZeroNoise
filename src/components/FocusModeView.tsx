import { useCallback, useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Cpu,
  Flame,
  FolderOpen,
  Gamepad2,
  Leaf,
  Loader2,
  Lock,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Search,
  Snowflake,
  Trash2,
  Zap,
} from "lucide-react";
import type {
  AutoTriggerStatus,
  FocusModeStatus,
  FocusToggleResult,
  GamingBoostConfig,
  GamingBoostStatus,
  PickedExecutable,
  RunningProcessGroup,
  TargetActionMode,
} from "../types/system";

interface FocusModeViewProps {
  status: FocusModeStatus | null;
  boostStatus: GamingBoostStatus | null;
  triggerStatus: AutoTriggerStatus | null;
  onStatusChange: (status: FocusModeStatus) => void;
  onBoostStatusChange: (status: GamingBoostStatus) => void;
  onTriggerStatusChange: (status: AutoTriggerStatus) => void;
  onNotify: (kind: "success" | "info" | "error", text: string) => void;
}

const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export function FocusModeView({
  status,
  boostStatus,
  triggerStatus,
  onStatusChange,
  onBoostStatusChange,
  onTriggerStatusChange,
  onNotify,
}: FocusModeViewProps) {
  const [subTab, setSubTab] = useState<"targets" | "triggers" | "running">(
    "targets"
  );
  const [toggling, setToggling] = useState(false);
  const [feedback, setFeedback] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);

  const [customExe, setCustomExe] = useState("");
  const [addingCustom, setAddingCustom] = useState(false);

  const [customTriggerExe, setCustomTriggerExe] = useState("");
  const [pickingExe, setPickingExe] = useState(false);

  const [runningProcs, setRunningProcs] = useState<RunningProcessGroup[]>([]);
  const [loadingProcs, setLoadingProcs] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  const loadRunningProcesses = useCallback(async () => {
    if (!isTauriRuntime()) return;
    setLoadingProcs(true);
    try {
      const list = await invoke<RunningProcessGroup[]>(
        "list_running_processes"
      );
      setRunningProcs(list);
    } catch {
      // Ignore outside Tauri
    } finally {
      setLoadingProcs(false);
    }
  }, []);

  useEffect(() => {
    if (subTab === "running") {
      loadRunningProcesses();
    }
  }, [subTab, loadRunningProcesses]);

  const handleToggleFocus = async () => {
    if (!isTauriRuntime() || toggling || !status) return;
    setToggling(true);
    setFeedback(null);
    try {
      const res = await invoke<FocusToggleResult>("toggle_focus_mode", {
        enable: !status.active,
      });
      onStatusChange(res.status);
      setFeedback({ kind: "success", text: res.message });
      onNotify("success", res.message);
      if (subTab === "running") {
        await loadRunningProcesses();
      }
    } catch (err) {
      const text =
        typeof err === "string"
          ? err
          : "Failed to toggle Game / Focus Mode.";
      setFeedback({ kind: "error", text });
      onNotify("error", text);
    } finally {
      setToggling(false);
    }
  };

  const handleUpdateBoostConfig = async (
    patch: Partial<GamingBoostConfig>
  ) => {
    if (!isTauriRuntime() || !boostStatus) return;
    const nextConfig: GamingBoostConfig = {
      ...boostStatus.config,
      ...patch,
    };
    try {
      const updated = await invoke<GamingBoostStatus>(
        "update_gaming_boost_config",
        { config: nextConfig }
      );
      onBoostStatusChange(updated);
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Failed to save boost setting."
      );
    }
  };

  const handleToggleTarget = async (exeName: string, nextEnabled: boolean) => {
    if (!isTauriRuntime()) return;
    setFeedback(null);
    try {
      const updated = await invoke<FocusModeStatus>(
        "set_focus_target_enabled",
        {
          exeName,
          enabled: nextEnabled,
        }
      );
      onStatusChange(updated);
    } catch (err) {
      setFeedback({
        kind: "error",
        text: typeof err === "string" ? err : "Failed to update target.",
      });
    }
  };

  const handleSetTargetMode = async (
    exeName: string,
    mode: TargetActionMode
  ) => {
    if (!isTauriRuntime()) return;
    try {
      const updated = await invoke<FocusModeStatus>("set_focus_target_mode", {
        exeName,
        mode,
      });
      onStatusChange(updated);
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Failed to switch target mode."
      );
    }
  };

  const handleAddTarget = async (
    exeName: string,
    label?: string,
    category?: string,
    mode?: TargetActionMode
  ) => {
    if (!isTauriRuntime()) return;
    const trimmed = exeName.trim();
    if (!trimmed) return;

    setAddingCustom(true);
    setFeedback(null);
    try {
      const updated = await invoke<FocusModeStatus>("add_focus_target", {
        exeName: trimmed,
        label: label ?? null,
        category: category ?? null,
        mode: mode ?? null,
      });
      onStatusChange(updated);
      setCustomExe("");
      onNotify("success", `Added '${trimmed}' to Focus Mode targets.`);
      if (subTab === "running") {
        await loadRunningProcesses();
      }
    } catch (err) {
      const text =
        typeof err === "string" ? err : "Could not add target process.";
      setFeedback({ kind: "error", text });
      onNotify("error", text);
    } finally {
      setAddingCustom(false);
    }
  };

  const handleRemoveTarget = async (exeName: string) => {
    if (!isTauriRuntime()) return;
    setFeedback(null);
    try {
      const updated = await invoke<FocusModeStatus>("remove_focus_target", {
        exeName,
      });
      onStatusChange(updated);
    } catch (err) {
      setFeedback({
        kind: "error",
        text: typeof err === "string" ? err : "Failed to remove target.",
      });
    }
  };

  const handleToggleAutoTriggerMaster = async () => {
    if (!isTauriRuntime() || !triggerStatus) return;
    try {
      const updated = await invoke<AutoTriggerStatus>(
        "set_auto_trigger_enabled",
        {
          enabled: !triggerStatus.enabled,
        }
      );
      onTriggerStatusChange(updated);
      onNotify(
        "info",
        updated.enabled
          ? "Auto-Trigger enabled (lightweight ToolHelp32 scan every 3s)."
          : "Auto-Trigger disabled (0% CPU standby)."
      );
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Failed to toggle Auto-Trigger."
      );
    }
  };

  const handleAddAutoTrigger = async (exeName: string, label?: string) => {
    if (!isTauriRuntime()) return;
    const trimmed = exeName.trim();
    if (!trimmed) return;
    try {
      const updated = await invoke<AutoTriggerStatus>("add_auto_trigger", {
        exeName: trimmed,
        label: label ?? null,
      });
      onTriggerStatusChange(updated);
      setCustomTriggerExe("");
      onNotify("success", `Auto-Trigger added for '${trimmed}'.`);
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Failed to add Auto-Trigger."
      );
    }
  };

  const handlePickExeFile = async () => {
    if (!isTauriRuntime() || pickingExe) return;
    setPickingExe(true);
    try {
      const picked = await invoke<PickedExecutable | null>("pick_exe_file");
      if (picked) {
        await handleAddAutoTrigger(picked.exeName, picked.label);
      }
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Could not open file picker."
      );
    } finally {
      setPickingExe(false);
    }
  };

  const handleToggleTriggerItem = async (
    exeName: string,
    nextEnabled: boolean
  ) => {
    if (!isTauriRuntime()) return;
    try {
      const updated = await invoke<AutoTriggerStatus>(
        "set_auto_trigger_item_enabled",
        {
          exeName,
          enabled: nextEnabled,
        }
      );
      onTriggerStatusChange(updated);
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Failed to update Auto-Trigger."
      );
    }
  };

  const handleRemoveTrigger = async (exeName: string) => {
    if (!isTauriRuntime()) return;
    try {
      const updated = await invoke<AutoTriggerStatus>("remove_auto_trigger", {
        exeName,
      });
      onTriggerStatusChange(updated);
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Failed to remove Auto-Trigger."
      );
    }
  };

  const targets = status?.targets ?? [];
  const enabledCount = targets.filter((t) => t.enabled).length;
  const triggers = triggerStatus?.triggers ?? [];
  const activeTriggerCount = triggers.filter((t) => t.enabled).length;

  const filteredRunning = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return runningProcs;
    return runningProcs.filter((p) => p.exeName.toLowerCase().includes(q));
  }, [runningProcs, searchQuery]);

  const boostCfg = boostStatus?.config;

  return (
    <section
      key="focus"
      className="animate-view-enter max-w-4xl mx-auto space-y-5 pb-4"
    >
      {/* Header */}
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-100">
          Game / Focus Mode
        </h1>
        <p className="text-[13px] text-zinc-400 mt-1">
          Prioritize your PC for gaming without touching game processes or
          anti-cheats — combining process suspension,{" "}
          <span className="text-cyan-300">EcoQoS (E-Cores)</span>, and
          reversible dynamic boosts.
        </p>
      </div>

      {/* Hero 1-Click Activation Card */}
      <div
        className={`glass-panel rounded-2xl p-5 transition-colors ${
          status?.active
            ? "border-emerald-500/35 shadow-[0_0_32px_rgba(16,185,129,0.08)]"
            : ""
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div
              className={`w-11 h-11 rounded-xl flex items-center justify-center border shrink-0 ${
                status?.active
                  ? "bg-emerald-500/20 border-emerald-500/40 text-emerald-300"
                  : "bg-white/[0.04] border-white/[0.08] text-zinc-400"
              }`}
            >
              <Gamepad2 className="w-5 h-5" />
            </div>

            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[15px] font-semibold text-zinc-100">
                  {status?.active
                    ? "Game / Focus Mode Active"
                    : "Game / Focus Mode Ready"}
                </h2>
                {status?.active && (
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10.5px] font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-500/25">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    {status.suspendedPidCount} frozen • {status.ecoPidCount}{" "}
                    EcoQoS
                  </span>
                )}
                {triggerStatus?.activeTrigger && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-mono bg-cyan-500/15 text-cyan-300 border border-cyan-500/25">
                    <Zap className="w-3 h-3" />
                    Auto: {triggerStatus.activeTrigger}
                  </span>
                )}
              </div>

              <p className="text-[12.5px] text-zinc-400 mt-1">
                {status?.active
                  ? triggerStatus?.activeTrigger
                    ? `Triggered automatically by ${triggerStatus.activeTrigger}. Everything restores when it closes.`
                    : "Background apps optimized and dynamic boosts active. Click to restore everything."
                  : `${enabledCount} active target(s) • ${activeTriggerCount} Auto-Trigger(s) armed.`}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleToggleFocus}
            disabled={toggling || !status}
            className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-[13px] font-semibold transition-all active:scale-[0.98] cursor-pointer disabled:opacity-60 ${
              status?.active
                ? "bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-500/35"
                : "bg-emerald-500 hover:bg-emerald-400 text-zinc-950 shadow-[0_0_20px_rgba(16,185,129,0.28)]"
            }`}
          >
            {toggling ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : status?.active ? (
              <PlayCircle className="w-4 h-4" />
            ) : (
              <PauseCircle className="w-4 h-4" />
            )}
            <span>
              {status?.active ? "Disable & Restore All" : "Enable Focus Mode"}
            </span>
          </button>
        </div>

        {/* Active Boost & Managed Apps Badges */}
        {status?.active && (
          <div className="mt-4 pt-4 border-t border-white/[0.06] flex flex-wrap items-center gap-2">
            {boostStatus?.timerActive && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-cyan-500/15 border border-cyan-500/25 text-[11px] font-mono text-cyan-200">
                <Flame className="w-3 h-3" /> Timer 0.5ms
              </span>
            )}
            {boostStatus?.powerPlanSwitched && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/25 text-[11px] font-mono text-amber-200">
                <Cpu className="w-3 h-3" /> Ultimate Power
              </span>
            )}
            {boostStatus && boostStatus.pausedServices.length > 0 && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.06] border border-white/[0.1] text-[11px] font-mono text-zinc-200">
                Paused services: {boostStatus.pausedServices.join(", ")}
              </span>
            )}
            {status.suspendedApps.map((app) => (
              <span
                key={app.exeName}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-mono ${
                  app.mode === "ecoQos"
                    ? "bg-cyan-500/10 border-cyan-500/20 text-cyan-200"
                    : "bg-emerald-500/10 border-emerald-500/20 text-emerald-200"
                }`}
              >
                {app.mode === "ecoQos" ? (
                  <Leaf className="w-3 h-3 text-cyan-400" />
                ) : (
                  <Snowflake className="w-3 h-3 text-emerald-400" />
                )}
                <span>{app.exeName}</span>
                <span className="opacity-70">×{app.pidCount}</span>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Anti-Cheat Safe Dynamic Boost Toggles */}
      {boostCfg && (
        <div className="glass-panel rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Flame className="w-4 h-4 text-emerald-400" />
              <h3 className="text-[13.5px] font-semibold text-zinc-100">
                Dynamic In-Game Boosts (Auto-reverted on exit)
              </h3>
            </div>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-300 border border-emerald-500/20">
              100% Anti-Cheat Safe
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {(
              [
                {
                  key: "timerResolution05ms" as const,
                  title: "0.5 ms Timer Resolution",
                  desc: "Tightens frame-pacing via NtSetTimerResolution only while gaming.",
                },
                {
                  key: "autoPowerPlan" as const,
                  title: "Auto Ultimate Performance",
                  desc: "Switches power plan in-game and restores your previous plan on exit.",
                },
                {
                  key: "autoTrimRam" as const,
                  title: "Auto RAM Trim on Enable",
                  desc: "Runs EmptyWorkingSet on background apps (skips games & anti-cheats).",
                },
                {
                  key: "pauseNoisyServices" as const,
                  title: "Pause WSearch & SysMain",
                  desc: "Stops disk indexing services during play and restarts them on exit.",
                },
              ] as const
            ).map((opt) => {
              const checked = boostCfg[opt.key];
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() =>
                    handleUpdateBoostConfig({ [opt.key]: !checked })
                  }
                  className={`flex items-center justify-between gap-3 p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                    checked
                      ? "bg-emerald-500/[0.07] border-emerald-500/25"
                      : "bg-white/[0.02] border-white/[0.06] hover:bg-white/[0.04]"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-[12.5px] font-medium text-zinc-100">
                      {opt.title}
                    </div>
                    <div className="text-[11px] text-zinc-400 mt-0.5 leading-snug">
                      {opt.desc}
                    </div>
                  </div>
                  <div
                    className={`w-8 h-4.5 rounded-full transition-colors relative shrink-0 ${
                      checked
                        ? "bg-emerald-500"
                        : "bg-zinc-800 border border-white/[0.1]"
                    }`}
                  >
                    <span
                      className={`block w-3 h-3 rounded-full bg-white shadow transition-transform absolute top-0.75 ${
                        checked ? "translate-x-4" : "translate-x-0.75"
                      }`}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`glass-panel rounded-xl px-4 py-3 flex items-center justify-between gap-3 text-[12.5px] ${
            feedback.kind === "success"
              ? "border-emerald-500/25 text-emerald-200"
              : "border-rose-500/30 text-rose-200"
          }`}
        >
          <div className="flex items-center gap-2.5">
            {feedback.kind === "success" ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-[11px] text-zinc-400 hover:text-zinc-200 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Sub-navigation: Targets | Auto-Trigger (.exe) | Running Processes */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex p-1 rounded-xl bg-white/[0.03] border border-white/[0.06]">
          <button
            type="button"
            onClick={() => setSubTab("targets")}
            className={`px-3 py-1.5 rounded-lg text-[12px] font-medium transition-colors cursor-pointer ${
              subTab === "targets"
                ? "bg-white/[0.08] text-zinc-100"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Targets ({enabledCount}/{targets.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab("triggers")}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium transition-colors cursor-pointer ${
              subTab === "triggers"
                ? "bg-white/[0.08] text-zinc-100"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Zap className="w-3 h-3 text-cyan-400" />
            <span>Auto-Trigger ({activeTriggerCount})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab("running")}
            className={`px-3 py-1.5 rounded-lg text-[12px] font-medium transition-colors cursor-pointer ${
              subTab === "running"
                ? "bg-white/[0.08] text-zinc-100"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Running Processes
          </button>
        </div>

        {subTab === "targets" && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleAddTarget(customExe);
            }}
            className="flex items-center gap-2"
          >
            <input
              type="text"
              value={customExe}
              onChange={(e) => setCustomExe(e.target.value)}
              placeholder="Add target (e.g. obs64.exe)"
              className="w-52 px-3 py-1.5 rounded-lg bg-white/[0.04] border border-white/[0.08] text-[12px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500/50"
            />
            <button
              type="submit"
              disabled={addingCustom || !customExe.trim()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium bg-white/[0.07] hover:bg-white/[0.12] text-zinc-100 border border-white/[0.08] transition-colors cursor-pointer disabled:opacity-40"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add</span>
            </button>
          </form>
        )}

        {subTab === "triggers" && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handlePickExeFile}
              disabled={pickingExe}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 border border-cyan-500/30 transition-colors cursor-pointer disabled:opacity-50"
            >
              {pickingExe ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FolderOpen className="w-3.5 h-3.5" />
              )}
              <span>Browse .exe</span>
            </button>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleAddAutoTrigger(customTriggerExe);
              }}
              className="flex items-center gap-1.5"
            >
              <input
                type="text"
                value={customTriggerExe}
                onChange={(e) => setCustomTriggerExe(e.target.value)}
                placeholder="e.g. eldenring.exe"
                className="w-40 px-2.5 py-1.5 rounded-lg bg-white/[0.04] border border-white/[0.08] text-[12px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-cyan-500/50"
              />
              <button
                type="submit"
                disabled={!customTriggerExe.trim()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[12px] font-medium bg-white/[0.07] hover:bg-white/[0.12] text-zinc-100 border border-white/[0.08] transition-colors cursor-pointer disabled:opacity-40"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>
        )}

        {subTab === "running" && (
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter processes..."
                className="w-48 pl-8 pr-3 py-1.5 rounded-lg bg-white/[0.04] border border-white/[0.08] text-[12px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500/50"
              />
            </div>
            <button
              type="button"
              onClick={loadRunningProcesses}
              disabled={loadingProcs}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium bg-white/[0.05] hover:bg-white/[0.09] text-zinc-200 border border-white/[0.08] transition-colors cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loadingProcs ? "animate-spin" : ""}`}
              />
              <span>Refresh</span>
            </button>
          </div>
        )}
      </div>

      {/* Tab 1: Configured Targets with Freeze vs EcoQoS selector */}
      {subTab === "targets" && (
        <div className="glass-panel rounded-2xl divide-y divide-white/[0.05] overflow-hidden">
          {targets.map((target) => {
            const managedEntry = status?.suspendedApps.find(
              (a) => a.exeName.toLowerCase() === target.exeName.toLowerCase()
            );

            return (
              <div
                key={target.exeName}
                className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-white/[0.02] transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={target.enabled}
                    onClick={() =>
                      handleToggleTarget(target.exeName, !target.enabled)
                    }
                    className={`w-9 h-5 rounded-full transition-colors relative shrink-0 cursor-pointer ${
                      target.enabled
                        ? "bg-emerald-500"
                        : "bg-zinc-800 border border-white/[0.1]"
                    }`}
                  >
                    <span
                      className={`block w-3.5 h-3.5 rounded-full bg-white shadow transition-transform absolute top-0.5 ${
                        target.enabled ? "translate-x-4.5" : "translate-x-0.5"
                      }`}
                    />
                  </button>

                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[13px] font-medium text-zinc-100 truncate">
                        {target.label}
                      </span>
                      <span className="text-[10.5px] px-1.5 py-0.5 rounded bg-white/[0.04] text-zinc-400">
                        {target.category}
                      </span>
                      {managedEntry && (
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/25">
                          {managedEntry.mode === "ecoQos"
                            ? `EcoQoS ×${managedEntry.pidCount}`
                            : `Frozen ×${managedEntry.pidCount}`}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] font-mono text-zinc-500">
                      {target.exeName}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <div
                    className="inline-flex rounded-lg bg-white/[0.03] border border-white/[0.07] p-0.5"
                    title="Freeze: completely suspends process (0% CPU). EcoQoS: moves app to E-Cores without cutting audio/voice calls."
                  >
                    <button
                      type="button"
                      onClick={() =>
                        handleSetTargetMode(target.exeName, "suspend")
                      }
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-medium transition-colors cursor-pointer ${
                        target.mode === "suspend"
                          ? "bg-emerald-500/20 text-emerald-300"
                          : "text-zinc-500 hover:text-zinc-300"
                      }`}
                    >
                      <Snowflake className="w-3 h-3" />
                      <span>Freeze</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleSetTargetMode(target.exeName, "ecoQos")
                      }
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-medium transition-colors cursor-pointer ${
                        target.mode === "ecoQos"
                          ? "bg-cyan-500/20 text-cyan-300"
                          : "text-zinc-500 hover:text-zinc-300"
                      }`}
                    >
                      <Leaf className="w-3 h-3" />
                      <span>EcoQoS</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleRemoveTarget(target.exeName)}
                    title="Remove from targets"
                    className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-300 hover:bg-rose-500/10 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Tab 2: Auto-Trigger by .exe */}
      {subTab === "triggers" && (
        <div className="space-y-3">
          <div className="glass-panel rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <Zap className="w-4 h-4 text-cyan-400" />
                <span className="text-[13.5px] font-semibold text-zinc-100">
                  Automatic Detection by Executable (.exe)
                </span>
                <span
                  className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
                    triggerStatus?.watching
                      ? "bg-cyan-500/15 text-cyan-300 border-cyan-500/25"
                      : "bg-white/[0.04] text-zinc-500 border-white/[0.06]"
                  }`}
                >
                  {triggerStatus?.watching
                    ? "ToolHelp32 • 3s"
                    : "Standby (0% CPU)"}
                </span>
              </div>
              <p className="text-[12px] text-zinc-400">
                When a configured game launches, ZeroNoise enables Focus Mode
                and restores everything automatically when the game exits.
              </p>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={Boolean(triggerStatus?.enabled)}
              onClick={handleToggleAutoTriggerMaster}
              className={`w-11 h-6 rounded-full transition-colors relative shrink-0 cursor-pointer ${
                triggerStatus?.enabled
                  ? "bg-cyan-500"
                  : "bg-zinc-800 border border-white/[0.1]"
              }`}
            >
              <span
                className={`block w-4 h-4 rounded-full bg-white shadow transition-transform absolute top-1 ${
                  triggerStatus?.enabled ? "translate-x-6" : "translate-x-1"
                }`}
              />
            </button>
          </div>

          <div className="glass-panel rounded-2xl divide-y divide-white/[0.05] overflow-hidden">
            {triggers.length === 0 ? (
              <div className="p-8 text-center text-[12.5px] text-zinc-500">
                No executables configured yet. Use{" "}
                <strong className="text-zinc-300">Browse .exe</strong> to pick a
                game or app.
              </div>
            ) : (
              triggers.map((item) => {
                const isTriggeredNow =
                  triggerStatus?.activeTrigger?.toLowerCase() ===
                  item.exeName.toLowerCase();

                return (
                  <div
                    key={item.exeName}
                    className="flex items-center justify-between gap-4 px-4 py-3 hover:bg-white/[0.02] transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={item.enabled}
                        onClick={() =>
                          handleToggleTriggerItem(item.exeName, !item.enabled)
                        }
                        className={`w-9 h-5 rounded-full transition-colors relative shrink-0 cursor-pointer ${
                          item.enabled
                            ? "bg-cyan-500"
                            : "bg-zinc-800 border border-white/[0.1]"
                        }`}
                      >
                        <span
                          className={`block w-3.5 h-3.5 rounded-full bg-white shadow transition-transform absolute top-0.5 ${
                            item.enabled ? "translate-x-4.5" : "translate-x-0.5"
                          }`}
                        />
                      </button>

                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-[13px] font-medium text-zinc-100 truncate">
                            {item.label}
                          </span>
                          {isTriggeredNow && (
                            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/25">
                              Running • Active
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] font-mono text-zinc-500">
                          {item.exeName}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleRemoveTrigger(item.exeName)}
                      title="Remove Auto-Trigger"
                      className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-300 hover:bg-rose-500/10 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Tab 3: Live Running Processes */}
      {subTab === "running" && (
        <div className="glass-panel rounded-2xl divide-y divide-white/[0.05] overflow-hidden max-h-[380px] overflow-y-auto">
          {loadingProcs && runningProcs.length === 0 ? (
            <div className="p-8 text-center text-[12.5px] text-zinc-500">
              Scanning running processes...
            </div>
          ) : filteredRunning.length === 0 ? (
            <div className="p-8 text-center text-[12.5px] text-zinc-500">
              No matching processes found.
            </div>
          ) : (
            filteredRunning.map((proc) => (
              <div
                key={proc.exeName}
                className="flex items-center justify-between gap-4 px-4 py-2.5 hover:bg-white/[0.02] transition-colors"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-[12.5px] font-mono text-zinc-100 truncate">
                      {proc.exeName}
                    </span>
                    <span className="text-[10.5px] text-zinc-500">
                      ({proc.instanceCount})
                    </span>
                    {proc.isSuspended && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/25">
                        Managed
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-zinc-500 font-mono tabular-nums">
                    {proc.memoryMb.toFixed(1)} MB RAM
                  </p>
                </div>

                <div className="shrink-0 flex items-center gap-1.5">
                  {proc.isProtected ? (
                    <span
                      title={proc.protectionReason ?? "Protected by Safety Lock"}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-900 border border-white/[0.06] text-[11px] text-zinc-500"
                    >
                      <Lock className="w-3 h-3 text-emerald-500/70" />
                      <span>{proc.protectionReason ?? "Protected"}</span>
                    </span>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => handleAddAutoTrigger(proc.exeName)}
                        title="Use this executable as an Auto-Trigger"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/[0.03] hover:bg-cyan-500/15 hover:text-cyan-300 hover:border-cyan-500/30 border border-white/[0.06] text-[11px] text-zinc-400 transition-colors cursor-pointer"
                      >
                        <Zap className="w-3 h-3" />
                        <span>Trigger</span>
                      </button>

                      {proc.inTargets ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-[11px] text-emerald-300">
                          <Check className="w-3 h-3" />
                          <span>Target</span>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleAddTarget(proc.exeName)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.05] hover:bg-emerald-500/15 hover:text-emerald-300 hover:border-emerald-500/30 border border-white/[0.08] text-[11.5px] text-zinc-300 transition-colors cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Target</span>
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Anti-Cheat Safety Lock Guarantee Footer */}
      <div className="glass-panel rounded-2xl p-4 flex items-start gap-3 border-emerald-500/15">
        <Lock className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
        <p className="text-[12px] text-zinc-400 leading-relaxed">
          <strong className="text-zinc-200 font-medium">
            Anti-Cheat Guarantee &amp; Safety Lock:
          </strong>{" "}
          ZeroNoise <strong>never opens handles</strong> to game executables or
          anti-cheat engines (Vanguard, EAC, BattlEye, FACEIT, Ricochet, EA
          AntiCheat), and never modifies <code>bcdedit</code> or kernel security
          features. All processes and boosts revert automatically on exit.
        </p>
      </div>
    </section>
  );
}
