import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Cpu,
  Download,
  Fan,
  Flame,
  Gamepad2,
  Headphones,
  Keyboard,
  Loader2,
  MemoryStick,
  Moon,
  Mouse,
  Palette,
  Play,
  Power,
  RefreshCw,
  Sparkles,
  Sun,
  Waves,
  Zap,
} from "lucide-react";
import type { RgbDeviceInfo, RgbStudioSnapshot } from "../types/system";

interface RgbStudioViewProps {
  accentTheme?: string;
  onNotify: (kind: "success" | "info" | "error", text: string) => void;
}

const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

const THEME_TO_HEX: Record<string, string> = {
  emerald: "#10b981",
  cyan: "#06b6d4",
  crimson: "#f43f5e",
  rose: "#f43f5e",
  amber: "#f59e0b",
  violet: "#8b5cf6",
};

const RGB_PRESETS = [
  { name: "ZeroNoise Emerald", hex: "#10b981" },
  { name: "Cyber Cyan", hex: "#06b6d4" },
  { name: "Hyper Crimson", hex: "#f43f5e" },
  { name: "Solar Amber", hex: "#f59e0b" },
  { name: "Synth Violet", hex: "#8b5cf6" },
  { name: "Ultraviolet", hex: "#6366f1" },
  { name: "Plasma Pink", hex: "#ec4899" },
  { name: "Pure Lime", hex: "#84cc16" },
  { name: "Arctic White", hex: "#f4f4f5" },
  { name: "Stealth Red", hex: "#991b1b" },
];

const RAINBOW_DIODES = [
  "#f43f5e",
  "#fb7185",
  "#f97316",
  "#f59e0b",
  "#eab308",
  "#84cc16",
  "#10b981",
  "#14b8a6",
  "#06b6d4",
  "#0ea5e9",
  "#3b82f6",
  "#6366f1",
  "#8b5cf6",
  "#a855f7",
  "#d946ef",
  "#ec4899",
];

function deviceIcon(type: string) {
  switch (type) {
    case "motherboard":
      return Cpu;
    case "dram":
      return MemoryStick;
    case "gpu":
      return Flame;
    case "cooler":
      return Fan;
    case "keyboard":
      return Keyboard;
    case "mouse":
    case "mousemat":
      return Mouse;
    case "headset":
      return Headphones;
    case "gamepad":
      return Gamepad2;
    default:
      return Sparkles;
  }
}

export function RgbStudioView({ accentTheme = "emerald", onNotify }: RgbStudioViewProps) {
  const [snapshot, setSnapshot] = useState<RgbStudioSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [launchingSdk, setLaunchingSdk] = useState(false);
  const [installingOpenRgb, setInstallingOpenRgb] = useState(false);

  const [colorHex, setColorHex] = useState("#10b981");
  const [brightness, setBrightness] = useState(85);
  const [effect, setEffect] = useState<"static" | "breathing" | "rainbow" | "off">("static");
  const [stealthOnFocus, setStealthOnFocus] = useState(false);
  const [deviceColors, setDeviceColors] = useState<Record<string, string>>({});

  const loadSnapshot = useCallback(async () => {
    if (!isTauriRuntime()) return;
    setLoading(true);
    try {
      const snap = await invoke<RgbStudioSnapshot>("get_rgb_studio_snapshot");
      setSnapshot(snap);
      setColorHex(snap.preferences.colorHex || "#10b981");
      setBrightness(snap.preferences.brightness ?? 85);
      setEffect(
        (snap.preferences.effect as "static" | "breathing" | "rainbow" | "off") ||
          "static"
      );
      setStealthOnFocus(Boolean(snap.preferences.stealthOnFocus));
    } catch (err) {
      onNotify("error", String(err));
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    loadSnapshot();
  }, [loadSnapshot]);

  const applyMaster = async (
    nextColor = colorHex,
    nextBrightness = brightness,
    nextEffect = effect,
    nextStealth = stealthOnFocus,
    silent = false
  ) => {
    if (!isTauriRuntime()) return;
    setApplying(true);
    try {
      const snap = await invoke<RgbStudioSnapshot>("apply_rgb_settings", {
        colorHex: nextColor,
        brightness: nextBrightness,
        effect: nextEffect,
        controllerIndex: null,
        stealthOnFocus: nextStealth,
        syncDynamicLighting: false,
      });
      setSnapshot(snap);
      if (!silent) {
        onNotify(
          "success",
          nextEffect === "off"
            ? "Blackout mode applied — all RGB LEDs turned off."
            : `Applied ${nextEffect.toUpperCase()} (${nextColor.toUpperCase()} · ${nextBrightness}%) to connected RGB hardware.`
        );
      }
    } catch (err) {
      onNotify("error", String(err));
    } finally {
      setApplying(false);
    }
  };

  const applySingleDevice = async (dev: RgbDeviceInfo, hex: string, eff: string) => {
    if (!isTauriRuntime() || dev.controllerIndex === null) return;
    setApplying(true);
    try {
      const snap = await invoke<RgbStudioSnapshot>("apply_rgb_settings", {
        colorHex: hex,
        brightness: eff === "off" ? 0 : brightness,
        effect: eff,
        controllerIndex: dev.controllerIndex,
        stealthOnFocus: null,
        syncDynamicLighting: null,
      });
      setSnapshot(snap);
      onNotify("success", `Updated ${dev.name}.`);
    } catch (err) {
      onNotify("error", String(err));
    } finally {
      setApplying(false);
    }
  };

  const handleLaunchSdk = async () => {
    if (!isTauriRuntime() || launchingSdk) return;
    setLaunchingSdk(true);
    try {
      const snap = await invoke<RgbStudioSnapshot>("launch_openrgb_sdk_server");
      setSnapshot(snap);
      onNotify(
        snap.engines.openrgbConnected ? "success" : "info",
        snap.engines.openrgbConnected
          ? `Connected to OpenRGB SDK (${snap.devices.length} hardware controller(s) ready).`
          : "OpenRGB launched — click Rescan in a few seconds once initialized."
      );
    } catch (err) {
      onNotify("error", String(err));
    } finally {
      setLaunchingSdk(false);
    }
  };

  const handleInstallOpenRgb = async () => {
    if (!isTauriRuntime() || installingOpenRgb) return;
    setInstallingOpenRgb(true);
    try {
      const msg = await invoke<string>("install_openrgb_via_winget");
      onNotify("success", msg);
      await loadSnapshot();
    } catch (err) {
      onNotify("error", String(err));
    } finally {
      setInstallingOpenRgb(false);
    }
  };

  return (
    <section
      key="rgb"
      className="animate-view-enter max-w-4xl mx-auto space-y-6 pb-10"
    >
      {/* Clean Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-baseline gap-2.5">
            <h1 className="text-[22px] font-semibold tracking-tight text-zinc-100">
              RGB Studio
            </h1>
            <span className="text-[11px] font-mono text-zinc-500">
              Experimental
            </span>
          </div>
          <p className="text-[13px] text-zinc-400 mt-0.5">
            Unified lighting control across Logitech G HUB, Razer Chroma, and OpenRGB SDK.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={loadSnapshot}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-zinc-200 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Rescan</span>
          </button>
          <button
            type="button"
            disabled={applying}
            onClick={() => {
              setEffect("off");
              applyMaster("#000000", 0, "off");
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium bg-white/[0.04] hover:bg-rose-500/15 hover:text-rose-200 border border-white/[0.08] hover:border-rose-500/30 text-zinc-200 transition-colors cursor-pointer"
          >
            <Power className="w-3.5 h-3.5" />
            <span>Blackout</span>
          </button>
        </div>
      </div>

      {/* Quiet Inline Engine Status Strip */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[11.5px] text-zinc-400 px-1">
        <span className="inline-flex items-center gap-1.5">
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              snapshot?.engines.logitechConnected ? "bg-emerald-400" : "bg-zinc-600"
            }`}
          />
          <span className={snapshot?.engines.logitechConnected ? "text-zinc-200" : "text-zinc-500"}>
            Logitech G HUB
          </span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              snapshot?.engines.razerConnected ? "bg-emerald-400" : "bg-zinc-600"
            }`}
          />
          <span className={snapshot?.engines.razerConnected ? "text-zinc-200" : "text-zinc-500"}>
            Razer Chroma
          </span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              snapshot?.engines.openrgbConnected ? "bg-emerald-400" : "bg-zinc-600"
            }`}
          />
          <span className={snapshot?.engines.openrgbConnected ? "text-zinc-200" : "text-zinc-500"}>
            OpenRGB SDK
          </span>
        </span>
        <span className="ml-auto font-mono text-[11px] text-zinc-500">
          {effect === "off"
            ? "Stealth Off"
            : `${effect.toUpperCase()} · ${colorHex.toUpperCase()} · ${brightness}%`}
        </span>
      </div>

      {/* Main 2-Column Studio Bento */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left (7 cols): Color, Presets, Brightness & Effects */}
        <div className="lg:col-span-7 glass-panel rounded-xl p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Palette className="w-4 h-4 text-zinc-400" />
              <h2 className="text-[14px] font-semibold text-zinc-100">
                Master Color &amp; Effects
              </h2>
            </div>
            <button
              type="button"
              onClick={() => {
                const themeHex = THEME_TO_HEX[accentTheme] ?? "#10b981";
                setColorHex(themeHex);
                setEffect("static");
                applyMaster(themeHex, brightness, "static");
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11.5px] font-medium bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-zinc-300 hover:text-zinc-100 transition-colors cursor-pointer"
            >
              <span>Sync to App Theme</span>
            </button>
          </div>

          {/* Integrated Slim 16-Segment LED Preview Bar */}
          <div
            className="grid gap-1"
            style={{ gridTemplateColumns: "repeat(16, minmax(0, 1fr))" }}
            aria-label="Live LED strip preview"
          >
            {RAINBOW_DIODES.map((rbHex, idx) => {
              const diodeColor =
                effect === "off"
                  ? "#27272a"
                  : effect === "rainbow"
                  ? rbHex
                  : colorHex;
              const diodeOpacity =
                effect === "off" ? 0.4 : Math.max(0.2, brightness / 100);
              return (
                <div
                  key={idx}
                  className={`h-1.5 rounded-full transition-colors duration-200 ${
                    effect === "breathing" ? "animate-pulse" : ""
                  }`}
                  style={{
                    backgroundColor: diodeColor,
                    opacity: diodeOpacity,
                  }}
                />
              );
            })}
          </div>

          {/* Color Picker + Hex Readout */}
          <div className="flex items-center gap-4 pt-1">
            <label className="relative w-10 h-10 rounded-lg overflow-hidden border border-white/15 cursor-pointer shrink-0">
              <input
                type="color"
                value={colorHex}
                onChange={(e) => {
                  setColorHex(e.target.value);
                  if (effect === "off") setEffect("static");
                }}
                className="absolute inset-0 w-16 h-16 -top-2 -left-2 cursor-pointer"
              />
            </label>
            <div className="flex-1 min-w-0">
              <div className="text-[11px] uppercase tracking-wider text-zinc-500 font-medium">
                Selected Color
              </div>
              <div className="text-[15px] font-mono font-semibold text-zinc-100 uppercase">
                {colorHex}
              </div>
            </div>
            <button
              type="button"
              disabled={applying}
              onClick={() => applyMaster(colorHex, brightness, effect)}
              className="btn-motion inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-[12px] font-semibold text-zinc-950 bg-emerald-500 hover:bg-emerald-400 transition-colors cursor-pointer shrink-0 disabled:opacity-50"
            >
              {applying ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Zap className="w-3.5 h-3.5" />
              )}
              <span>Apply to All</span>
            </button>
          </div>

          {/* Curated Swatches */}
          <div className="space-y-2 pt-3 border-t border-white/[0.06]">
            <div className="text-[11px] uppercase tracking-wider text-zinc-500 font-medium">
              Presets
            </div>
            <div className="grid grid-cols-5 sm:grid-cols-10 gap-2">
              {RGB_PRESETS.map((p) => {
                const selected = colorHex.toLowerCase() === p.hex.toLowerCase();
                return (
                  <button
                    key={p.name}
                    type="button"
                    title={p.name}
                    onClick={() => {
                      setColorHex(p.hex);
                      const nextEff = effect === "off" ? "static" : effect;
                      setEffect(nextEff);
                      applyMaster(p.hex, brightness, nextEff, stealthOnFocus, true);
                    }}
                    className={`h-7 rounded-md border transition-transform cursor-pointer ${
                      selected
                        ? "border-white ring-1 ring-white/40 scale-105"
                        : "border-white/15 hover:scale-105"
                    }`}
                    style={{ backgroundColor: p.hex }}
                  />
                );
              })}
            </div>
          </div>

          {/* Effect Mode Selector */}
          <div className="space-y-2 pt-3 border-t border-white/[0.06]">
            <div className="text-[11px] uppercase tracking-wider text-zinc-500 font-medium">
              Lighting Mode
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 rounded-lg bg-white/[0.03] border border-white/[0.06]">
              {(
                [
                  { id: "static", label: "Static", icon: Sun },
                  { id: "breathing", label: "Breathing", icon: Waves },
                  { id: "rainbow", label: "Rainbow", icon: Sparkles },
                  { id: "off", label: "Off", icon: Moon },
                ] as const
              ).map((m) => {
                const Icon = m.icon;
                const active = effect === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setEffect(m.id);
                      applyMaster(colorHex, brightness, m.id, stealthOnFocus, true);
                    }}
                    className={`flex items-center justify-center gap-1.5 py-1.5 rounded-md text-[12px] font-medium transition-colors cursor-pointer ${
                      active
                        ? "bg-white/[0.09] text-zinc-100"
                        : "text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{m.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Brightness Slider */}
          <div className="space-y-1.5 pt-3 border-t border-white/[0.06]">
            <div className="flex items-center justify-between text-[12px]">
              <span className="text-zinc-300 font-medium">Master Brightness</span>
              <span className="font-mono text-zinc-200 tabular-nums">{brightness}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={brightness}
              onChange={(e) => setBrightness(Number(e.target.value))}
              onPointerUp={() =>
                applyMaster(colorHex, brightness, effect, stealthOnFocus, true)
              }
              className="w-full accent-emerald-500 cursor-pointer"
            />
          </div>
        </div>

        {/* Right (5 cols): Smart Automation & OpenRGB SDK Bridge */}
        <div className="lg:col-span-5 space-y-4">
          {/* Focus Mode Stealth Card */}
          <div className="glass-panel rounded-xl p-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-[13.5px] font-semibold text-zinc-100">
                  Focus Mode Stealth
                </h3>
                <p className="text-[12px] text-zinc-400 mt-0.5">
                  Automatically turns off all RGB LEDs in Focus Mode and restores on exit.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={stealthOnFocus}
                onClick={() => {
                  const next = !stealthOnFocus;
                  setStealthOnFocus(next);
                  applyMaster(colorHex, brightness, effect, next, true);
                }}
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                  stealthOnFocus
                    ? "bg-emerald-500 border-emerald-400"
                    : "bg-zinc-800 border-white/[0.1]"
                }`}
              >
                <span
                  className={`toggle-spring inline-block h-3.5 w-3.5 rounded-full bg-white shadow ${
                    stealthOnFocus ? "translate-x-4.5" : "translate-x-0.5"
                  }`}
                />
              </button>
            </div>
          </div>

          {/* OpenRGB SDK Bridge Card */}
          <div className="glass-panel rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[13.5px] font-semibold text-zinc-100">
                OpenRGB Hardware Bridge
              </h3>
              <span className="text-[11px] font-mono text-zinc-500">
                :{snapshot?.engines.openrgbPort ?? 6742}
              </span>
            </div>
            <p className="text-[12px] text-zinc-400">
              Enables per-LED control for Corsair, ASUS Aura, MSI Mystic Light, Gigabyte, RAM, Motherboards, and GPUs.
            </p>

            {snapshot?.engines.openrgbConnected ? (
              <div className="flex items-center gap-2 text-[12px] text-emerald-400 font-medium pt-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                <span>SDK connected — hardware control active.</span>
              </div>
            ) : snapshot?.engines.openrgbInstalledPath ? (
              <button
                type="button"
                disabled={launchingSdk}
                onClick={handleLaunchSdk}
                className="btn-motion w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg text-[12px] font-semibold bg-emerald-500 hover:bg-emerald-400 text-zinc-950 transition-colors cursor-pointer disabled:opacity-50"
              >
                {launchingSdk ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Play className="w-3.5 h-3.5 fill-current" />
                )}
                <span>Start OpenRGB SDK Server</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={installingOpenRgb}
                onClick={handleInstallOpenRgb}
                className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg text-[12px] font-medium bg-white/[0.05] hover:bg-white/[0.09] border border-white/[0.08] text-zinc-100 transition-colors cursor-pointer disabled:opacity-50"
              >
                {installingOpenRgb ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span>
                  {installingOpenRgb
                    ? "Installing OpenRGB via Winget..."
                    : "Install OpenRGB (Winget)"}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Detected Hardware & Peripherals */}
      <div className="glass-panel rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/[0.06] flex items-center justify-between gap-2">
          <div>
            <h2 className="text-[14px] font-semibold text-zinc-100">
              Detected Devices ({snapshot?.devices.length ?? 0})
            </h2>
            <p className="text-[12px] text-zinc-400 mt-0.5">
              Customize individual controller colors or turn off LEDs independently.
            </p>
          </div>
        </div>

        {snapshot && snapshot.devices.length > 0 ? (
          <div className="divide-y divide-white/[0.05]">
            {snapshot.devices.map((dev) => {
              const Icon = deviceIcon(dev.deviceType);
              const devHex = deviceColors[dev.id] ?? colorHex;
              return (
                <div
                  key={dev.id}
                  className="px-5 py-3 hover:bg-white/[0.02] transition-colors flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Icon className="w-4 h-4 text-zinc-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium text-zinc-100 truncate">
                        {dev.name}
                      </div>
                      <div className="flex items-center gap-2 text-[11px] font-mono text-zinc-500 mt-0.5">
                        <span>{dev.vendor}</span>
                        <span>·</span>
                        <span className="uppercase">{dev.deviceType}</span>
                        {dev.ledCount > 0 && (
                          <>
                            <span>·</span>
                            <span>{dev.ledCount} LEDs</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {dev.controllable && dev.controllerIndex !== null ? (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <input
                        type="color"
                        value={devHex}
                        onChange={(e) => {
                          const next = e.target.value;
                          setDeviceColors((prev) => ({ ...prev, [dev.id]: next }));
                        }}
                        className="w-6 h-6 rounded bg-transparent border border-white/15 cursor-pointer"
                        title="Pick device color"
                      />
                      <button
                        type="button"
                        disabled={applying}
                        onClick={() => applySingleDevice(dev, devHex, "static")}
                        className="px-2.5 py-1 rounded-md text-[11px] font-medium bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-zinc-200 cursor-pointer"
                      >
                        Set
                      </button>
                      <button
                        type="button"
                        disabled={applying}
                        onClick={() => applySingleDevice(dev, "#000000", "off")}
                        className="p-1.5 rounded-md bg-white/[0.04] hover:bg-rose-500/15 text-zinc-400 hover:text-rose-300 border border-white/[0.08] cursor-pointer"
                        title="Turn off device LEDs"
                      >
                        <Power className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : dev.controllable ? (
                    <span className="text-[11px] font-mono text-emerald-400 shrink-0">
                      {dev.activeMode}
                    </span>
                  ) : (
                    <span className="text-[11px] font-mono text-zinc-500 shrink-0">
                      Needs OpenRGB SDK
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="px-5 py-8 text-center text-[12.5px] text-zinc-500">
            {loading
              ? "Scanning OpenRGB SDK & USB RGB peripherals..."
              : "No RGB controllers detected yet. Start the OpenRGB SDK Server or connect a supported peripheral."}
          </div>
        )}
      </div>
    </section>
  );
}
