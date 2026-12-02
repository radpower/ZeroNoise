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
          : "Erro ao alternar o Game / Focus Mode.";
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
        typeof err === "string" ? err : "Erro ao guardar opção de boost."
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
        text: typeof err === "string" ? err : "Erro ao atualizar alvo.",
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
        typeof err === "string" ? err : "Erro ao alterar modo do alvo."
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
      onNotify("success", `'${trimmed}' adicionado à lista do Focus Mode.`);
      if (subTab === "running") {
        await loadRunningProcesses();
      }
    } catch (err) {
      const text =
        typeof err === "string" ? err : "Não foi possível adicionar o alvo.";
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
        text: typeof err === "string" ? err : "Erro ao remover alvo.",
      });
    }
  };

  // --- Auto-Trigger Handlers ---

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
          ? "Auto-Trigger ativado (monitorização leve a cada 3s)."
          : "Auto-Trigger desativado (0% CPU em standby)."
      );
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Erro ao alterar Auto-Trigger."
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
      onNotify("success", `Auto-Trigger configurado para '${trimmed}'.`);
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Erro ao adicionar Auto-Trigger."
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
        typeof err === "string"
          ? err
          : "Não foi possível abrir o seletor de ficheiros."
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
        typeof err === "string" ? err : "Erro ao atualizar Auto-Trigger."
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
        typeof err === "string" ? err : "Erro ao remover Auto-Trigger."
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
        <h1 className="text-xl font-semibold tracking-tight text-zinc-100">
          Game / Focus Mode
        </h1>
        <p className="text-[13px] text-zinc-400 mt-1">
          Prioriza o PC para gaming sem tocar em processos de jogos nem
          anti-cheats — combinando suspensão,{" "}
          <span className="text-cyan-300">EcoQoS (E-Cores)</span> e boosts
          dinâmicos do Windows 100% reversíveis.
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
                    ? "Game / Focus Mode Ativo"
                    : "Game / Focus Mode em Espera"}
                </h2>
                {status?.active && (
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10.5px] font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-500/25">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    {status.suspendedPidCount} congelados • {status.ecoPidCount}{" "}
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
                    ? `Disparado automaticamente por ${triggerStatus.activeTrigger}. Tudo será revertido assim que fechar.`
                    : "Apps de background otimizadas e boosts dinâmicos ativos. Clica para restaurar tudo."
                  : `${enabledCount} alvo(s) configurados • ${activeTriggerCount} Auto-Trigger(s) prontos.`}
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
              {status?.active ? "Desativar e Restaurar" : "Ativar Focus Mode"}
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
                Serviços pausados: {boostStatus.pausedServices.join(", ")}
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
              <h3 className="text-[13px] font-semibold text-zinc-100">
                Boosts Dinâmicos em Jogo (Revertem automaticamente ao sair)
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
                  title: "Timer Resolution 0.5 ms",
                  desc: "Estabiliza frametimes via NtSetTimerResolution só em jogo.",
                },
                {
                  key: "autoPowerPlan" as const,
                  title: "Auto Ultimate Performance",
                  desc: "Muda o plano de energia em jogo e restaura o anterior ao sair.",
                },
                {
                  key: "autoTrimRam" as const,
                  title: "Limpar RAM ao Ativar",
                  desc: "EmptyWorkingSet seguro em apps de background (salta jogos).",
                },
                {
                  key: "pauseNoisyServices" as const,
                  title: "Pausar WSearch e SysMain",
                  desc: "Para indexação de disco durante o jogo e reinicia ao sair.",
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
            Fechar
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
            Alvos ({enabledCount}/{targets.length})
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
            Em Execução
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
              placeholder="Adicionar alvo (ex: obs64.exe)"
              className="w-52 px-3 py-1.5 rounded-lg bg-white/[0.04] border border-white/[0.08] text-[12px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500/50"
            />
            <button
              type="submit"
              disabled={addingCustom || !customExe.trim()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium bg-white/[0.07] hover:bg-white/[0.12] text-zinc-100 border border-white/[0.08] transition-colors cursor-pointer disabled:opacity-40"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Adicionar</span>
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
              <span>Procurar .exe</span>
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
                placeholder="ex: eldenring.exe"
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
                placeholder="Filtrar processo..."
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
              <span>Atualizar</span>
            </button>
          </div>
        )}
      </div>

      {/* Tab 1: Configured Targets with Suspend vs EcoQoS selector */}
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
                            : `Suspenso ×${managedEntry.pidCount}`}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] font-mono text-zinc-500">
                      {target.exeName}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {/* Action Mode Toggle: Congelar vs EcoQoS (E-Cores) */}
                  <div
                    className="inline-flex rounded-lg bg-white/[0.03] border border-white/[0.07] p-0.5"
                    title="Congelar: suspende completamente (0% CPU). EcoQoS: empurra para E-Cores sem cortar áudio/chamadas."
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
                      <span>Congelar</span>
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
                    title="Remover da lista"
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
                  Deteção Automática por Executável (.exe)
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
                Quando um destes jogos arranca, o ZeroNoise ativa o Focus Mode e
                os boosts sem nunca abrir handles sobre o processo do jogo.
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
                Ainda não tens nenhum executável configurado. Usa{" "}
                <strong className="text-zinc-300">Procurar .exe</strong> para
                escolher um jogo ou aplicação.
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
                              Em execução • Ativo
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
                      title="Remover Auto-Trigger"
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
              A listar processos em execução...
            </div>
          ) : filteredRunning.length === 0 ? (
            <div className="p-8 text-center text-[12.5px] text-zinc-500">
              Nenhum processo encontrado.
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
                        Ativo no Focus
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-zinc-500 font-mono">
                    {proc.memoryMb.toFixed(1)} MB RAM
                  </p>
                </div>

                <div className="shrink-0 flex items-center gap-1.5">
                  {proc.isProtected ? (
                    <span
                      title={
                        proc.protectionReason ?? "Protegido pelo Safety Lock"
                      }
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-900 border border-white/[0.06] text-[11px] text-zinc-500"
                    >
                      <Lock className="w-3 h-3 text-emerald-500/70" />
                      <span>{proc.protectionReason ?? "Protegido"}</span>
                    </span>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => handleAddAutoTrigger(proc.exeName)}
                        title="Usar este processo como Auto-Trigger do Focus Mode"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/[0.03] hover:bg-cyan-500/15 hover:text-cyan-300 hover:border-cyan-500/30 border border-white/[0.06] text-[11px] text-zinc-400 transition-colors cursor-pointer"
                      >
                        <Zap className="w-3 h-3" />
                        <span>Trigger</span>
                      </button>

                      {proc.inTargets ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-[11px] text-emerald-300">
                          <Check className="w-3 h-3" />
                          <span>Alvo</span>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleAddTarget(proc.exeName)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.05] hover:bg-emerald-500/15 hover:text-emerald-300 hover:border-emerald-500/30 border border-white/[0.08] text-[11.5px] text-zinc-300 transition-colors cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Alvo</span>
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
            Garantia Anti-Cheat &amp; Safety Lock:
          </strong>{" "}
          O ZeroNoise <strong>nunca abre handles</strong> para o processo do
          jogo nem para sistemas anti-cheat (Vanguard, EAC, BattlEye, FACEIT,
          Ricochet, EA AntiCheat), nem altera <code>bcdedit</code> ou segurança
          do kernel. Todos os processos e boosts são revertidos automaticamente
          ao desativar ou encerrar a app.
        </p>
      </div>
    </section>
  );
}
