import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Eye,
  Lock,
  Monitor,
  Palette,
  RotateCcw,
  Sliders,
  Type,
  Unlock,
} from "lucide-react";
import {
  DEFAULT_OVERLAY_SETTINGS,
  GameBarPill,
  mergeOverlaySettings,
} from "./GameBarPill";
import type {
  GuardSettings,
  MonitorTargetInfo,
  OverlaySettings,
  SystemSnapshot,
} from "../types/system";

interface GameBarStudioPanelProps {
  overlay: OverlaySettings;
  guard: GuardSettings;
  monitors: MonitorTargetInfo[];
  onChange: (next: OverlaySettings, silent?: boolean) => void;
}

const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

const PREVIEW_METRICS: SystemSnapshot = {
  cpuPercent: 22,
  cpuTempCelsius: 58,
  ramUsedGb: 9.4,
  ramFreeGb: 22.6,
  ramTotalGb: 32,
  ramPercent: 29,
  processCount: 148,
  cpuCores: 16,
  gpu: {
    name: "NVIDIA GeForce RTX 4070",
    usagePercent: 48,
    tempCelsius: 62,
    hotspotTempCelsius: 74,
    vramUsedGb: 4.8,
    vramTotalGb: 12,
  },
};

const STUDIO_PRESETS: { name: string; patch: Partial<OverlaySettings> }[] = [
  {
    name: "Default Bar",
    patch: { ...DEFAULT_OVERLAY_SETTINGS },
  },
  {
    name: "Minimal Esports HUD",
    patch: {
      ...DEFAULT_OVERLAY_SETTINGS,
      showBrand: false,
      showCpu: true,
      showCpuTemp: true,
      showRam: false,
      showGpu: true,
      showVram: false,
      showPing: true,
      showClock: false,
      showFocusBtn: false,
      showRamBtn: false,
      showAudioBtn: false,
      showCrosshairBtn: false,
      showOpenAppBtn: false,
      showCloseBtn: false,
      compactMode: true,
      opacity: 75,
      borderRadius: 10,
      fontSize: 12,
      scale: 95,
      orientation: "horizontal",
      position: "top-left",
    },
  },
  {
    name: "Vertical Side HUD",
    patch: {
      ...DEFAULT_OVERLAY_SETTINGS,
      showBrand: true,
      showCpu: true,
      showCpuTemp: true,
      showRam: true,
      showGpu: true,
      showVram: true,
      showPing: true,
      showClock: true,
      showFocusBtn: true,
      showRamBtn: true,
      showAudioBtn: false,
      showCrosshairBtn: true,
      showOpenAppBtn: false,
      showCloseBtn: true,
      compactMode: true,
      orientation: "vertical",
      position: "top-left",
      opacity: 85,
      borderRadius: 14,
    },
  },
  {
    name: "Ghost Transparent",
    patch: {
      ...DEFAULT_OVERLAY_SETTINGS,
      showBrand: false,
      showCpu: true,
      showCpuTemp: false,
      showRam: true,
      showGpu: true,
      showPing: true,
      showClock: true,
      showFocusBtn: false,
      showRamBtn: false,
      showAudioBtn: false,
      showCrosshairBtn: false,
      showOpenAppBtn: false,
      showCloseBtn: false,
      opacity: 0,
      showBorder: false,
      fontSize: 13,
      fontFamily: "mono",
      orientation: "horizontal",
      position: "top-center",
    },
  },
];

const ACCENT_SWATCHES = [
  "#10b981",
  "#06b6d4",
  "#f43f5e",
  "#f59e0b",
  "#8b5cf6",
  "#ffffff",
];

const BG_SWATCHES = ["#0b0b0f", "#000000", "#14141b", "#0a1622", "#1a0b12"];

export function GameBarStudioPanel({
  overlay,
  guard,
  monitors,
  onChange,
}: GameBarStudioPanelProps) {
  const [cfg, setCfg] = useState<Required<OverlaySettings>>(() =>
    mergeOverlaySettings(overlay)
  );
  const debounceRef = useRef<number | null>(null);
  const lastLocalEditRef = useRef<number>(0);

  useEffect(() => {
    if (Date.now() - lastLocalEditRef.current < 300) return;
    setCfg(mergeOverlaySettings(overlay));
  }, [overlay]);

  useEffect(() => {
    return () => {
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
      }
    };
  }, []);

  const update = (patch: Partial<OverlaySettings>) => {
    lastLocalEditRef.current = Date.now();
    const next = { ...cfg, ...patch };
    setCfg(next);
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    onChange(next, true);
  };

  const updateLive = (patch: Partial<OverlaySettings>) => {
    lastLocalEditRef.current = Date.now();
    const next = { ...cfg, ...patch };
    setCfg(next);
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
    }
    debounceRef.current = window.setTimeout(() => {
      debounceRef.current = null;
      onChange(next, true);
    }, 150);
  };

  const isPresetActive = (patch: Partial<OverlaySettings>) => {
    const p = mergeOverlaySettings(patch);
    return (
      cfg.showBrand === p.showBrand &&
      cfg.showCpu === p.showCpu &&
      cfg.showCpuTemp === p.showCpuTemp &&
      cfg.showRam === p.showRam &&
      cfg.showGpu === p.showGpu &&
      cfg.showGpuHotspot === p.showGpuHotspot &&
      cfg.showVram === p.showVram &&
      cfg.showPing === p.showPing &&
      cfg.showClock === p.showClock &&
      cfg.showFocusBtn === p.showFocusBtn &&
      cfg.showRamBtn === p.showRamBtn &&
      cfg.showAudioBtn === p.showAudioBtn &&
      cfg.showCrosshairBtn === p.showCrosshairBtn &&
      cfg.showOpenAppBtn === p.showOpenAppBtn &&
      cfg.showCloseBtn === p.showCloseBtn &&
      cfg.compactMode === p.compactMode &&
      cfg.opacity === p.opacity &&
      cfg.showBorder === p.showBorder &&
      cfg.orientation === p.orientation
    );
  };

  const handleToggleLiveOverlay = () => {
    if (!isTauriRuntime()) return;
    invoke("toggle_mini_overlay").catch(() => {});
  };

  return (
    <div className="glass-panel rounded-2xl p-5 space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-semibold text-zinc-100">
            Mini Game Bar Studio (100% Customizable)
          </h2>
          <p className="text-[12px] text-zinc-400 mt-0.5">
            Customize font, size, scale, colors, opacity, orientation, visible metrics, and every action button. Auto-fits window size with zero clipping.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleToggleLiveOverlay}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[12px] font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Toggle Live Bar</span>
          </button>
          <button
            type="button"
            onClick={() =>
              update({
                ...DEFAULT_OVERLAY_SETTINGS,
                monitorIndex: cfg.monitorIndex,
              })
            }
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11.5px] bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-zinc-300 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset</span>
          </button>
        </div>
      </div>

      {/* Presets Strip */}
      <div className="flex flex-wrap items-center gap-1.5">
        {STUDIO_PRESETS.map((p) => {
          const active = isPresetActive(p.patch);
          return (
            <button
              key={p.name}
              type="button"
              onClick={() =>
                update({
                  ...p.patch,
                  monitorIndex: cfg.monitorIndex,
                  clickThrough: cfg.clickThrough,
                })
              }
              className={`px-2.5 py-1 rounded-lg text-[11.5px] font-medium border transition-colors cursor-pointer ${
                active
                  ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                  : "bg-white/[0.03] hover:bg-white/[0.09] border-white/[0.07] text-zinc-200"
              }`}
            >
              {p.name}
            </button>
          );
        })}
      </div>

      {/* Live Preview Stage */}
      <div className="rounded-2xl border border-white/[0.08] bg-gradient-to-br from-[#0e1525] via-[#11131a] to-[#0a0f12] p-5 flex flex-col items-center justify-center min-h-[110px] overflow-x-auto">
        <GameBarPill
          preview
          settings={cfg}
          metrics={PREVIEW_METRICS}
          focus={{
            active: true,
            targets: [],
            suspendedPidCount: 3,
            ecoPidCount: 1,
            suspendedApps: [],
          }}
          guard={guard}
          clockText="21:45"
          livePingMs={19}
          flashMsg={null}
          crosshairEnabled={true}
        />
      </div>

      {/* Section 1: Visible Metrics */}
      <div className="space-y-2">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
          Visible Telemetry &amp; Brand
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {(
            [
              { key: "showBrand", label: "ZeroNoise Brand" },
              { key: "showCpu", label: "CPU %" },
              { key: "showCpuTemp", label: "CPU Temp °C" },
              { key: "showRam", label: "RAM GB" },
              { key: "showGpu", label: "GPU % & °C" },
              { key: "showGpuHotspot", label: "GPU Hotspot °C" },
              { key: "showVram", label: "GPU VRAM GB" },
              { key: "showPing", label: "Live Ping (ms)" },
              { key: "showClock", label: "Live Clock" },
            ] as const
          ).map((item) => {
            const active = Boolean(cfg[item.key]);
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => update({ [item.key]: !active })}
                className={`px-3 py-2 rounded-xl border text-[11.5px] font-medium flex items-center justify-between transition-colors cursor-pointer ${
                  active
                    ? "bg-emerald-500/12 border-emerald-500/30 text-emerald-200"
                    : "bg-white/[0.02] border-white/[0.06] text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <span>{item.label}</span>
                <span
                  className={`w-2 h-2 rounded-full ${
                    active ? "bg-emerald-400" : "bg-zinc-600"
                  }`}
                />
              </button>
            );
          })}
        </div>
      </div>

      {/* Section 2: Visible Action Buttons */}
      <div className="space-y-2 pt-3 border-t border-white/[0.06]">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
          Visible Action Buttons
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {(
            [
              { key: "showFocusBtn", label: "Focus Mode Button" },
              { key: "showRamBtn", label: "Trim RAM Button" },
              { key: "showAudioBtn", label: "Audio Switcher" },
              { key: "showCrosshairBtn", label: "Crosshair Toggle" },
              { key: "showOpenAppBtn", label: "Open App Button" },
              { key: "showCloseBtn", label: "Close (X) Button" },
            ] as const
          ).map((item) => {
            const active = Boolean(cfg[item.key]);
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => update({ [item.key]: !active })}
                className={`px-3 py-2 rounded-xl border text-[11.5px] font-medium flex items-center justify-between transition-colors cursor-pointer ${
                  active
                    ? "bg-cyan-500/12 border-cyan-500/30 text-cyan-200"
                    : "bg-white/[0.02] border-white/[0.06] text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <span>{item.label}</span>
                <span
                  className={`w-2 h-2 rounded-full ${
                    active ? "bg-cyan-400" : "bg-zinc-600"
                  }`}
                />
              </button>
            );
          })}
        </div>
      </div>

      {/* Section 3: Typography, Size & Shape */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-white/[0.06]">
        <div className="space-y-3">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 flex items-center gap-1.5">
            <Type className="w-3.5 h-3.5 text-emerald-400" />
            <span>Typography &amp; Size</span>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            {(
              [
                { id: "mono", label: "JetBrains Mono" },
                { id: "sans", label: "Plus Jakarta Sans" },
                { id: "display", label: "Space Grotesk" },
                { id: "system", label: "Segoe UI" },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => update({ fontFamily: f.id })}
                className={`px-2.5 py-1.5 rounded-lg text-[11.5px] border transition-colors cursor-pointer ${
                  cfg.fontFamily === f.id
                    ? "bg-white/[0.1] border-emerald-500/40 text-zinc-100"
                    : "bg-white/[0.02] border-white/[0.06] text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-[11.5px]">
              <span className="text-zinc-300">Font Size</span>
              <span className="font-mono text-zinc-400">{cfg.fontSize}px</span>
            </div>
            <input
              type="range"
              min={10}
              max={18}
              step={1}
              value={cfg.fontSize}
              onChange={(e) => updateLive({ fontSize: Number(e.target.value) })}
              className="w-full accent-emerald-500 cursor-pointer"
            />
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-[11.5px]">
              <span className="text-zinc-300">Overall Bar Scale</span>
              <span className="font-mono text-zinc-400">{cfg.scale}%</span>
            </div>
            <input
              type="range"
              min={75}
              max={150}
              step={5}
              value={cfg.scale}
              onChange={(e) => updateLive({ scale: Number(e.target.value) })}
              className="w-full accent-emerald-500 cursor-pointer"
            />
          </div>
        </div>

        {/* Styling & Colors */}
        <div className="space-y-3">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 flex items-center gap-1.5">
            <Palette className="w-3.5 h-3.5 text-cyan-400" />
            <span>Colors, Opacity &amp; Shape</span>
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-[11.5px]">
              <span className="text-zinc-300">Background Opacity</span>
              <span className="font-mono text-zinc-400">{cfg.opacity}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={cfg.opacity}
              onChange={(e) => updateLive({ opacity: Number(e.target.value) })}
              className="w-full accent-emerald-500 cursor-pointer"
            />
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-[11.5px]">
              <span className="text-zinc-300">Corner Roundness</span>
              <span className="font-mono text-zinc-400">{cfg.borderRadius}px</span>
            </div>
            <input
              type="range"
              min={0}
              max={24}
              step={2}
              value={cfg.borderRadius}
              onChange={(e) => updateLive({ borderRadius: Number(e.target.value) })}
              className="w-full accent-emerald-500 cursor-pointer"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <label className="inline-flex items-center gap-1.5 text-[11.5px] text-zinc-300">
              <span>Accent</span>
              <input
                type="color"
                value={cfg.accentColor}
                onChange={(e) => updateLive({ accentColor: e.target.value })}
                className="w-6 h-6 rounded bg-transparent border border-white/15 cursor-pointer"
              />
            </label>
            <div className="flex items-center gap-1">
              {ACCENT_SWATCHES.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => update({ accentColor: hex })}
                  style={{ backgroundColor: hex }}
                  className={`w-4 h-4 rounded-full border cursor-pointer ${
                    cfg.accentColor.toLowerCase() === hex
                      ? "border-white scale-110"
                      : "border-white/20"
                  }`}
                />
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-1.5 text-[11.5px] text-zinc-300">
              <span>BG</span>
              <input
                type="color"
                value={cfg.backgroundColor}
                onChange={(e) => updateLive({ backgroundColor: e.target.value })}
                className="w-6 h-6 rounded bg-transparent border border-white/15 cursor-pointer"
              />
            </label>
            <div className="flex items-center gap-1">
              {BG_SWATCHES.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => update({ backgroundColor: hex })}
                  style={{ backgroundColor: hex }}
                  className={`w-4 h-4 rounded-full border cursor-pointer ${
                    cfg.backgroundColor.toLowerCase() === hex
                      ? "border-emerald-400 scale-110"
                      : "border-white/25"
                  }`}
                />
              ))}
            </div>

            <label className="inline-flex items-center gap-1.5 text-[11.5px] text-zinc-300 ml-auto">
              <span>Text</span>
              <input
                type="color"
                value={cfg.textColor}
                onChange={(e) => updateLive({ textColor: e.target.value })}
                className="w-6 h-6 rounded bg-transparent border border-white/15 cursor-pointer"
              />
            </label>
          </div>
        </div>
      </div>

      {/* Section 4: Layout, Position, Monitor & Click-Through Lock */}
      <div className="space-y-3 pt-3 border-t border-white/[0.06]">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 flex items-center gap-1.5">
          <Sliders className="w-3.5 h-3.5 text-emerald-400" />
          <span>Layout, Position &amp; Behavior</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {/* Orientation + Compact + Border + Lock */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() =>
                update({
                  orientation:
                    cfg.orientation === "vertical" ? "horizontal" : "vertical",
                })
              }
              className="px-3 py-2 rounded-xl border bg-white/[0.03] hover:bg-white/[0.07] border-white/[0.08] text-[11.5px] font-medium text-zinc-200 cursor-pointer"
            >
              Layout: {cfg.orientation === "vertical" ? "Vertical" : "Horizontal"}
            </button>

            <button
              type="button"
              onClick={() => update({ compactMode: !cfg.compactMode })}
              className={`px-3 py-2 rounded-xl border text-[11.5px] font-medium cursor-pointer ${
                cfg.compactMode
                  ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-200"
                  : "bg-white/[0.03] border-white/[0.08] text-zinc-300"
              }`}
            >
              Compact: {cfg.compactMode ? "ON" : "OFF"}
            </button>

            <button
              type="button"
              onClick={() => update({ showBorder: !cfg.showBorder })}
              className={`px-3 py-2 rounded-xl border text-[11.5px] font-medium cursor-pointer ${
                cfg.showBorder
                  ? "bg-white/[0.07] border-white/[0.15] text-zinc-100"
                  : "bg-white/[0.02] border-white/[0.06] text-zinc-400"
              }`}
            >
              Border: {cfg.showBorder ? "ON" : "OFF"}
            </button>

            <button
              type="button"
              onClick={() => update({ clickThrough: !cfg.clickThrough })}
              title="Lock HUD so mouse clicks pass right through it in-game"
              className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border text-[11.5px] font-medium cursor-pointer ${
                cfg.clickThrough
                  ? "bg-amber-500/15 border-amber-500/35 text-amber-200"
                  : "bg-white/[0.03] border-white/[0.08] text-zinc-300"
              }`}
            >
              {cfg.clickThrough ? (
                <Lock className="w-3.5 h-3.5" />
              ) : (
                <Unlock className="w-3.5 h-3.5" />
              )}
              <span>{cfg.clickThrough ? "Click-Through ON" : "Interactive"}</span>
            </button>
          </div>

          {/* Snap Position */}
          <div className="grid grid-cols-3 gap-1.5">
            {(
              [
                { id: "top-left", label: "Top Left" },
                { id: "top-center", label: "Top Center" },
                { id: "top-right", label: "Top Right" },
                { id: "bottom-left", label: "Bot Left" },
                { id: "bottom-center", label: "Bot Center" },
                { id: "bottom-right", label: "Bot Right" },
                { id: "custom", label: "Free Drag" },
              ] as const
            ).map((pos) => (
              <button
                key={pos.id}
                type="button"
                onClick={() => update({ position: pos.id })}
                className={`px-2 py-1.5 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer ${
                  cfg.position === pos.id
                    ? "bg-white/[0.1] border-emerald-500/40 text-zinc-100"
                    : "bg-white/[0.02] border-white/[0.06] text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {pos.label}
              </button>
            ))}
          </div>
        </div>

        {/* Target Monitor */}
        {monitors.length > 0 && (
          <div className="pt-2 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-[12px] text-zinc-300 font-medium">
              <Monitor className="w-3.5 h-3.5 text-cyan-400" />
              <span>Target Monitor</span>
            </div>
            <select
              value={
                cfg.monitorIndex !== null && cfg.monitorIndex !== undefined
                  ? String(cfg.monitorIndex)
                  : ""
              }
              onChange={(e) =>
                update({
                  monitorIndex:
                    e.target.value === "" ? null : Number(e.target.value),
                })
              }
              className="px-3 py-1.5 rounded-lg bg-[#09090B] border border-white/[0.1] text-[12px] text-zinc-200 focus:outline-none focus:border-emerald-500/50 cursor-pointer"
            >
              <option value="">Primary Monitor (Auto)</option>
              {monitors.map((m) => (
                <option key={m.index} value={String(m.index)}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
    </div>
  );
}
