import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import {
  DEFAULT_OVERLAY_SETTINGS,
  GameBarPill,
  mergeOverlaySettings,
} from "./components/GameBarPill";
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

const DEFAULT_GUARD: GuardSettings = {
  autoRamTrimEnabled: false,
  autoRamTrimMinFreeGb: 2.0,
  gpuTempAlertEnabled: true,
  gpuTempThresholdC: 83,
};

export function OverlayApp() {
  const [metrics, setMetrics] = useState<SystemSnapshot | null>(null);
  const [focus, setFocus] = useState<FocusModeStatus | null>(null);
  const [overlayCfg, setOverlayCfg] = useState<Required<OverlaySettings>>(
    DEFAULT_OVERLAY_SETTINGS
  );
  const [guardCfg, setGuardCfg] = useState<GuardSettings>(DEFAULT_GUARD);
  const [crosshairEnabled, setCrosshairEnabled] = useState(false);
  const [clockText, setClockText] = useState("");
  const [togglingFocus, setTogglingFocus] = useState(false);
  const [trimming, setTrimming] = useState(false);
  const [switchingAudio, setSwitchingAudio] = useState(false);
  const [flashMsg, setFlashMsg] = useState<string | null>(null);
  const [livePingMs, setLivePingMs] = useState<number | null>(null);

  const pillRef = useRef<HTMLDivElement | null>(null);
  const lastSizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });
  const userDraggedRef = useRef<boolean>(false);
  const positionRef = useRef<string>(DEFAULT_OVERLAY_SETTINGS.position);

  // Reset manual drag flag when user explicitly changes snap position or monitor in settings
  useEffect(() => {
    positionRef.current = overlayCfg.position;
    if (overlayCfg.position !== "custom") {
      userDraggedRef.current = false;
    }
  }, [overlayCfg.position, overlayCfg.monitorIndex]);

  // Auto-fit the Tauri overlay window to the EXACT rendered pill dimensions
  // Observed once on mount and debounced (60ms) to avoid mid-game window jitter.
  useEffect(() => {
    if (!isTauriRuntime()) return;
    const el = pillRef.current;
    if (!el) return;

    let rafId: number | null = null;
    let debounceTimer: number | null = null;
    const syncSize = () => {
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(() => {
        if (rafId !== null) cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(() => {
          const rect = el.getBoundingClientRect();
          const w = Math.ceil(rect.width) + 2;
          const h = Math.ceil(rect.height) + 2;
          if (
            w >= 80 &&
            h >= 28 &&
            (Math.abs(w - lastSizeRef.current.w) > 1 ||
              Math.abs(h - lastSizeRef.current.h) > 1)
          ) {
            lastSizeRef.current = { w, h };
            invoke("resize_overlay_window", {
              width: w,
              height: h,
              preservePosition:
                userDraggedRef.current || positionRef.current === "custom",
            }).catch(() => {});
          }
        });
      }, 60);
    };

    syncSize();
    const ro = new ResizeObserver(syncSize);
    ro.observe(el);
    return () => {
      ro.disconnect();
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, []);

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
        cpuTempCelsius: 54,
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
          if (profs?.preferences?.overlay) {
            setOverlayCfg(mergeOverlaySettings(profs.preferences.overlay));
          }
          if (profs?.preferences?.guard) setGuardCfg(profs.preferences.guard);
          setCrosshairEnabled(Boolean(profs?.preferences?.crosshair?.enabled));
          const th = profs?.preferences?.accentTheme ?? "emerald";
          if (th === "emerald") delete document.documentElement.dataset.theme;
          else document.documentElement.dataset.theme = th;
          if (profs?.preferences?.reducedMotion) {
            document.documentElement.dataset.reducedMotion = "true";
          } else {
            delete document.documentElement.dataset.reducedMotion;
          }
        }
      } catch {
        // ignore
      }

      const register = (fn: () => void) => {
        if (!mounted) {
          fn();
          return false;
        }
        unlisteners.push(fn);
        return true;
      };

      const u1 = await listen<MetricsDelta>("metrics-delta", (event) => {
        if (!mounted) return;
        const d = event.payload;
        setMetrics((prev) => ({
          cpuPercent: d.cpuPercent ?? prev?.cpuPercent ?? 0,
          cpuTempCelsius:
            d.cpuTempCelsius !== undefined
              ? d.cpuTempCelsius
              : prev?.cpuTempCelsius ?? null,
          ramUsedGb: d.ramUsedGb ?? prev?.ramUsedGb ?? 0,
          ramFreeGb: d.ramFreeGb ?? prev?.ramFreeGb ?? 0,
          ramTotalGb: d.ramTotalGb ?? prev?.ramTotalGb ?? 0,
          ramPercent: d.ramPercent ?? prev?.ramPercent ?? 0,
          processCount: d.processCount ?? prev?.processCount ?? 0,
          cpuCores: d.cpuCores ?? prev?.cpuCores ?? 0,
          gpu: d.gpu !== undefined ? d.gpu : prev?.gpu ?? null,
        }));
      });
      if (!register(u1)) return;

      const u2 = await listen<FocusModeStatus>(
        "focus-status-changed",
        (event) => {
          if (mounted) setFocus(event.payload);
        }
      );
      if (!register(u2)) return;

      const u3 = await listen<ProfilesStateSnapshot>(
        "profiles-changed",
        (event) => {
          if (!mounted) return;
          if (event.payload?.preferences?.overlay) {
            setOverlayCfg(
              mergeOverlaySettings(event.payload.preferences.overlay)
            );
          }
          if (event.payload?.preferences?.guard) {
            setGuardCfg(event.payload.preferences.guard);
          }
          setCrosshairEnabled(
            Boolean(event.payload?.preferences?.crosshair?.enabled)
          );
          const th = event.payload?.preferences?.accentTheme ?? "emerald";
          if (th === "emerald") delete document.documentElement.dataset.theme;
          else document.documentElement.dataset.theme = th;
          if (event.payload?.preferences?.reducedMotion) {
            document.documentElement.dataset.reducedMotion = "true";
          } else {
            delete document.documentElement.dataset.reducedMotion;
          }
        }
      );
      if (!register(u3)) return;

      const u4 = await getCurrentWebviewWindow().listen<OverlaySettings>(
        "overlay-settings-changed",
        (event) => {
          if (mounted && event.payload) {
            setOverlayCfg(mergeOverlaySettings(event.payload));
          }
        }
      );
      register(u4);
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

  const handleToggleCrosshair = async () => {
    if (!isTauriRuntime()) return;
    try {
      const enabled = await invoke<boolean>("toggle_crosshair_overlay");
      setCrosshairEnabled(enabled);
      showFlash(enabled ? "Crosshair ON" : "Crosshair OFF");
    } catch {
      // ignore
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

  return (
    <div className="w-screen h-screen bg-transparent overflow-hidden flex items-start justify-start p-0 m-0">
      <GameBarPill
        ref={pillRef}
        settings={overlayCfg}
        metrics={metrics}
        focus={focus}
        guard={guardCfg}
        clockText={clockText}
        livePingMs={livePingMs}
        flashMsg={flashMsg}
        crosshairEnabled={crosshairEnabled}
        togglingFocus={togglingFocus}
        trimming={trimming}
        switchingAudio={switchingAudio}
        onToggleFocus={handleToggleFocus}
        onTrimRam={handleTrimRam}
        onCycleAudio={handleCycleAudio}
        onToggleCrosshair={handleToggleCrosshair}
        onOpenMain={handleOpenMain}
        onClose={handleClose}
        onDragStart={() => {
          userDraggedRef.current = true;
        }}
      />
    </div>
  );
}
