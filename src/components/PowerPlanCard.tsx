import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  CheckCircle2,
  Cpu,
  Flame,
  Leaf,
  Loader2,
  RefreshCw,
  Sparkles,
  Zap,
} from "lucide-react";
import type { PowerManagerState } from "../types/system";

interface PowerPlanCardProps {
  previewMode?: boolean;
  onNotify: (kind: "success" | "info" | "error", text: string) => void;
}

const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

const PREVIEW_POWER: PowerManagerState = {
  plans: [
    {
      guid: "381b4222-f694-41f0-9685-ff5bb260df2e",
      name: "Balanced",
      active: false,
      kind: "balanced",
    },
    {
      guid: "8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c",
      name: "High Performance",
      active: false,
      kind: "high",
    },
    {
      guid: "e9a42b02-d5df-448d-aa00-03f14749eb61",
      name: "Ultimate Performance",
      active: true,
      kind: "ultimate",
    },
  ],
  activeGuid: "e9a42b02-d5df-448d-aa00-03f14749eb61",
  hasUltimatePlan: true,
  cpuMinAcPercent: 100,
  cpuMaxAcPercent: 100,
  cpuProfile: "max_performance",
};

export function PowerPlanCard({ previewMode, onNotify }: PowerPlanCardProps) {
  const [state, setState] = useState<PowerManagerState | null>(
    previewMode ? PREVIEW_POWER : null
  );
  const [loading, setLoading] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const loadState = useCallback(async () => {
    if (!isTauriRuntime()) {
      setState(PREVIEW_POWER);
      return;
    }
    setLoading(true);
    try {
      const res = await invoke<PowerManagerState>("get_power_manager_state");
      setState(res);
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Could not read Windows power plans."
      );
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  const hasLoadedRef = useRef(false);

  useEffect(() => {
    if (!hasLoadedRef.current) {
      hasLoadedRef.current = true;
      loadState();
    }
  }, [loadState]);

  const handleSelectPlan = async (guid: string, name: string) => {
    if (!isTauriRuntime()) return;
    setBusyAction(guid);
    try {
      const updated = await invoke<PowerManagerState>("set_active_power_plan", {
        guid,
      });
      setState(updated);
      onNotify("success", `Switched active Windows power plan to ${name}.`);
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Failed to switch power plan."
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleUnlockUltimate = async () => {
    if (!isTauriRuntime()) return;
    setBusyAction("unlock");
    try {
      const updated = await invoke<PowerManagerState>(
        "unlock_ultimate_performance"
      );
      setState(updated);
      onNotify("success", "Ultimate Performance power plan unlocked & active!");
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string"
          ? err
          : "Could not unlock Ultimate Performance."
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleCpuProfile = async (
    mode: "silent" | "balanced" | "max_performance"
  ) => {
    if (!isTauriRuntime()) return;
    setBusyAction(mode);
    try {
      const updated = await invoke<PowerManagerState>("set_cpu_power_profile", {
        mode,
      });
      setState(updated);
      const label =
        mode === "silent"
          ? "Silent / Cool (5–80% CPU)"
          : mode === "balanced"
          ? "Balanced Boost (5–100% CPU)"
          : "Max Gaming Performance (100% CPU)";
      onNotify("success", `Applied CPU state: ${label}.`);
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Failed to update CPU power state."
      );
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="glass-panel rounded-2xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Zap className="w-4 h-4 text-emerald-400" />
          <div>
            <h2 className="text-[14px] font-semibold text-zinc-100">
              Power Plans &amp; CPU Boost Manager
            </h2>
            <p className="text-[11.5px] text-zinc-400">
              Switch native Windows power schemes (`powercfg`) or toggle between
              Silent Desktop and 100% Max Gaming CPU clocks.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {state && !state.hasUltimatePlan && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={handleUnlockUltimate}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 cursor-pointer disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Unlock Ultimate Plan</span>
            </button>
          )}
          <button
            type="button"
            onClick={loadState}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[12px] bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.07] text-zinc-300 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* Windows Power Plans */}
      {state && state.plans.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {state.plans.map((plan) => (
            <button
              key={plan.guid}
              type="button"
              disabled={busyAction !== null}
              onClick={() => handleSelectPlan(plan.guid, plan.name)}
              className={`rounded-xl p-3 border text-left transition-all cursor-pointer ${
                plan.active
                  ? "bg-emerald-500/12 border-emerald-500/35 text-zinc-100"
                  : "bg-white/[0.02] hover:bg-white/[0.05] border-white/[0.06] text-zinc-300"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12.5px] font-semibold truncate">
                  {plan.name}
                </span>
                {busyAction === plan.guid ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400 shrink-0" />
                ) : plan.active ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                ) : null}
              </div>
              <div className="text-[10.5px] uppercase tracking-wider text-zinc-500 mt-1">
                {plan.active ? "Active Plan" : "Click to activate"}
              </div>
            </button>
          ))}
        </div>
      )}

      {/* CPU Processor State 3-Way Toggle */}
      <div className="rounded-xl p-3.5 bg-white/[0.02] border border-white/[0.06] space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[12.5px] font-medium text-zinc-200">
            <Cpu className="w-3.5 h-3.5 text-cyan-400" />
            <span>Active Plan CPU Clock State (AC Power)</span>
          </div>
          {state && (
            <span className="text-[11px] font-mono text-zinc-400">
              Min {state.cpuMinAcPercent}% · Max {state.cpuMaxAcPercent}%
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {(
            [
              {
                id: "silent" as const,
                title: "Silent / Cool",
                sub: "5% – 80% · Lower fan noise",
                icon: Leaf,
                activeCls:
                  "bg-cyan-500/15 border-cyan-500/35 text-cyan-200",
              },
              {
                id: "balanced" as const,
                title: "Balanced Boost",
                sub: "5% – 100% · Smart scaling",
                icon: Cpu,
                activeCls:
                  "bg-emerald-500/15 border-emerald-500/35 text-emerald-200",
              },
              {
                id: "max_performance" as const,
                title: "Max Gaming",
                sub: "100% – 100% · Zero downclock",
                icon: Flame,
                activeCls:
                  "bg-amber-500/15 border-amber-500/35 text-amber-200",
              },
            ] as const
          ).map((opt) => {
            const Icon = opt.icon;
            const active = state?.cpuProfile === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={busyAction !== null}
                onClick={() => handleCpuProfile(opt.id)}
                className={`rounded-lg px-3 py-2 border text-left transition-colors cursor-pointer ${
                  active
                    ? opt.activeCls
                    : "bg-white/[0.02] hover:bg-white/[0.05] border-white/[0.06] text-zinc-300"
                }`}
              >
                <div className="flex items-center gap-1.5 text-[12px] font-semibold">
                  <Icon className="w-3.5 h-3.5" />
                  <span>{opt.title}</span>
                </div>
                <div className="text-[10.5px] text-zinc-400 mt-0.5">
                  {opt.sub}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
