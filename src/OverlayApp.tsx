import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  Cpu,
  ExternalLink,
  Flame,
  Gamepad2,
  Loader2,
  MemoryStick,
  Sparkles,
  X,
} from "lucide-react";
import { ZeroNoiseLogo } from "./components/ZeroNoiseLogo";
import type {
  FocusModeStatus,
  FocusToggleResult,
  MetricsDelta,
  RamTrimResult,
  SystemSnapshot,
} from "./types/system";

const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export function OverlayApp() {
  const [metrics, setMetrics] = useState<SystemSnapshot | null>(null);
  const [focus, setFocus] = useState<FocusModeStatus | null>(null);
  const [togglingFocus, setTogglingFocus] = useState(false);
  const [trimming, setTrimming] = useState(false);
  const [flashMsg, setFlashMsg] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.style.background = "transparent";
    document.body.style.background = "transparent";

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isTauriRuntime()) {
        invoke("hide_mini_overlay").catch(() => {});
      }
    };
    window.addEventListener("keydown", onKeyDown);

    if (!isTauriRuntime()) {
      setMetrics({
        cpuPercent: 14.5,
        ramUsedGb: 8.2,
        ramFreeGb: 23.8,
        ramTotalGb: 32.0,
        ramPercent: 25.6,
        processCount: 164,
        cpuCores: 16,
        gpu: {
          name: "NVIDIA GeForce RTX 4070",
          usagePercent: 42,
          tempCelsius: 58,
          vramUsedGb: 4.1,
          vramTotalGb: 12.0,
        },
      });
      setFocus({
        active: true,
        targets: [],
        suspendedPidCount: 14,
        ecoPidCount: 5,
        suspendedApps: [],
      });
      return () => window.removeEventListener("keydown", onKeyDown);
    }

    let mounted = true;
    const unlisteners: Array<() => void> = [];

    const init = async () => {
      try {
        const [snap, focusStat] = await Promise.all([
          invoke<SystemSnapshot>("get_system_snapshot"),
          invoke<FocusModeStatus>("get_focus_status"),
        ]);
        if (mounted) {
          setMetrics(snap);
          setFocus(focusStat);
        }
      } catch {
        // ignore
      }

      const u1 = await listen<MetricsDelta>("metrics-delta", (event) => {
        if (!mounted) return;
        const d = event.payload;
        setMetrics((prev) => ({
          cpuPercent: d.cpuPercent ?? prev?.cpuPercent ?? 0,
          ramUsedGb: d.ramUsedGb ?? prev?.ramUsedGb ?? 0,
          ramFreeGb: d.ramFreeGb ?? prev?.ramFreeGb ?? 0,
          ramTotalGb: d.ramTotalGb ?? prev?.ramTotalGb ?? 0,
          ramPercent: d.ramPercent ?? prev?.ramPercent ?? 0,
          processCount: d.processCount ?? prev?.processCount ?? 0,
          cpuCores: d.cpuCores ?? prev?.cpuCores ?? 0,
          gpu: d.gpu !== undefined ? d.gpu : prev?.gpu ?? null,
        }));
      });

      const u2 = await listen<FocusModeStatus>(
        "focus-status-changed",
        (event) => {
          if (mounted) setFocus(event.payload);
        }
      );

      unlisteners.push(u1, u2);
    };

    init();

    return () => {
      mounted = false;
      window.removeEventListener("keydown", onKeyDown);
      unlisteners.forEach((fn) => fn());
    };
  }, []);

  const showFlash = (text: string) => {
    setFlashMsg(text);
    window.setTimeout(() => setFlashMsg(null), 2400);
  };

  const handleToggleFocus = async () => {
    if (!isTauriRuntime() || togglingFocus) return;
    setTogglingFocus(true);
    try {
      const res = await invoke<FocusToggleResult>("toggle_focus_mode");
      setFocus(res.status);
      showFlash(res.active ? "Focus ON" : "Focus OFF");
    } finally {
      setTogglingFocus(false);
    }
  };

  const handleTrimRam = async () => {
    if (!isTauriRuntime() || trimming) return;
    setTrimming(true);
    try {
      const res = await invoke<RamTrimResult>("trim_standby_ram");
      showFlash(`-${res.freedMb.toFixed(0)} MB RAM`);
    } finally {
      setTrimming(false);
    }
  };

  const handleOpenMain = async () => {
    if (!isTauriRuntime()) return;
    await invoke("open_main_window");
  };

  const handleClose = async () => {
    if (!isTauriRuntime()) return;
    await invoke("hide_mini_overlay");
  };

  const gpu = metrics?.gpu ?? null;

  return (
    <div className="h-screen w-screen flex items-center justify-center p-1.5 bg-transparent select-none overflow-hidden">
      <div
        data-tauri-drag-region
        className="w-full h-full rounded-2xl bg-[#09090B]/92 backdrop-blur-xl border border-white/[0.12] shadow-[0_12px_40px_rgba(0,0,0,0.85)] px-3.5 flex items-center justify-between gap-3"
      >
        {/* Brand Drag Anchor */}
        <div
          data-tauri-drag-region
          className="flex items-center gap-2 shrink-0 cursor-grab active:cursor-grabbing"
          title="Drag Mini Game Bar (Ctrl+Alt+G to toggle)"
        >
          <ZeroNoiseLogo size={24} />
          <div data-tauri-drag-region className="leading-none">
            <span
              data-tauri-drag-region
              className="text-[12px] font-bold tracking-tight text-zinc-100 block"
              style={{ fontFamily: "var(--font-display)" }}
            >
              ZeroNoise
            </span>
            <span
              data-tauri-drag-region
              className="text-[9px] font-mono text-zinc-500 uppercase tracking-wider"
            >
              {flashMsg ?? "Game Bar"}
            </span>
          </div>
        </div>

        {/* Live Telemetry Pill Strip */}
        <div
          data-tauri-drag-region
          className="flex items-center gap-3 px-3 py-1.5 rounded-xl bg-white/[0.03] border border-white/[0.06] font-mono text-[11.5px] tabular-nums"
        >
          <div className="flex items-center gap-1.5 text-zinc-200" title="CPU Usage">
            <Cpu className="w-3.5 h-3.5 text-emerald-400" />
            <span>
              {metrics ? `${metrics.cpuPercent.toFixed(0)}%` : "—"}
            </span>
          </div>

          <div className="w-px h-3.5 bg-white/[0.08]" />

          <div className="flex items-center gap-1.5 text-zinc-200" title="RAM Used">
            <MemoryStick className="w-3.5 h-3.5 text-cyan-400" />
            <span>
              {metrics ? `${metrics.ramUsedGb.toFixed(1)}G` : "—"}
            </span>
          </div>

          {gpu && (gpu.usagePercent !== null || gpu.tempCelsius !== null) && (
            <>
              <div className="w-px h-3.5 bg-white/[0.08]" />
              <div
                className="flex items-center gap-1.5 text-zinc-200"
                title={gpu.name}
              >
                <Flame className="w-3.5 h-3.5 text-amber-400" />
                <span>
                  {gpu.usagePercent !== null ? `${gpu.usagePercent}%` : ""}
                  {gpu.usagePercent !== null && gpu.tempCelsius !== null
                    ? " · "
                    : ""}
                  {gpu.tempCelsius !== null ? `${gpu.tempCelsius}°C` : ""}
                </span>
              </div>
            </>
          )}
        </div>

        {/* Quick 1-Click Gaming Controls */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleToggleFocus}
            disabled={togglingFocus}
            title="Toggle Game / Focus Mode (Ctrl+Alt+F)"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-all cursor-pointer disabled:opacity-60 ${
              focus?.active
                ? "bg-emerald-500/20 border-emerald-400/40 text-emerald-300 shadow-[0_0_12px_rgba(16,185,129,0.2)]"
                : "bg-white/[0.05] hover:bg-white/[0.1] border-white/[0.08] text-zinc-300"
            }`}
          >
            {togglingFocus ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <Gamepad2 className="w-3.5 h-3.5" />
            )}
            <span>{focus?.active ? "Focus ON" : "Focus"}</span>
          </button>

          <button
            type="button"
            onClick={handleTrimRam}
            disabled={trimming}
            title="Trim Standby RAM"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-cyan-500/12 hover:bg-cyan-500/22 text-cyan-300 border border-cyan-500/25 transition-all cursor-pointer disabled:opacity-60"
          >
            {trimming ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <Sparkles className="w-3 h-3" />
            )}
            <span>RAM</span>
          </button>

          <button
            type="button"
            onClick={handleOpenMain}
            title="Open Full ZeroNoise Window"
            className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] text-zinc-400 hover:text-zinc-100 border border-white/[0.07] transition-colors cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={handleClose}
            title="Hide Mini Game Bar (Esc / Ctrl+Alt+G)"
            className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-rose-500/20 text-zinc-400 hover:text-rose-300 border border-white/[0.07] transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
