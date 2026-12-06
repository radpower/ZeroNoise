import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Crosshair, LayoutGrid } from "lucide-react";
import { CrosshairStudioPanel } from "./CrosshairStudioPanel";
import { GameBarStudioPanel } from "./GameBarStudioPanel";
import type {
  AppPreferences,
  MonitorTargetInfo,
  ProfilesStateSnapshot,
} from "../types/system";

export type OverlaysSubTab = "gamebar" | "crosshair";

interface OverlaysViewProps {
  profilesState: ProfilesStateSnapshot | null;
  initialSubTab?: OverlaysSubTab;
  onStateChange: (snapshot: ProfilesStateSnapshot) => void;
  onNotify: (kind: "success" | "info" | "error", text: string) => void;
}

const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export function OverlaysView({
  profilesState,
  initialSubTab = "gamebar",
  onStateChange,
  onNotify,
}: OverlaysViewProps) {
  const [subTab, setSubTab] = useState<OverlaysSubTab>(initialSubTab);
  const [monitors, setMonitors] = useState<MonitorTargetInfo[]>([]);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let active = true;
    invoke<MonitorTargetInfo[]>("list_monitor_targets")
      .then((list) => {
        if (active) setMonitors(list);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const prefs = profilesState?.preferences;

  const handleUpdatePrefs = async (
    patch: Partial<AppPreferences>,
    silent = false
  ) => {
    if (!isTauriRuntime() || !prefs) return;
    try {
      const snap = await invoke<ProfilesStateSnapshot>(
        "update_app_preferences",
        { preferences: { ...prefs, ...patch } }
      );
      onStateChange(snap);
      if (!silent) {
        onNotify("success", "Overlay settings saved.");
      }
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Failed to save overlay settings."
      );
    }
  };

  return (
    <section
      key="overlays"
      className="animate-view-enter max-w-4xl mx-auto space-y-6 pb-8"
    >
      {/* Unified Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight text-zinc-100">
            Overlays Studio
          </h1>
          <p className="text-[13px] text-zinc-400 mt-0.5">
            100% anti-cheat safe floating HUDs — Mini Game Bar, Custom Crosshair
            &amp; live thermal/RAM guards.
          </p>
        </div>

        <div className="inline-flex p-1 rounded-xl bg-white/[0.03] border border-white/[0.06]">
          <button
            type="button"
            onClick={() => setSubTab("gamebar")}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[12px] font-medium transition-colors cursor-pointer ${
              subTab === "gamebar"
                ? "bg-white/[0.09] text-zinc-100"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span>Mini Game Bar</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab("crosshair")}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[12px] font-medium transition-colors cursor-pointer ${
              subTab === "crosshair"
                ? "bg-white/[0.09] text-zinc-100"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Crosshair className="w-3.5 h-3.5" />
            <span>Crosshair Studio</span>
          </button>
        </div>
      </div>

      {/* Tab 1: Mini Game Bar Studio + Live Guards */}
      {subTab === "gamebar" && prefs && (
        <div key="gamebar" className="space-y-5 animate-view-enter">
          <GameBarStudioPanel
            overlay={prefs.overlay}
            guard={prefs.guard}
            monitors={monitors}
            onChange={(nextOverlay, silent) =>
              handleUpdatePrefs({ overlay: nextOverlay }, silent)
            }
          />

          {/* Auto-RAM Guard & GPU Thermal Alert */}
          <div className="glass-panel rounded-2xl divide-y divide-white/[0.05] overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
              <div>
                <div className="text-[13.5px] font-medium text-zinc-100">
                  Auto-RAM Guard (Automatic Standby Trim)
                </div>
                <p className="text-[12px] text-zinc-400 mt-0.5">
                  Automatically trims standby RAM when free memory drops below
                  your threshold (60s cooldown).
                </p>
              </div>
              <div className="flex items-center gap-3">
                <select
                  value={prefs.guard.autoRamTrimMinFreeGb}
                  onChange={(e) =>
                    handleUpdatePrefs({
                      guard: {
                        ...prefs.guard,
                        autoRamTrimMinFreeGb: Number(e.target.value),
                      },
                    })
                  }
                  className="px-2.5 py-1 rounded-lg bg-zinc-950 border border-white/[0.09] text-[12px] font-mono text-zinc-200 cursor-pointer"
                >
                  {[1.5, 2.0, 3.0, 4.0].map((gb) => (
                    <option key={gb} value={gb}>
                      &lt; {gb.toFixed(1)} GB
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  role="switch"
                  aria-checked={prefs.guard.autoRamTrimEnabled}
                  onClick={() =>
                    handleUpdatePrefs({
                      guard: {
                        ...prefs.guard,
                        autoRamTrimEnabled: !prefs.guard.autoRamTrimEnabled,
                      },
                    })
                  }
                  className={`relative inline-flex h-5.5 w-10 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                    prefs.guard.autoRamTrimEnabled
                      ? "bg-emerald-500 border-emerald-400"
                      : "bg-zinc-800 border-white/10"
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                      prefs.guard.autoRamTrimEnabled
                        ? "translate-x-5"
                        : "translate-x-0.5"
                    }`}
                  />
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
              <div>
                <div className="text-[13.5px] font-medium text-zinc-100">
                  GPU Thermal Alert (Core &amp; Hotspot)
                </div>
                <p className="text-[12px] text-zinc-400 mt-0.5">
                  Highlights GPU telemetry in crimson when Core hits threshold
                  or Hotspot exceeds threshold + 15°C.
                </p>
              </div>
              <div className="flex items-center gap-3">
                <select
                  value={prefs.guard.gpuTempThresholdC}
                  onChange={(e) =>
                    handleUpdatePrefs({
                      guard: {
                        ...prefs.guard,
                        gpuTempThresholdC: Number(e.target.value),
                      },
                    })
                  }
                  className="px-2.5 py-1 rounded-lg bg-zinc-950 border border-white/[0.09] text-[12px] font-mono text-zinc-200 cursor-pointer"
                >
                  {[75, 80, 83, 86, 90].map((deg) => (
                    <option key={deg} value={deg}>
                      ≥ {deg}°C
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  role="switch"
                  aria-checked={prefs.guard.gpuTempAlertEnabled}
                  onClick={() =>
                    handleUpdatePrefs({
                      guard: {
                        ...prefs.guard,
                        gpuTempAlertEnabled: !prefs.guard.gpuTempAlertEnabled,
                      },
                    })
                  }
                  className={`relative inline-flex h-5.5 w-10 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                    prefs.guard.gpuTempAlertEnabled
                      ? "bg-emerald-500 border-emerald-400"
                      : "bg-zinc-800 border-white/10"
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                      prefs.guard.gpuTempAlertEnabled
                        ? "translate-x-5"
                        : "translate-x-0.5"
                    }`}
                  />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: Crosshair Overlay Studio */}
      {subTab === "crosshair" && (
        <div key="crosshair" className="animate-view-enter">
          <CrosshairStudioPanel
            crosshair={prefs?.crosshair}
            onProfilesStateChange={onStateChange}
            onNotify={onNotify}
          />
        </div>
      )}
    </section>
  );
}
