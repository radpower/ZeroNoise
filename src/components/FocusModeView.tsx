import { useCallback, useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Check,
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

type FocusSubTab = "boosts" | "targets" | "triggers" | "running";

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
  const [subTab, setSubTab] = useState<FocusSubTab>("boosts");
  const [toggling, setToggling] = useState(false);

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
    try {
      const res = await invoke<FocusToggleResult>("toggle_focus_mode", {
        enable: !status.active,
      });
      onStatusChange(res.status);
      onNotify("success", res.message);
      if (subTab === "running") {
        await loadRunningProcesses();
      }
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Failed to toggle Focus Mode."
      );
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
    try {
      const updated = await invoke<FocusModeStatus>(
        "set_focus_target_enabled",
        { exeName, enabled: nextEnabled }
      );
      onStatusChange(updated);
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Failed to update target."
      );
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
    try {
      const updated = await invoke<FocusModeStatus>("add_focus_target", {
        exeName: trimmed,
        label: label ?? null,
        category: category ?? null,
        mode: mode ?? null,
      });
      onStatusChange(updated);
      setCustomExe("");
      onNotify("success", `Added '${trimmed}' to Focus Mode rules.`);
      if (subTab === "running") {
        await loadRunningProcesses();
      }
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Could not add target process."
      );
    } finally {
      setAddingCustom(false);
    }
  };

  const handleRemoveTarget = async (exeName: string) => {
    if (!isTauriRuntime()) return;
    try {
      const updated = await invoke<FocusModeStatus>("remove_focus_target", {
        exeName,
      });
      onStatusChange(updated);
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Failed to remove target."
      );
    }
  };

  const handleToggleAutoTriggerMaster = async () => {
    if (!isTauriRuntime() || !triggerStatus) return;
    try {
      const updated = await invoke<AutoTriggerStatus>(
        "set_auto_trigger_enabled",
        { enabled: !triggerStatus.enabled }
      );
      onTriggerStatusChange(updated);
      onNotify(
        "info",
        updated.enabled
          ? "Auto-Trigger enabled (lightweight 3s scan)."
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
        { exeName, enabled: nextEnabled }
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
  const boostCfg = boostStatus?.config;

  const filteredRunning = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return runningProcs;
    return runningProcs.filter((p) => p.exeName.toLowerCase().includes(q));
  }, [runningProcs, searchQuery]);

  return (
    <section
      key="focus"
      className="animate-view-enter max-w-4xl mx-auto space-y-6 pb-8"
    >
      {/* Clean Page Header + Primary Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight text-zinc-100">
            Focus Mode
          </h1>
          <p className="text-[13px] text-zinc-400 mt-0.5">
            Quiet background apps and enable reversible in-game boosts — hotkey{" "}
            <code className="text-zinc-300">Ctrl+Alt+F</code>.
          </p>
        </div>

        <button
          type="button"
          onClick={handleToggleFocus}
          disabled={toggling || !status}
          className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-[13px] font-semibold transition-all active:scale-[0.98] cursor-pointer disabled:opacity-60 ${
            status?.active
              ? "bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-500/35"
              : "btn-motion bg-emerald-500 hover:bg-emerald-400 text-zinc-950 shadow-lg shadow-emerald-500/25"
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
            {status?.active ? "Restore Everything" : "Enable Focus Mode"}
          </span>
        </button>
      </div>

      {/* Compact Live Status Strip (only expands when Focus Mode is active) */}
      {status?.active && (
        <div className="glass-panel rounded-2xl px-4 py-3.5 border-emerald-500/30 flex flex-wrap items-center justify-between gap-3 animate-view-enter">
          <div className="flex items-center gap-2.5 text-[12.5px]">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            <span className="font-medium text-emerald-300">
              Focus Active
            </span>
            <span className="text-zinc-500">•</span>
            <span className="text-zinc-300 font-mono text-[12px]">
              {status.suspendedPidCount} frozen · {status.ecoPidCount} EcoQoS
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {boostStatus?.timerActive && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-cyan-500/12 border border-cyan-500/25 text-[10.5px] font-mono text-cyan-300">
                <Flame className="w-3 h-3" /> 0.5ms
              </span>
            )}
            {boostStatus?.powerPlanSwitched && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/12 border border-amber-500/25 text-[10.5px] font-mono text-amber-300">
                <Cpu className="w-3 h-3" /> Ultimate Power
              </span>
            )}
            {triggerStatus?.activeTrigger && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/12 border border-emerald-500/25 text-[10.5px] font-mono text-emerald-300">
                <Zap className="w-3 h-3" /> {triggerStatus.activeTrigger}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Unified Segmented Navigation (Clean Single-Focus Workspace) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex p-1 rounded-xl bg-white/[0.03] border border-white/[0.06]">
          {(
            [
              { id: "boosts", label: "In-Game Boosts" },
              { id: "targets", label: `App Rules (${enabledCount})` },
              { id: "triggers", label: `Auto-Trigger (${activeTriggerCount})` },
              { id: "running", label: "Processes" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`px-3.5 py-1.5 rounded-lg text-[12px] font-medium transition-colors cursor-pointer ${
                subTab === tab.id
                  ? "bg-white/[0.09] text-zinc-100"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              {tab.label}
            </button>
          ))}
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
              placeholder="Add app (e.g. obs64.exe)"
              className="w-48 px-3 py-1.5 rounded-xl bg-white/[0.03] border border-white/[0.08] text-[12px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500/50"
            />
            <button
              type="submit"
              disabled={addingCustom || !customExe.trim()}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-[12px] font-medium bg-white/[0.06] hover:bg-white/[0.11] text-zinc-100 border border-white/[0.08] transition-colors cursor-pointer disabled:opacity-40"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add</span>
            </button>
          </form>
        )}

        {subTab === "triggers" && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePickExeFile}
              disabled={pickingExe}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[12px] font-medium bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 border border-cyan-500/25 transition-colors cursor-pointer disabled:opacity-50"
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
                placeholder="e.g. cs2.exe"
                className="w-36 px-3 py-1.5 rounded-xl bg-white/[0.03] border border-white/[0.08] text-[12px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-cyan-500/50"
              />
              <button
                type="submit"
                disabled={!customTriggerExe.trim()}
                className="p-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] text-zinc-100 border border-white/[0.08] transition-colors cursor-pointer disabled:opacity-40"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>
        )}

        {subTab === "running" && (
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter processes..."
                className="w-44 pl-8 pr-3 py-1.5 rounded-xl bg-white/[0.03] border border-white/[0.08] text-[12px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500/50"
              />
            </div>
            <button
              type="button"
              onClick={loadRunningProcesses}
              disabled={loadingProcs}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[12px] font-medium bg-white/[0.05] hover:bg-white/[0.09] text-zinc-200 border border-white/[0.08] transition-colors cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loadingProcs ? "animate-spin" : ""}`}
              />
              <span>Refresh</span>
            </button>
          </div>
        )}
      </div>

      {/* TAB 1: In-Game Boosts (Clean 2x2 Grid) */}
      {subTab === "boosts" && boostCfg && (
        <div className="space-y-4 animate-view-enter">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {(
              [
                {
                  key: "timerResolution05ms" as const,
                  title: "0.5 ms Timer Resolution",
                  desc: "Tightens frame-pacing via NtSetTimerResolution only while Focus Mode is active.",
                },
                {
                  key: "autoPowerPlan" as const,
                  title: "Auto Ultimate Performance",
                  desc: "Switches Windows power plan in-game and restores your previous plan on exit.",
                },
                {
                  key: "autoTrimRam" as const,
                  title: "Auto RAM Trim on Enable",
                  desc: "Reclaims standby RAM from background apps (skips games & anti-cheats).",
                },
                {
                  key: "pauseNoisyServices" as const,
                  title: "Pause WSearch & SysMain",
                  desc: "Pauses Windows Search & SysMain disk indexing during gameplay and restarts them on exit.",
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
                  className={`glass-panel rounded-2xl p-4 flex items-start justify-between gap-4 text-left transition-all cursor-pointer ${
                    checked
                      ? "border-emerald-500/30 bg-emerald-500/[0.04]"
                      : "hover:border-white/[0.12]"
                  }`}
                >
                  <div className="space-y-1">
                    <div className="text-[13.5px] font-semibold text-zinc-100">
                      {opt.title}
                    </div>
                    <p className="text-[12px] text-zinc-400 leading-relaxed">
                      {opt.desc}
                    </p>
                  </div>

                  <div
                    className={`w-9 h-5 rounded-full transition-colors relative shrink-0 mt-0.5 ${
                      checked
                        ? "bg-emerald-500"
                        : "bg-zinc-800 border border-white/[0.1]"
                    }`}
                  >
                    <span
                      className={`block w-3.5 h-3.5 rounded-full bg-white shadow transition-transform absolute top-0.75 ${
                        checked ? "translate-x-4.5" : "translate-x-0.75"
                      }`}
                    />
                  </div>
                </button>
              );
            })}
          </div>

          <div className="rounded-xl px-4 py-3 bg-white/[0.02] border border-white/[0.06] flex items-center gap-2.5 text-[12px] text-zinc-400">
            <Lock className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>
              <strong className="text-zinc-200 font-medium">
                100% Anti-Cheat Safe:
              </strong>{" "}
              Never opens handles to game executables or anti-cheats (Vanguard,
              EAC, BattlEye, FACEIT). All boosts revert on exit.
            </span>
          </div>
        </div>
      )}

      {/* TAB 2: Background App Rules (Freeze vs EcoQoS) */}
      {subTab === "targets" && (
        <div className="glass-panel rounded-2xl divide-y divide-white/[0.05] overflow-hidden animate-view-enter">
          {targets.map((target) => {
            const managedEntry = status?.suspendedApps.find(
              (a) => a.exeName.toLowerCase() === target.exeName.toLowerCase()
            );

            return (
              <div
                key={target.exeName}
                className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-white/[0.02] transition-colors"
              >
                <div className="flex items-center gap-3.5 min-w-0">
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
                      className={`block w-3.5 h-3.5 rounded-full bg-white shadow transition-transform absolute top-0.75 ${
                        target.enabled ? "translate-x-4.5" : "translate-x-0.75"
                      }`}
                    />
                  </button>

                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[13px] font-medium text-zinc-100 truncate">
                        {target.label}
                      </span>
                      <span className="text-[11px] font-mono text-zinc-500 truncate hidden sm:inline">
                        {target.exeName}
                      </span>
                      {managedEntry && (
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
                          ×{managedEntry.pidCount}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <div className="inline-flex rounded-lg bg-white/[0.03] border border-white/[0.07] p-0.5">
                    <button
                      type="button"
                      onClick={() =>
                        handleSetTargetMode(target.exeName, "suspend")
                      }
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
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
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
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
                    title="Remove rule"
                    className="p-1.5 rounded-lg text-zinc-600 hover:text-rose-300 hover:bg-rose-500/10 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* TAB 3: Auto-Trigger */}
      {subTab === "triggers" && (
        <div className="space-y-3 animate-view-enter">
          <div className="glass-panel rounded-2xl px-4 py-3.5 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <Gamepad2 className="w-4.5 h-4.5 text-cyan-400 shrink-0" />
              <div>
                <div className="text-[13.5px] font-medium text-zinc-100">
                  Automatic Game Detection
                </div>
                <p className="text-[12px] text-zinc-400">
                  Enables Focus Mode when a listed game launches and restores on
                  exit.
                </p>
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={Boolean(triggerStatus?.enabled)}
              onClick={handleToggleAutoTriggerMaster}
              className={`w-10 h-5.5 rounded-full transition-colors relative shrink-0 cursor-pointer ${
                triggerStatus?.enabled
                  ? "bg-cyan-500"
                  : "bg-zinc-800 border border-white/[0.1]"
              }`}
            >
              <span
                className={`block w-4 h-4 rounded-full bg-white shadow transition-transform absolute top-0.75 ${
                  triggerStatus?.enabled ? "translate-x-5" : "translate-x-0.75"
                }`}
              />
            </button>
          </div>

          <div className="glass-panel rounded-2xl divide-y divide-white/[0.05] overflow-hidden">
            {triggers.length === 0 ? (
              <div className="p-10 text-center text-[12.5px] text-zinc-500">
                No auto-triggers configured yet. Click{" "}
                <strong className="text-zinc-300">Browse .exe</strong> to add a
                game.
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
                    <div className="flex items-center gap-3.5 min-w-0">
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
                          className={`block w-3.5 h-3.5 rounded-full bg-white shadow transition-transform absolute top-0.75 ${
                            item.enabled ? "translate-x-4.5" : "translate-x-0.75"
                          }`}
                        />
                      </button>

                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-[13px] font-medium text-zinc-100 truncate">
                            {item.label}
                          </span>
                          <span className="text-[11px] font-mono text-zinc-500">
                            {item.exeName}
                          </span>
                          {isTriggeredNow && (
                            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300">
                              Active
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleRemoveTrigger(item.exeName)}
                      title="Remove Auto-Trigger"
                      className="p-1.5 rounded-lg text-zinc-600 hover:text-rose-300 hover:bg-rose-500/10 transition-colors cursor-pointer"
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

      {/* TAB 4: Live Processes */}
      {subTab === "running" && (
        <div className="glass-panel rounded-2xl divide-y divide-white/[0.05] overflow-hidden max-h-[420px] overflow-y-auto animate-view-enter">
          {loadingProcs && runningProcs.length === 0 ? (
            <div className="p-10 text-center text-[12.5px] text-zinc-500">
              Scanning running processes...
            </div>
          ) : filteredRunning.length === 0 ? (
            <div className="p-10 text-center text-[12.5px] text-zinc-500">
              No matching processes found.
            </div>
          ) : (
            filteredRunning.map((proc) => (
              <div
                key={proc.exeName}
                className="flex items-center justify-between gap-4 px-4 py-2.5 hover:bg-white/[0.02] transition-colors"
              >
                <div className="min-w-0 flex items-center gap-3">
                  <span className="text-[12.5px] font-mono text-zinc-100 truncate">
                    {proc.exeName}
                  </span>
                  <span className="text-[11px] font-mono text-zinc-500 tabular-nums shrink-0">
                    {proc.memoryMb.toFixed(0)} MB
                  </span>
                </div>

                <div className="shrink-0 flex items-center gap-1.5">
                  {proc.isProtected ? (
                    <span
                      title={proc.protectionReason ?? "Protected"}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/[0.02] border border-white/[0.06] text-[10.5px] text-zinc-500"
                    >
                      <Lock className="w-3 h-3 text-emerald-500/70" />
                      <span>Protected</span>
                    </span>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => handleAddAutoTrigger(proc.exeName)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/[0.03] hover:bg-cyan-500/15 hover:text-cyan-300 border border-white/[0.06] text-[11px] text-zinc-400 transition-colors cursor-pointer"
                      >
                        <Zap className="w-3 h-3" />
                        <span>Trigger</span>
                      </button>

                      {proc.inTargets ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/10 text-[11px] text-emerald-300">
                          <Check className="w-3 h-3" />
                          <span>Rule</span>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleAddTarget(proc.exeName)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.05] hover:bg-emerald-500/15 hover:text-emerald-300 border border-white/[0.08] text-[11px] text-zinc-300 transition-colors cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Rule</span>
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
    </section>
  );
}
