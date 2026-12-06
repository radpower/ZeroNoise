import React from "react";
import {
  AlertTriangle,
  Clock,
  Cpu,
  Crosshair,
  ExternalLink,
  Flame,
  Gamepad2,
  HardDrive,
  Loader2,
  MemoryStick,
  Sparkles,
  Thermometer,
  Volume2,
  Wifi,
  X,
} from "lucide-react";
import { ZeroNoiseLogo } from "./ZeroNoiseLogo";
import type {
  FocusModeStatus,
  GuardSettings,
  OverlaySettings,
  SystemSnapshot,
} from "../types/system";

export const DEFAULT_OVERLAY_SETTINGS: Required<OverlaySettings> = {
  showBrand: true,
  showCpu: true,
  showRam: true,
  showGpu: true,
  showGpuHotspot: false,
  showVram: false,
  showClock: false,
  showCpuTemp: false,
  showPing: false,

  showFocusBtn: true,
  showRamBtn: true,
  showAudioBtn: true,
  showCrosshairBtn: false,
  showOpenAppBtn: true,
  showCloseBtn: true,

  fontFamily: "mono",
  fontSize: 12,
  scale: 100,
  compactMode: false,
  opacity: 92,
  borderRadius: 16,
  showBorder: true,
  backgroundColor: "#0b0b0f",
  textColor: "#f4f4f5",
  accentColor: "#10b981",

  orientation: "horizontal",
  position: "top-center",
  monitorIndex: null,
  clickThrough: false,
};

export function mergeOverlaySettings(
  partial?: Partial<OverlaySettings> | null
): Required<OverlaySettings> {
  return {
    ...DEFAULT_OVERLAY_SETTINGS,
    ...(partial ?? {}),
    monitorIndex: partial?.monitorIndex ?? null,
  };
}

export function resolveOverlayFontFamily(key: string): string {
  switch (key) {
    case "sans":
      return "'Plus Jakarta Sans', system-ui, sans-serif";
    case "display":
      return "'Space Grotesk', system-ui, sans-serif";
    case "system":
      return "'Segoe UI', system-ui, sans-serif";
    default:
      return "'JetBrains Mono', ui-monospace, monospace";
  }
}

export function hexToRgba(hex: string, alphaPercent: number): string {
  const clean = hex.replace("#", "").trim();
  const a = Math.min(Math.max(alphaPercent, 0), 100) / 100;
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${a})`;
  }
  return `rgba(11, 11, 15, ${a})`;
}

export interface GameBarPillProps {
  settings: Required<OverlaySettings>;
  metrics: SystemSnapshot | null;
  focus: FocusModeStatus | null;
  guard: GuardSettings;
  clockText: string;
  livePingMs: number | null;
  flashMsg: string | null;
  crosshairEnabled?: boolean;
  togglingFocus?: boolean;
  trimming?: boolean;
  switchingAudio?: boolean;
  preview?: boolean;
  onToggleFocus?: () => void;
  onTrimRam?: () => void;
  onCycleAudio?: () => void;
  onToggleCrosshair?: () => void;
  onOpenMain?: () => void;
  onClose?: () => void;
  onDragStart?: () => void;
}

export const GameBarPill = React.forwardRef<HTMLDivElement, GameBarPillProps>(
  function GameBarPill(
    {
      settings,
      metrics,
      focus,
      guard,
      clockText,
      livePingMs,
      flashMsg,
      crosshairEnabled = false,
      togglingFocus = false,
      trimming = false,
      switchingAudio = false,
      preview = false,
      onToggleFocus,
      onTrimRam,
      onCycleAudio,
      onToggleCrosshair,
      onOpenMain,
      onClose,
      onDragStart,
    },
    ref
  ) {
    const gpu = metrics?.gpu ?? null;
    const gpuHot =
      guard.gpuTempAlertEnabled &&
      ((gpu?.tempCelsius !== null &&
        gpu?.tempCelsius !== undefined &&
        gpu.tempCelsius >= guard.gpuTempThresholdC) ||
        (gpu?.hotspotTempCelsius !== null &&
          gpu?.hotspotTempCelsius !== undefined &&
          gpu.hotspotTempCelsius >= guard.gpuTempThresholdC + 15));

    const isVertical = settings.orientation === "vertical";
    const scaleFactor = Math.min(Math.max(settings.scale, 75), 150) / 100;
    const fontSizePx = Math.round(
      Math.min(Math.max(settings.fontSize, 10), 18) * scaleFactor
    );
    const iconPx = Math.max(11, Math.round(fontSizePx * 1.05));
    const padX = Math.round((settings.compactMode ? 9 : 12) * scaleFactor);
    const padY = Math.round((settings.compactMode ? 6 : 8) * scaleFactor);
    const gapPx = Math.round((settings.compactMode ? 6 : 9) * scaleFactor);
    const radiusPx = Math.min(Math.max(settings.borderRadius, 0), 24);
    const fontCss = resolveOverlayFontFamily(settings.fontFamily);
    const accent = settings.accentColor || "#10b981";
    const textCol = settings.textColor || "#f4f4f5";
    const bgRgba = hexToRgba(settings.backgroundColor || "#0b0b0f", settings.opacity);

    const anyMetric =
      settings.showCpu ||
      settings.showCpuTemp ||
      settings.showRam ||
      settings.showGpu ||
      settings.showGpuHotspot ||
      settings.showVram ||
      settings.showPing ||
      settings.showClock;

    const anyButton =
      settings.showFocusBtn ||
      settings.showRamBtn ||
      settings.showAudioBtn ||
      settings.showCrosshairBtn ||
      settings.showOpenAppBtn ||
      settings.showCloseBtn;

    const dragProps = preview
      ? {}
      : {
          "data-tauri-drag-region": true,
          onMouseDown: onDragStart,
        };
    const isGhostTransparent = settings.opacity === 0 && !settings.showBorder;

    return (
      <div
        ref={ref}
        {...dragProps}
        style={{
          backgroundColor: bgRgba,
          color: textCol,
          fontFamily: fontCss,
          fontSize: `${fontSizePx}px`,
          borderRadius: `${radiusPx}px`,
          padding: `${padY}px ${padX}px`,
          gap: `${gapPx}px`,
          borderWidth: settings.showBorder ? "1px" : "0px",
          borderStyle: "solid",
          borderColor: gpuHot
            ? "rgba(244, 63, 94, 0.65)"
            : settings.showBorder
            ? "rgba(255, 255, 255, 0.14)"
            : "transparent",
        }}
        className={`inline-flex shrink-0 select-none whitespace-nowrap ${
          isVertical
            ? "flex-col items-stretch min-w-[138px]"
            : "flex-row items-center"
        }`}
      >
        {/* Brand Drag Anchor */}
        {settings.showBrand && (
          <div
            {...dragProps}
            className={`flex items-center gap-2 shrink-0 ${
              preview ? "" : "cursor-grab active:cursor-grabbing"
            } ${isVertical ? "pb-1.5 border-b border-white/[0.08]" : ""}`}
            title="Drag Game Bar"
          >
            <ZeroNoiseLogo
              size={Math.round((settings.compactMode ? 17 : 21) * scaleFactor)}
            />
            {!settings.compactMode && (
              <div {...dragProps} className="leading-tight">
                <span
                  {...dragProps}
                  className="font-bold tracking-tight block"
                  style={{
                    fontSize: `${fontSizePx}px`,
                    color: textCol,
                    fontFamily:
                      settings.fontFamily !== "system"
                        ? "'Space Grotesk', system-ui, sans-serif"
                        : undefined,
                  }}
                >
                  ZeroNoise
                </span>
                <span
                  {...dragProps}
                  className="uppercase tracking-wider block opacity-60"
                  style={{ fontSize: `${Math.max(8, fontSizePx - 3)}px` }}
                >
                  {flashMsg ?? (gpuHot ? "GPU HOT!" : "Game Bar")}
                </span>
              </div>
            )}
          </div>
        )}

        {/* Live Telemetry Strip */}
        {anyMetric && (
          <div
            {...dragProps}
            style={{ gap: `${Math.max(6, Math.round(8 * scaleFactor))}px` }}
            className={`flex tabular-nums rounded-xl px-2.5 py-1 ${
              isGhostTransparent
                ? "bg-transparent border border-transparent"
                : "bg-white/[0.04] border border-white/[0.07]"
            } ${
              isVertical ? "flex-col items-start" : "flex-row items-center"
            }`}
          >
            {settings.showCpu && (
              <div className="flex items-center gap-1" title="CPU Usage">
                <Cpu style={{ width: iconPx, height: iconPx, color: accent }} />
                <span>{metrics ? `${metrics.cpuPercent.toFixed(0)}%` : "—"}</span>
              </div>
            )}

            {settings.showCpuTemp && (
              <div
                className="flex items-center gap-1"
                style={{
                  color:
                    (metrics?.cpuTempCelsius ?? 0) >= 85 ? "#fb7185" : "#fcd34d",
                }}
                title="CPU Temperature"
              >
                <Thermometer style={{ width: iconPx, height: iconPx }} />
                <span>
                  {metrics?.cpuTempCelsius !== null &&
                  metrics?.cpuTempCelsius !== undefined
                    ? `${metrics.cpuTempCelsius}°C`
                    : "—°"}
                </span>
              </div>
            )}

            {settings.showRam && (
              <div className="flex items-center gap-1" title="RAM Used">
                <MemoryStick
                  style={{ width: iconPx, height: iconPx, color: "#22d3ee" }}
                />
                <span>
                  {metrics ? `${metrics.ramUsedGb.toFixed(1)}G` : "—"}
                </span>
              </div>
            )}

            {settings.showGpu && (
              <div
                className="flex items-center gap-1"
                style={{ color: gpuHot ? "#fda4af" : textCol }}
                title={gpu?.name ?? "GPU"}
              >
                {gpuHot ? (
                  <AlertTriangle
                    style={{ width: iconPx, height: iconPx, color: "#fb7185" }}
                    className="animate-pulse"
                  />
                ) : (
                  <Flame
                    style={{ width: iconPx, height: iconPx, color: "#fbbf24" }}
                  />
                )}
                <span>
                  {gpu && (gpu.usagePercent !== null || gpu.tempCelsius !== null)
                    ? `${gpu.usagePercent !== null ? `${gpu.usagePercent}%` : ""}${
                        gpu.usagePercent !== null && gpu.tempCelsius !== null
                          ? "·"
                          : ""
                      }${gpu.tempCelsius !== null ? `${gpu.tempCelsius}°` : ""}`
                    : "—"}
                </span>
              </div>
            )}

            {settings.showGpuHotspot && (
              <div
                className="flex items-center gap-1"
                style={{
                  color:
                    (gpu?.hotspotTempCelsius ?? 0) >= 95
                      ? "#fb7185"
                      : (gpu?.hotspotTempCelsius ?? 0) >= 85
                      ? "#fcd34d"
                      : "#fdba74",
                }}
                title="GPU Hotspot (Junction) Temperature"
              >
                <Thermometer style={{ width: iconPx, height: iconPx }} />
                <span>
                  {gpu?.hotspotTempCelsius !== null &&
                  gpu?.hotspotTempCelsius !== undefined
                    ? `HS ${gpu.hotspotTempCelsius}°`
                    : "HS —"}
                </span>
              </div>
            )}

            {settings.showVram && (
              <div className="flex items-center gap-1" title="GPU VRAM">
                <HardDrive
                  style={{ width: iconPx, height: iconPx, color: "#a78bfa" }}
                />
                <span>
                  {gpu?.vramUsedGb !== null && gpu?.vramUsedGb !== undefined
                    ? `${gpu.vramUsedGb.toFixed(1)}G`
                    : "—"}
                </span>
              </div>
            )}

            {settings.showPing && (
              <div
                className="flex items-center gap-1"
                style={{
                  color:
                    livePingMs !== null && livePingMs > 90
                      ? "#fcd34d"
                      : "#67e8f9",
                }}
                title="Live Ping (1.1.1.1)"
              >
                <Wifi style={{ width: iconPx, height: iconPx }} />
                <span>{livePingMs !== null ? `${livePingMs}ms` : "—"}</span>
              </div>
            )}

            {settings.showClock && (
              <div className="flex items-center gap-1 opacity-75" title="Time">
                <Clock style={{ width: iconPx, height: iconPx }} />
                <span>{clockText}</span>
              </div>
            )}
          </div>
        )}

        {/* Customizable Quick Action Buttons */}
        {anyButton && (
          <div
            className={`flex items-center gap-1 shrink-0 ${
              isVertical ? "flex-wrap justify-between pt-1 border-t border-white/[0.08]" : ""
            }`}
          >
            {settings.showFocusBtn && (
              <button
                type="button"
                onClick={onToggleFocus}
                disabled={togglingFocus}
                title="Toggle Focus Mode"
                style={
                  focus?.active
                    ? {
                        backgroundColor: hexToRgba(accent, 22),
                        borderColor: hexToRgba(accent, 45),
                        color: accent,
                      }
                    : undefined
                }
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg font-semibold border border-white/[0.1] bg-white/[0.05] hover:bg-white/[0.12] transition-all cursor-pointer disabled:opacity-60"
              >
                {togglingFocus ? (
                  <Loader2
                    style={{ width: iconPx, height: iconPx }}
                    className="animate-spin"
                  />
                ) : (
                  <Gamepad2 style={{ width: iconPx, height: iconPx }} />
                )}
                {!settings.compactMode && (
                  <span>{focus?.active ? "ON" : "Focus"}</span>
                )}
              </button>
            )}

            {settings.showRamBtn && (
              <button
                type="button"
                onClick={onTrimRam}
                disabled={trimming}
                title="Trim Standby RAM"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg font-medium bg-cyan-500/12 hover:bg-cyan-500/22 text-cyan-300 border border-cyan-500/25 transition-all cursor-pointer disabled:opacity-60"
              >
                {trimming ? (
                  <Loader2
                    style={{ width: iconPx, height: iconPx }}
                    className="animate-spin"
                  />
                ) : (
                  <Sparkles style={{ width: iconPx, height: iconPx }} />
                )}
                {!settings.compactMode && <span>RAM</span>}
              </button>
            )}

            {settings.showCrosshairBtn && (
              <button
                type="button"
                onClick={onToggleCrosshair}
                title="Toggle Crosshair Overlay"
                style={
                  crosshairEnabled
                    ? {
                        backgroundColor: hexToRgba(accent, 22),
                        borderColor: hexToRgba(accent, 45),
                        color: accent,
                      }
                    : undefined
                }
                className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.12] border border-white/[0.08] transition-colors cursor-pointer"
              >
                <Crosshair style={{ width: iconPx, height: iconPx }} />
              </button>
            )}

            {settings.showAudioBtn && (
              <button
                type="button"
                onClick={onCycleAudio}
                disabled={switchingAudio}
                title="Switch Audio Output"
                className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.12] border border-white/[0.08] transition-colors cursor-pointer disabled:opacity-60"
              >
                <Volume2 style={{ width: iconPx, height: iconPx }} />
              </button>
            )}

            {settings.showOpenAppBtn && (
              <button
                type="button"
                onClick={onOpenMain}
                title="Open ZeroNoise Window"
                className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.12] border border-white/[0.08] transition-colors cursor-pointer opacity-80 hover:opacity-100"
              >
                <ExternalLink style={{ width: iconPx, height: iconPx }} />
              </button>
            )}

            {settings.showCloseBtn && (
              <button
                type="button"
                onClick={onClose}
                title="Hide Game Bar (Esc)"
                className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-rose-500/20 hover:text-rose-300 border border-white/[0.08] transition-colors cursor-pointer opacity-80 hover:opacity-100"
              >
                <X style={{ width: iconPx, height: iconPx }} />
              </button>
            )}
          </div>
        )}
      </div>
    );
  }
);
