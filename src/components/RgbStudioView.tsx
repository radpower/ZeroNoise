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
  ShieldCheck,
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
  const [syncDynamicLighting, setSyncDynamicLighting] = useState(true);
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
      setSyncDynamicLighting(Boolean(snap.preferences.syncDynamicLighting));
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
    nextSyncDl = syncDynamicLighting,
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
        syncDynamicLighting: nextSyncDl,
      });
      setSnapshot(snap);
      if (!silent) {
        onNotify(
          "success",
          nextEffect === "off"
            ? "Blackout mode applied — all RGB LEDs turned off."
            : `Applied ${nextEffect.toUpperCase()} (${nextColor.toUpperCase()} · ${nextBrightness}%) to detected RGB hardware.`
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
        snap.openrgbConnected ? "success" : "info",
        snap.openrgbConnected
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

  const activeHex = effect === "off" ? "#18181b" : colorHex;
  const glowAlpha = effect === "off" ? 0 : Math.max(0.08, (brightness / 100) * 0.28);

  return (
    <section
      key="rgb"
      className="animate-view-enter max-w-4xl mx-auto space-y-6 pb-10"
    >
      {/* Premium Ambient Hero Stage */}
      <div
        className="relative rounded-3xl overflow-hidden border border-white/[0.09] bg-[#0B0B0F] p-6 space-y-5 shadow-2xl"
        style={{
          boxShadow:
            effect === "off"
              ? undefined
              : `0 0 60px -18px ${activeHex}55`,
        }}
      >
        {/* Dynamic Ambient Radial Backdrop */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-24 w-80 h-80 rounded-full blur-3xl transition-all duration-500"
          style={{
            background:
              effect === "rainbow"
                ? "conic-gradient(from 90deg, #f43f5e, #f59e0b, #10b981, #06b6d4, #8b5cf6, #ec4899, #f43f5e)"
                : activeHex,
            opacity: glowAlpha,
          }}
        />

        <div className="relative z-10 flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2">
              <span
                className="w-2.5 h-2.5 rounded-full shadow-sm"
                style={{
                  backgroundColor: effect === "off" ? "#52525b" : colorHex,
                  boxShadow:
                    effect === "off" ? undefined : `0 0 12px ${colorHex}`,
                }}
              />
              <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-zinc-400">
                Hardware &amp; Peripherals Lighting
              </span>
            </div>
            <h1 className="text-[24px] font-semibold tracking-tight text-zinc-100">
              RGB Studio
            </h1>
            <p className="text-[12.5px] text-zinc-400 max-w-xl">
              Control Motherboards, RAM, GPUs, Fans, Keyboards, Mice &amp; Headsets
              from one ultra-light OLED studio — zero vendor bloat, 100% anti-cheat safe.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={loadSnapshot}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[12px] font-medium bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.09] text-zinc-200 transition-colors cursor-pointer"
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
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-[12px] font-semibold bg-white/[0.04] hover:bg-rose-500/20 hover:text-rose-200 border border-white/[0.09] hover:border-rose-500/35 text-zinc-200 transition-all cursor-pointer"
            >
              <Power className="w-3.5 h-3.5" />
              <span>Blackout</span>
            </button>
          </div>
        </div>

        {/* Live 16-Diode Virtual LED Lightbar Preview */}
        <div className="relative z-10 rounded-2xl bg-black/50 border border-white/[0.07] px-4 py-3.5 space-y-2.5">
          <div className="flex items-center justify-between text-[11px] font-mono text-zinc-400">
            <span>LIVE LED PREVIEW</span>
            <span>
              {effect === "off"
                ? "STEALTH OFF"
                : `${effect.toUpperCase()} · ${colorHex.toUpperCase()} · ${brightness}%`}
            </span>
          </div>
          <div className="grid grid-cols-16 gap-1.5">
            {RAINBOW_DIODES.map((rbHex, idx) => {
              const diodeColor =
                effect === "off"
                  ? "#27272a"
                  : effect === "rainbow"
                  ? rbHex
                  : colorHex;
              const diodeOpacity =
                effect === "off" ? 0.35 : Math.max(0.18, brightness / 100);
              return (
                <div
                  key={idx}
                  className={`h-2.5 rounded-full transition-all duration-300 ${
                    effect === "breathing" ? "animate-pulse" : ""
                  }`}
                  style={{
                    backgroundColor: diodeColor,
                    opacity: diodeOpacity,
                    boxShadow:
                      effect === "off"
                        ? undefined
                        : `0 0 14px ${diodeColor}aa`,
                  }}
                />
              );
            })}
          </div>
        </div>

        {/* Engine Status Strip */}
        <div className="relative z-10 flex flex-wrap items-center gap-2.5 text-[11.5px]">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-medium ${
              snapshot?.openrgbConnected
                ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-300"
                : "bg-white/[0.03] border-white/[0.08] text-zinc-400"
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                snapshot?.openrgbConnected ? "bg-emerald-400 animate-pulse" : "bg-zinc-500"
              }`}
            />
            <span>
              OpenRGB SDK:{" "}
              {snapshot?.openrgbConnected
                ? `Connected (${snapshot.devices.length} device${snapshot.devices.length === 1 ? "" : "s"})`
                : "Not Running"}
            </span>
          </span>

          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-medium ${
              snapshot?.dynamicLighting.enabled
                ? "bg-cyan-500/15 border-cyan-500/35 text-cyan-300"
                : "bg-white/[0.03] border-white/[0.08] text-zinc-400"
            }`}
          >
            <Sun className="w-3 h-3" />
            <span>
              Win11 Dynamic Lighting:{" "}
              {snapshot?.dynamicLighting.supported
                ? snapshot.dynamicLighting.enabled
                  ? "Active"
                  : "Available"
                : "Ready"}
            </span>
          </span>

          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border bg-white/[0.02] border-white/[0.07] text-zinc-400 ml-auto">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            <span>Zero Kernel Drivers · Anti-Cheat Safe</span>
          </span>
        </div>
      </div>

      {/* Main 2-Column Studio Bento */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left (7 cols): Color, Presets, Brightness & Effects */}
        <div className="lg:col-span-7 glass-panel rounded-2xl p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Palette className="w-4 h-4 text-emerald-400" />
              <h2 className="text-[14.5px] font-semibold text-zinc-100">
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
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-[11.5px] font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 transition-colors cursor-pointer"
            >
              <Sparkles className="w-3 h-3" />
              <span>Sync to ZeroNoise Theme</span>
            </button>
          </div>

          {/* Color Picker + Hex Readout */}
          <div className="flex items-center gap-4 p-3.5 rounded-2xl bg-white/[0.02] border border-white/[0.06]">
            <label className="relative w-12 h-12 rounded-xl overflow-hidden border-2 border-white/20 cursor-pointer shrink-0 shadow-lg">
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
              <div className="text-[11px] uppercase tracking-wider text-zinc-500 font-semibold">
                Selected Color
              </div>
              <div className="text-[16px] font-mono font-semibold text-zinc-100 uppercase">
                {colorHex}
              </div>
            </div>
            <button
              type="button"
              disabled={applying}
              onClick={() => applyMaster(colorHex, brightness, effect)}
              style={{
                backgroundColor: effect === "off" ? undefined : colorHex,
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-[12px] font-semibold text-zinc-950 bg-emerald-500 hover:brightness-110 transition-all cursor-pointer shrink-0 disabled:opacity-50 shadow-lg"
            >
              {applying ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Zap className="w-3.5 h-3.5" />
              )}
              <span>Apply to All</span>
            </button>
          </div>

          {/* Curated Pro Swatches */}
          <div className="space-y-2">
            <div className="text-[11px] uppercase tracking-wider text-zinc-500 font-semibold">
              Pro Gaming Palette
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
                      applyMaster(p.hex, brightness, nextEff, stealthOnFocus, syncDynamicLighting, true);
                    }}
                    className={`h-8 rounded-xl border-2 transition-all cursor-pointer ${
                      selected
                        ? "border-white scale-110 shadow-lg"
                        : "border-white/15 hover:scale-105"
                    }`}
                    style={{
                      backgroundColor: p.hex,
                      boxShadow: selected ? `0 0 16px ${p.hex}88` : undefined,
                    }}
                  />
                );
              })}
            </div>
          </div>

          {/* Effect Mode Selector */}
          <div className="space-y-2">
            <div className="text-[11px] uppercase tracking-wider text-zinc-500 font-semibold">
              Lighting Mode
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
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
                      applyMaster(colorHex, brightness, m.id, stealthOnFocus, syncDynamicLighting, true);
                    }}
                    className={`flex items-center justify-center gap-1.5 py-2 rounded-xl text-[12px] font-medium border transition-all cursor-pointer ${
                      active
                        ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-200"
                        : "bg-white/[0.025] hover:bg-white/[0.06] border-white/[0.07] text-zinc-300"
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
          <div className="space-y-1.5">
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
                applyMaster(colorHex, brightness, effect, stealthOnFocus, syncDynamicLighting, true)
              }
              className="w-full accent-emerald-500 cursor-pointer"
            />
          </div>
        </div>

        {/* Right (5 cols): Smart Automation & OpenRGB SDK Bridge */}
        <div className="lg:col-span-5 space-y-4">
          {/* Focus Mode Stealth Card */}
          <div className="glass-panel rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-[13.5px] font-semibold text-zinc-100">
                  Focus Mode Stealth (Blackout)
                </h3>
                <p className="text-[11.5px] text-zinc-400 mt-0.5">
                  Automatically turns off all RGB LEDs while gaming in Focus Mode and restores your lighting on exit.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={stealthOnFocus}
                onClick={() => {
                  const next = !stealthOnFocus;
                  setStealthOnFocus(next);
                  applyMaster(colorHex, brightness, effect, next, syncDynamicLighting, true);
                }}
                className={`relative inline-flex h-5.5 w-10 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                  stealthOnFocus
                    ? "bg-emerald-500 border-emerald-400"
                    : "bg-zinc-800 border-white/10"
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                    stealthOnFocus ? "translate-x-5" : "translate-x-0.5"
                  }`}
                />
              </button>
            </div>

            <div className="pt-3 border-t border-white/[0.06] flex items-center justify-between gap-3">
              <div>
                <h3 className="text-[13.5px] font-semibold text-zinc-100">
                  Sync Windows 11 Dynamic Lighting
                </h3>
                <p className="text-[11.5px] text-zinc-400 mt-0.5">
                  Applies color &amp; brightness natively to HID LampArray peripherals.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={syncDynamicLighting}
                onClick={() => {
                  const next = !syncDynamicLighting;
                  setSyncDynamicLighting(next);
                  applyMaster(colorHex, brightness, effect, stealthOnFocus, next, true);
                }}
                className={`relative inline-flex h-5.5 w-10 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                  syncDynamicLighting
                    ? "bg-cyan-500 border-cyan-400"
                    : "bg-zinc-800 border-white/10"
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                    syncDynamicLighting ? "translate-x-5" : "translate-x-0.5"
                  }`}
                />
              </button>
            </div>
          </div>

          {/* OpenRGB SDK Bridge Card */}
          <div className="glass-panel rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[13.5px] font-semibold text-zinc-100">
                OpenRGB Hardware Bridge
              </h3>
              <span className="text-[10.5px] font-mono text-zinc-500">
                TCP :{snapshot?.openrgbPort ?? 6742}
              </span>
            </div>
            <p className="text-[11.5px] text-zinc-400">
              Unlocks direct per-LED control for <strong>1,000+</strong> ASUS, MSI,
              Corsair, Razer, Logitech, Gigabyte, G.SKILL, Kingston &amp; NZXT
              devices without vendor bloatware.
            </p>

            {snapshot?.openrgbConnected ? (
              <div className="rounded-xl px-3 py-2 bg-emerald-500/12 border border-emerald-500/25 text-[12px] text-emerald-300 font-medium">
                Live SDK connected — full hardware &amp; peripheral control active.
              </div>
            ) : snapshot?.openrgbInstalledPath ? (
              <button
                type="button"
                disabled={launchingSdk}
                onClick={handleLaunchSdk}
                className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl text-[12px] font-semibold bg-emerald-500 hover:bg-emerald-400 text-zinc-950 transition-colors cursor-pointer disabled:opacity-50"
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
                className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl text-[12px] font-semibold bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/35 text-cyan-200 transition-colors cursor-pointer disabled:opacity-50"
              >
                {installingOpenRgb ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span>
                  {installingOpenRgb
                    ? "Installing OpenRGB via Winget..."
                    : "1-Click Install OpenRGB (Winget)"}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Detected Hardware & Peripherals Grid */}
      <div className="glass-panel rounded-2xl p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-[14.5px] font-semibold text-zinc-100">
              Detected RGB Hardware &amp; Peripherals ({snapshot?.devices.length ?? 0})
            </h2>
            <p className="text-[11.5px] text-zinc-400 mt-0.5">
              Click any device swatch to customize its individual color or turn it off independently.
            </p>
          </div>
        </div>

        {snapshot && snapshot.devices.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {snapshot.devices.map((dev) => {
              const Icon = deviceIcon(dev.deviceType);
              const devHex = deviceColors[dev.id] ?? colorHex;
              return (
                <div
                  key={dev.id}
                  className="rounded-xl p-3.5 bg-white/[0.02] border border-white/[0.07] hover:border-white/[0.14] transition-colors flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className="w-10 h-10 rounded-xl border border-white/[0.1] flex items-center justify-center shrink-0"
                      style={{
                        backgroundColor: `${devHex}18`,
                        color: devHex,
                      }}
                    >
                      <Icon className="w-4.5 h-4.5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[13px] font-semibold text-zinc-100 truncate">
                        {dev.name}
                      </div>
                      <div className="flex items-center gap-2 text-[10.5px] font-mono text-zinc-500 mt-0.5">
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

                  {dev.controllable ? (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <input
                        type="color"
                        value={devHex}
                        onChange={(e) => {
                          const next = e.target.value;
                          setDeviceColors((prev) => ({ ...prev, [dev.id]: next }));
                        }}
                        className="w-7 h-7 rounded-lg bg-transparent border border-white/15 cursor-pointer"
                        title="Pick device color"
                      />
                      <button
                        type="button"
                        disabled={applying}
                        onClick={() => applySingleDevice(dev, devHex, "static")}
                        className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 cursor-pointer"
                      >
                        Set
                      </button>
                      <button
                        type="button"
                        disabled={applying}
                        onClick={() => applySingleDevice(dev, "#000000", "off")}
                        className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-rose-500/20 text-zinc-400 hover:text-rose-300 border border-white/[0.08] cursor-pointer"
                        title="Turn off device LEDs"
                      >
                        <Power className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <span className="text-[10.5px] font-mono px-2 py-0.5 rounded-md bg-white/[0.04] border border-white/[0.07] text-zinc-400 shrink-0">
                      USB Detected
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="rounded-xl p-6 bg-white/[0.015] border border-white/[0.05] text-center text-[12.5px] text-zinc-500">
            {loading
              ? "Scanning OpenRGB SDK & USB RGB peripherals..."
              : "No RGB controllers detected yet. Start the OpenRGB SDK Server or connect a Dynamic Lighting peripheral."}
          </div>
        )}
      </div>
    </section>
  );
}
