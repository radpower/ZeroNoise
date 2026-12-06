import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  AlertTriangle,
  Clock,
  Cpu,
  ExternalLink,
  Flame,
  Gamepad2,
  Loader2,
  MemoryStick,
  Sparkles,
  Thermometer,
  Volume2,
  Wifi,
  X,
} from "lucide-react";
import { ZeroNoiseLogo } from "./components/ZeroNoiseLogo";
import type {
  AudioDeviceInfo,
  FocusModeStatus,
  FocusToggleResult,
  GuardSettings,
  MetricsDelta,
  OverlaySettings,
  ProfilesStateSnapshot,
  RamTrimResult,
  SystemSnapshot,
} from "./types/system";

const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

const DEFAULT_OVERLAY: OverlaySettings = {
  showCpu: true,
  showRam: true,
  showGpu: true,
  showClock: false,
  compactMode: false,
  opacity: 95,
  position: "top-center",
};

const DEFAULT_GUARD: GuardSettings = {
  autoRamTrimEnabled: false,
  autoRamTrimMinFreeGb: 2.0,
  gpuTempAlertEnabled: true,
  gpuTempThresholdC: 83,
};

export function OverlayApp() {
  const [metrics, setMetrics] = useState<SystemSnapshot | null>(null);
  const [focus, setFocus] = useState<FocusModeStatus | null>(null);
  const [overlayCfg, setOverlayCfg] = useState<OverlaySettings>(DEFAULT_OVERLAY);
  const [guardCfg, setGuardCfg] = useState<GuardSettings>(DEFAULT_GUARD);
  const [clockText, setClockText] = useState("");
  const [togglingFocus, setTogglingFocus] = useState(false);
  const [trimming, setTrimming] = useState(false);
  const [switchingAudio, setSwitchingAudio] = useState(false);
  const [flashMsg, setFlashMsg] = useState<string | null>(null);
  const [livePingMs, setLivePingMs] = useState<number | null>(null);

  useEffect(() => {
    if (!overlayCfg.showPing) {
      setLivePingMs(null);
      return;
    }
    if (!isTauriRuntime()) {
      setLivePingMs(18);
      return;
    }
    let active = true;
    const pollPing = () => {
      invoke<number | null>("quick_ping_ms")
        .then((ms) => {
          if (active) setLivePingMs(ms);
        })
        .catch(() => {});
    };
    pollPing();
    const id = window.setInterval(pollPing, 4000);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, [overlayCfg.showPing]);

  useEffect(() => {
    document.documentElement.classList.add("overlay-mode");

    const updateClock = () => {
      const d = new Date();
      setClockText(
        d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
      );
    };
    updateClock();
    const clockTimer = window.setInterval(updateClock, 15000);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isTauriRuntime()) {
        invoke("hide_mini_overlay").catch(() => {});
      }
    };
    window.addEventListener("keydown", onKeyDown);

    if (!isTauriRuntime()) {
      setMetrics({
        cpuPercent: 14.5,
        ramUsedGb: 5.8,
        ramFreeGb: 26.2,
        ramTotalGb: 32.0,
        ramPercent: 18.1,
        processCount: 164,
        cpuCores: 16,
        gpu: {
          name: "NVIDIA GeForce RTX 4070",
          usagePercent: 16,
          tempCelsius: 45,
          vramUsedGb: 2.1,
          vramTotalGb: 12.0,
        },
      });
      setFocus({
        active: false,
        targets: [],
        suspendedPidCount: 0,
        ecoPidCount: 0,
        suspendedApps: [],
      });
      return () => {
        window.clearInterval(clockTimer);
        window.removeEventListener("keydown", onKeyDown);
      };
    }

    let mounted = true;
    const unlisteners: Array<() => void> = [];

    const init = async () => {
      try {
        const [snap, focusStat, profs] = await Promise.all([
          invoke<SystemSnapshot>("get_system_snapshot"),
          invoke<FocusModeStatus>("get_focus_status"),
          invoke<ProfilesStateSnapshot>("get_profiles_state"),
        ]);
        if (mounted) {
          setMetrics(snap);
          setFocus(focusStat);
          if (profs?.preferences?.overlay) setOverlayCfg(profs.preferences.overlay);
          if (profs?.preferences?.guard) setGuardCfg(profs.preferences.guard);
          const th = profs?.preferences?.accentTheme ?? "emerald";
          if (th === "emerald") delete document.documentElement.dataset.theme;
          else document.documentElement.dataset.theme = th;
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

      const u3 = await listen<ProfilesStateSnapshot>(
        "profiles-changed",
        (event) => {
          if (!mounted) return;
          if (event.payload?.preferences?.overlay) {
            setOverlayCfg(event.payload.preferences.overlay);
          }
          if (event.payload?.preferences?.guard) {
            setGuardCfg(event.payload.preferences.guard);
          }
          const th = event.payload?.preferences?.accentTheme ?? "emerald";
          if (th === "emerald") delete document.documentElement.dataset.theme;
          else document.documentElement.dataset.theme = th;
        }
      );

      unlisteners.push(u1, u2, u3);
    };

    init();

    return () => {
      mounted = false;
      window.clearInterval(clockTimer);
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
      const res = await invoke<FocusToggleResult>("toggle_focus_mode", {
        enable: !focus?.active,
      });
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

  const handleCycleAudio = async () => {
    if (!isTauriRuntime() || switchingAudio) return;
    setSwitchingAudio(true);
    try {
      const devices = await invoke<AudioDeviceInfo[]>("list_audio_devices");
      if (devices.length < 2) {
        showFlash("1 audio device");
        return;
      }
      const curIdx = devices.findIndex((d) => d.isDefault);
      const nextDev = devices[(curIdx + 1) % devices.length];
      await invoke("set_default_audio_device", { deviceId: nextDev.id });
      const shortName = nextDev.name.split("(")[0].trim().slice(0, 14);
      showFlash(shortName || "Audio switched");
    } catch {
      showFlash("Audio err");
    } finally {
      setSwitchingAudio(false);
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
  const gpuHot =
    guardCfg.gpuTempAlertEnabled &&
    gpu?.tempCelsius !== null &&
    gpu?.tempCelsius !== undefined &&
    gpu.tempCelsius >= guardCfg.gpuTempThresholdC;
  const alpha = Math.min(Math.max(overlayCfg.opacity, 60), 100) / 100;

  return (
    <div className="h-screen w-screen bg-transparent select-none overflow-hidden">
      <div
        data-tauri-drag-region
        style={{ backgroundColor: `rgba(11, 11, 15, ${alpha})` }}
        className={`w-full h-full rounded-[16px] border px-3 flex items-center justify-between gap-2 ${
          gpuHot ? "border-rose-500/60" : "border-white/[0.15]"
        }`}
      >
        {/* Brand Drag Anchor */}
        <div
          data-tauri-drag-region
          className="flex items-center gap-2 shrink-0 cursor-grab active:cursor-grabbing"
          title="Drag Mini Game Bar (Ctrl+Alt+G to toggle)"
        >
          <ZeroNoiseLogo size={overlayCfg.compactMode ? 18 : 22} />
          {!overlayCfg.compactMode && (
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
                className="text-[8.5px] font-mono text-zinc-500 uppercase tracking-wider"
              >
                {flashMsg ?? (gpuHot ? "GPU HOT!" : "Game Bar")}
              </span>
            </div>
          )}
        </div>

        {/* Live Telemetry Strip */}
        <div
          data-tauri-drag-region
          className="flex items-center gap-2 px-2.5 py-1 rounded-xl bg-white/[0.035] border border-white/[0.07] font-mono text-[11px] tabular-nums"
        >
          {overlayCfg.showCpu && (
            <div className="flex items-center gap-1 text-zinc-200" title="CPU">
              <Cpu className="w-3 h-3 text-emerald-400" />
              <span>{metrics ? `${metrics.cpuPercent.toFixed(0)}%` : "—"}</span>
            </div>
          )}

          {overlayCfg.showCpuTemp &&
            metrics?.cpuTempCelsius !== null &&
            metrics?.cpuTempCelsius !== undefined && (
              <div
                className={`flex items-center gap-1 ${
                  metrics.cpuTempCelsius >= 85
                    ? "text-rose-400"
                    : "text-amber-300"
                }`}
                title="CPU Temperature"
              >
                <Thermometer className="w-3 h-3" />
                <span>{metrics.cpuTempCelsius}°C</span>
              </div>
            )}

          {overlayCfg.showPing && (
            <div
              className={`flex items-center gap-1 ${
                livePingMs !== null && livePingMs > 90
                  ? "text-amber-300"
                  : "text-cyan-300"
              }`}
              title="Live Ping (1.1.1.1)"
            >
              <Wifi className="w-3 h-3" />
              <span>{livePingMs !== null ? `${livePingMs}ms` : "—"}</span>
            </div>
          )}

          {overlayCfg.showRam && (
            <div className="flex items-center gap-1 text-zinc-200" title="RAM">
              <MemoryStick className="w-3 h-3 text-cyan-400" />
              <span>{metrics ? `${metrics.ramUsedGb.toFixed(1)}G` : "—"}</span>
            </div>
          )}

          {overlayCfg.showGpu &&
            gpu &&
            (gpu.usagePercent !== null || gpu.tempCelsius !== null) && (
              <div
                className={`flex items-center gap-1 ${
                  gpuHot ? "text-rose-300 font-semibold" : "text-zinc-200"
                }`}
                title={gpu.name}
              >
                {gpuHot ? (
                  <AlertTriangle className="w-3 h-3 text-rose-400 animate-pulse" />
                ) : (
                  <Flame className="w-3 h-3 text-amber-400" />
                )}
                <span>
                  {gpu.usagePercent !== null ? `${gpu.usagePercent}%` : ""}
                  {gpu.usagePercent !== null && gpu.tempCelsius !== null
                    ? "·"
                    : ""}
                  {gpu.tempCelsius !== null ? `${gpu.tempCelsius}°` : ""}
                </span>
              </div>
            )}

          {overlayCfg.showClock && (
            <div className="flex items-center gap-1 text-zinc-400" title="Time">
              <Clock className="w-3 h-3 text-zinc-500" />
              <span>{clockText}</span>
            </div>
          )}
        </div>

        {/* Quick Controls */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleToggleFocus}
            disabled={togglingFocus}
            title="Toggle Focus Mode (Ctrl+Alt+F)"
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold border transition-all cursor-pointer disabled:opacity-60 ${
              focus?.active
                ? "bg-emerald-500/20 border-emerald-400/40 text-emerald-300"
                : "bg-white/[0.05] hover:bg-white/[0.1] border-white/[0.09] text-zinc-200"
            }`}
          >
            {togglingFocus ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <Gamepad2 className="w-3 h-3" />
            )}
            {!overlayCfg.compactMode && (
              <span>{focus?.active ? "ON" : "Focus"}</span>
            )}
          </button>

          {!overlayCfg.compactMode && (
            <>
              <button
                type="button"
                onClick={handleTrimRam}
                disabled={trimming}
                title="Trim Standby RAM"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium bg-cyan-500/12 hover:bg-cyan-500/22 text-cyan-300 border border-cyan-500/25 transition-all cursor-pointer disabled:opacity-60"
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
                onClick={handleCycleAudio}
                disabled={switchingAudio}
                title="Switch Audio Output (Headset / Speakers)"
                className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] text-zinc-300 border border-white/[0.07] transition-colors cursor-pointer disabled:opacity-60"
              >
                <Volume2 className="w-3 h-3" />
              </button>
            </>
          )}

          <button
            type="button"
            onClick={handleOpenMain}
            title="Open Full Window"
            className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] text-zinc-400 hover:text-zinc-100 border border-white/[0.07] transition-colors cursor-pointer"
          >
            <ExternalLink className="w-3 h-3" />
          </button>

          <button
            type="button"
            onClick={handleClose}
            title="Hide Game Bar (Esc / Ctrl+Alt+G)"
            className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-rose-500/20 text-zinc-400 hover:text-rose-300 border border-white/[0.07] transition-colors cursor-pointer"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      </div>
    </div>
  );
}
