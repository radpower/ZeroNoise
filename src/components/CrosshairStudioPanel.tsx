import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Check,
  Copy,
  Crosshair,
  Download,
  Eye,
  EyeOff,
  RotateCcw,
  Upload,
} from "lucide-react";
import { CrosshairSvg, DEFAULT_CROSSHAIR } from "./CrosshairSvg";
import { useI18n } from "../i18n";
import type {
  CrosshairSettings,
  MonitorTargetInfo,
  ProfilesStateSnapshot,
} from "../types/system";

interface SliderRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  unit?: string;
  onChange: (val: number) => void;
  onCommitEnd?: () => void;
}

function SliderRow({
  label,
  value,
  min,
  max,
  unit = "px",
  onChange,
  onCommitEnd,
}: SliderRowProps) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11.5px]">
        <span className="text-zinc-400">{label}</span>
        <span className="font-mono text-zinc-200 tabular-nums">
          {value}
          {unit}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        onPointerUp={onCommitEnd}
        onKeyUp={onCommitEnd}
        className="w-full accent-emerald-500 h-1.5 bg-white/10 rounded-lg cursor-pointer"
      />
    </div>
  );
}

interface CrosshairStudioPanelProps {
  crosshair?: CrosshairSettings;
  onProfilesStateChange?: (snap: ProfilesStateSnapshot) => void;
  onNotify: (kind: "success" | "info" | "error", text: string) => void;
}

const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

const NEON_SWATCHES = [
  { name: "Cyber Green", hex: "#10b981" },
  { name: "Neon Cyan", hex: "#00f5ff" },
  { name: "Pure Lime", hex: "#39ff14" },
  { name: "Hot Yellow", hex: "#facc15" },
  { name: "Crimson Red", hex: "#ff2a55" },
  { name: "Hyper Magenta", hex: "#f0abfc" },
  { name: "Pure White", hex: "#ffffff" },
  { name: "Solar Orange", hex: "#fb923c" },
];

const PRO_PRESETS: { name: string; patch: Partial<CrosshairSettings> }[] = [
  {
    name: "CS2 Pro Static",
    patch: {
      style: "cross",
      color: "#39ff14",
      lineLength: 8,
      lineThickness: 2,
      centerGap: 3,
      centerDot: false,
      outlineEnabled: true,
      outlineThickness: 1,
      outlineOpacity: 90,
      opacity: 100,
      rotationDeg: 0,
      tStyleTopMissing: false,
    },
  },
  {
    name: "VALORANT Cyan Dot",
    patch: {
      style: "dot",
      color: "#00f5ff",
      centerDot: true,
      centerDotSize: 4,
      outlineEnabled: true,
      outlineThickness: 1,
      outlineOpacity: 90,
      opacity: 100,
      rotationDeg: 0,
    },
  },
  {
    name: "T-Shape Headshot",
    patch: {
      style: "t_shape",
      color: "#facc15",
      lineLength: 9,
      lineThickness: 2,
      centerGap: 3,
      centerDot: true,
      centerDotSize: 2,
      outlineEnabled: true,
      outlineThickness: 1,
      opacity: 100,
      rotationDeg: 0,
      tStyleTopMissing: true,
    },
  },
  {
    name: "Sniper Circle + Dot",
    patch: {
      style: "circle_dot",
      color: "#ff2a55",
      lineLength: 6,
      lineThickness: 2,
      centerGap: 14,
      circleRadius: 14,
      centerDot: true,
      centerDotSize: 3,
      outlineEnabled: true,
      outlineThickness: 1,
      opacity: 95,
      rotationDeg: 0,
      tStyleTopMissing: false,
    },
  },
  {
    name: "Tactical Chevron",
    patch: {
      style: "chevron",
      color: "#10b981",
      lineLength: 10,
      lineThickness: 2,
      centerDot: false,
      outlineEnabled: true,
      outlineThickness: 1,
      opacity: 100,
      rotationDeg: 0,
    },
  },
  {
    name: "Neon X-Cross",
    patch: {
      style: "x_cross",
      color: "#f0abfc",
      lineLength: 9,
      lineThickness: 2,
      centerGap: 4,
      centerDot: true,
      centerDotSize: 2,
      outlineEnabled: true,
      outlineThickness: 1,
      opacity: 95,
      rotationDeg: 0,
      tStyleTopMissing: false,
    },
  },
];

const PREVIEW_BGS = [
  { id: "dark", label: "Dark Map", cls: "bg-[#0d1017]" },
  {
    id: "bright",
    label: "Bright Sky",
    cls: "bg-gradient-to-b from-[#93c5fd] to-[#e0f2fe]",
  },
  {
    id: "dust",
    label: "Dust / Sand",
    cls: "bg-gradient-to-br from-[#c29b61] to-[#8c6b3f]",
  },
  {
    id: "grid",
    label: "Grid",
    cls: "bg-[#111318] bg-[radial-gradient(#ffffff18_1px,transparent_1px)] [background-size:14px_14px]",
  },
] as const;

export function CrosshairStudioPanel({
  crosshair,
  onProfilesStateChange,
  onNotify,
}: CrosshairStudioPanelProps) {
  const { t } = useI18n();
  const [local, setLocal] = useState<CrosshairSettings>(() =>
    crosshair ? { ...DEFAULT_CROSSHAIR, ...crosshair } : DEFAULT_CROSSHAIR
  );
  const [monitors, setMonitors] = useState<MonitorTargetInfo[]>([]);
  const [previewBg, setPreviewBg] = useState<"dark" | "bright" | "dust" | "grid">(
    "dark"
  );

  useEffect(() => {
    if (!isTauriRuntime()) return;
    invoke<MonitorTargetInfo[]>("list_monitor_targets")
      .then((list) => setMonitors(list))
      .catch(() => {});
  }, []);
  const [shareCode, setShareCode] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  const latestRef = useRef<CrosshairSettings>(local);
  const saveTimerRef = useRef<number | null>(null);
  const rafPreviewRef = useRef<number | null>(null);
  const lastLocalEditAtRef = useRef<number>(0);

  // Sync external updates (e.g., Ctrl+Alt+C global hotkey or profile load) without fighting live drags
  useEffect(() => {
    if (!crosshair) return;
    if (Date.now() - lastLocalEditAtRef.current < 450) return;
    const merged = { ...DEFAULT_CROSSHAIR, ...crosshair };
    latestRef.current = merged;
    setLocal(merged);
  }, [crosshair]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
      if (rafPreviewRef.current !== null) cancelAnimationFrame(rafPreviewRef.current);
    };
  }, []);

  const persistNow = useCallback(
    async (next: CrosshairSettings) => {
      if (!isTauriRuntime()) return;
      try {
        const snap = await invoke<ProfilesStateSnapshot>(
          "update_crosshair_settings",
          { crosshair: next }
        );
        onProfilesStateChange?.(snap);
      } catch {
        // ignore rapid slider errors
      }
    },
    [onProfilesStateChange]
  );

  const pushLivePreview = useCallback((next: CrosshairSettings) => {
    if (!isTauriRuntime()) return;
    if (rafPreviewRef.current !== null) {
      cancelAnimationFrame(rafPreviewRef.current);
    }
    rafPreviewRef.current = requestAnimationFrame(() => {
      rafPreviewRef.current = null;
      invoke("preview_crosshair_settings", { crosshair: next }).catch(() => {});
    });
  }, []);

  const commit = useCallback(
    async (next: CrosshairSettings) => {
      lastLocalEditAtRef.current = Date.now();
      latestRef.current = next;
      setLocal(next);
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      pushLivePreview(next);
      await persistNow(next);
    },
    [persistNow, pushLivePreview]
  );

  // Smooth 144Hz live drag path: zero disk I/O during drag, instant overlay sync, debounced disk save
  const patchLive = useCallback(
    (partial: Partial<CrosshairSettings>) => {
      const next: CrosshairSettings = { ...latestRef.current, ...partial };
      lastLocalEditAtRef.current = Date.now();
      latestRef.current = next;
      setLocal(next);
      pushLivePreview(next);
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null;
        persistNow(latestRef.current);
      }, 220);
    },
    [persistNow, pushLivePreview]
  );

  const flushPendingSave = useCallback(() => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
      persistNow(latestRef.current);
    }
  }, [persistNow]);

  const patch = useCallback(
    (partial: Partial<CrosshairSettings>) => {
      commit({ ...latestRef.current, ...partial });
    },
    [commit]
  );

  const current = local;

  const handleToggleOverlay = async () => {
    const nextEnabled = !current.enabled;
    await commit({ ...current, enabled: nextEnabled });
    onNotify(
      "info",
      nextEnabled
        ? "Crosshair Overlay active (click-through, Ctrl+Alt+C to toggle)."
        : "Crosshair Overlay hidden."
    );
  };

  const handleExportCode = async () => {
    try {
      const encoded = `ZNCH:${btoa(JSON.stringify(current))}`;
      await navigator.clipboard.writeText(encoded);
      setCopiedCode(true);
      onNotify("success", "Crosshair share code copied to clipboard!");
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      onNotify("error", "Could not copy share code.");
    }
  };

  const handleImportCode = async () => {
    const raw = shareCode.trim().replace(/^ZNCH:/i, "");
    if (!raw) return;
    try {
      const parsed = JSON.parse(atob(raw)) as Partial<CrosshairSettings>;
      const merged: CrosshairSettings = {
        ...DEFAULT_CROSSHAIR,
        ...parsed,
        enabled: current.enabled,
      };
      await commit(merged);
      setShareCode("");
      setImportOpen(false);
      onNotify("success", "Imported custom crosshair settings!");
    } catch {
      onNotify("error", "Invalid ZeroNoise crosshair code.");
    }
  };

  return (
    <div className="glass-panel rounded-2xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Crosshair className="w-4.5 h-4.5 text-emerald-400" />
          <div>
            <h2 className="text-[15px] font-semibold text-zinc-100">
              Ultimate Crosshair Overlay Studio
            </h2>
            <p className="text-[12px] text-zinc-400">
              100% Anti-Cheat Safe transparent click-through window (zero game
              injection). Toggle anywhere with{" "}
              <kbd className="px-1.5 py-0.5 rounded bg-white/[0.06] border border-white/[0.1] font-mono text-[10.5px] text-zinc-200">
                Ctrl+Alt+C
              </kbd>
              .
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCode}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11.5px] bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.07] text-zinc-300 cursor-pointer"
          >
            {copiedCode ? (
              <Check className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            <span>{copiedCode ? "Copied" : "Share Code"}</span>
          </button>

          <button
            type="button"
            onClick={() => setImportOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11.5px] bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.07] text-zinc-300 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Import</span>
          </button>

          <button
            type="button"
            onClick={handleToggleOverlay}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-[12px] font-semibold transition-all cursor-pointer ${
              current.enabled
                ? "bg-emerald-500 text-zinc-950 shadow-md shadow-emerald-500/25"
                : "bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.09] text-zinc-100"
            }`}
          >
            {current.enabled ? (
              <Eye className="w-3.5 h-3.5" />
            ) : (
              <EyeOff className="w-3.5 h-3.5" />
            )}
            <span>{current.enabled ? "Overlay Active" : "Enable Overlay"}</span>
          </button>
        </div>
      </div>

      {/* Optional Import Code Drawer */}
      {importOpen && (
        <div className="flex items-center gap-2 p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.08]">
          <input
            type="text"
            value={shareCode}
            onChange={(e) => setShareCode(e.target.value)}
            placeholder="Paste ZNCH:... crosshair code here"
            className="flex-1 px-3 py-1.5 rounded-lg bg-black/40 border border-white/[0.08] text-[12px] font-mono text-zinc-200 focus:outline-none focus:border-emerald-500/50"
          />
          <button
            type="button"
            onClick={handleImportCode}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[12px] font-semibold bg-emerald-500 text-zinc-950 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Apply</span>
          </button>
        </div>
      )}

      {/* Pro Presets Bar */}
      <div className="flex flex-wrap items-center gap-1.5">
        {PRO_PRESETS.map((p) => (
          <button
            key={p.name}
            type="button"
            onClick={() => {
              const nextSecondary =
                current.secondaryPreset === p.name
                  ? (PRO_PRESETS.find((x) => x.name !== p.name)?.name ??
                    "VALORANT Cyan Dot")
                  : (current.secondaryPreset ?? "VALORANT Cyan Dot");
              commit({
                ...DEFAULT_CROSSHAIR,
                ...p.patch,
                presetName: p.name,
                enabled: current.enabled,
                monitorIndex: current.monitorIndex,
                offsetX: current.offsetX,
                offsetY: current.offsetY,
                adsAutoHide: current.adsAutoHide,
                secondaryPreset: nextSecondary,
              });
            }}
            className={`px-2.5 py-1 rounded-lg text-[11.5px] font-medium border transition-colors cursor-pointer ${
              current.presetName === p.name
                ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-300"
                : "bg-white/[0.03] hover:bg-white/[0.07] border-white/[0.06] text-zinc-300"
            }`}
          >
            {p.name}
          </button>
        ))}
        <button
          type="button"
          onClick={() =>
            commit({ ...DEFAULT_CROSSHAIR, enabled: current.enabled })
          }
          className="ml-auto inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.06] text-zinc-400 cursor-pointer"
        >
          <RotateCcw className="w-3 h-3" />
          <span>Reset Defaults</span>
        </button>
      </div>

      {/* Main Studio Grid: Live Preview Stage + Granular Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Live Preview Stage */}
        <div className="lg:col-span-5 flex flex-col gap-2.5">
          <div
            className={`relative h-[220px] rounded-2xl border border-white/[0.1] flex items-center justify-center overflow-hidden ${
              PREVIEW_BGS.find((b) => b.id === previewBg)?.cls
            }`}
          >
            <CrosshairSvg settings={current} size={200} />
            <div className="absolute bottom-2 right-2.5 text-[10px] font-mono px-2 py-0.5 rounded bg-black/60 text-zinc-300">
              Offset {current.offsetX >= 0 ? `+${current.offsetX}` : current.offsetX}
              , {current.offsetY >= 0 ? `+${current.offsetY}` : current.offsetY} px
            </div>
          </div>

          {/* Preview Map Background Switcher */}
          <div className="grid grid-cols-4 gap-1.5">
            {PREVIEW_BGS.map((bg) => (
              <button
                key={bg.id}
                type="button"
                onClick={() => setPreviewBg(bg.id)}
                className={`py-1 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer ${
                  previewBg === bg.id
                    ? "bg-white/[0.1] border-white/[0.2] text-zinc-100"
                    : "bg-white/[0.02] border-white/[0.06] text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {bg.label}
              </button>
            ))}
          </div>

          {/* Target Monitor Selector (Multi-Monitor) */}
          {monitors.length > 0 && (
            <div className="rounded-xl p-3 bg-white/[0.02] border border-white/[0.06] space-y-1.5">
              <div className="text-[11px] uppercase tracking-wider text-zinc-500">
                {t.crosshair.targetMonitor}
              </div>
              <select
                value={
                  current.monitorIndex !== null &&
                  current.monitorIndex !== undefined
                    ? String(current.monitorIndex)
                    : ""
                }
                onChange={(e) =>
                  patch({
                    monitorIndex:
                      e.target.value === "" ? null : Number(e.target.value),
                  })
                }
                className="w-full px-2.5 py-1.5 rounded-lg bg-[#09090B] border border-white/[0.1] text-[12px] text-zinc-200 focus:outline-none focus:border-emerald-500/50 cursor-pointer"
              >
                <option value="">{t.crosshair.primaryAuto}</option>
                {monitors.map((m) => (
                  <option key={m.index} value={String(m.index)}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* ADS Auto-Hide + Quick Swap Preset */}
          <div className="rounded-xl p-3 bg-white/[0.02] border border-white/[0.06] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-[12px] font-medium text-zinc-200">
                  ADS Auto-Hide (Right-Click)
                </div>
                <p className="text-[10.5px] text-zinc-500">
                  Hides overlay while holding RMB for sniper scopes.
                </p>
              </div>
              <button
                type="button"
                onClick={() => patch({ adsAutoHide: !current.adsAutoHide })}
                className={`w-10 h-5.5 rounded-full transition-colors relative shrink-0 cursor-pointer ${
                  current.adsAutoHide ? "bg-emerald-500" : "bg-zinc-700"
                }`}
              >
                <span
                  className={`block w-4 h-4 rounded-full bg-white absolute top-0.75 transition-transform ${
                    current.adsAutoHide ? "translate-x-5" : "translate-x-0.5"
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
              <select
                value={
                  current.secondaryPreset &&
                  current.secondaryPreset !== current.presetName &&
                  PRO_PRESETS.some((p) => p.name === current.secondaryPreset)
                    ? current.secondaryPreset
                    : (PRO_PRESETS.find((p) => p.name !== current.presetName)
                        ?.name ?? "VALORANT Cyan Dot")
                }
                onChange={(e) => patch({ secondaryPreset: e.target.value })}
                className="flex-1 px-2 py-1 rounded-lg bg-[#09090B] border border-white/[0.1] text-[11.5px] text-zinc-200 cursor-pointer"
              >
                {PRO_PRESETS.filter((p) => p.name !== current.presetName).map(
                  (p) => (
                    <option key={p.name} value={p.name}>
                      2nd: {p.name}
                    </option>
                  )
                )}
              </select>
              <button
                type="button"
                onClick={async () => {
                  if (!isTauriRuntime()) return;
                  try {
                    const snap = await invoke<ProfilesStateSnapshot>(
                      "swap_crosshair_preset"
                    );
                    onProfilesStateChange?.(snap);
                    onNotify(
                      "info",
                      `Swapped crosshair to '${snap.preferences.crosshair?.presetName ?? "Preset"}'.`
                    );
                  } catch (err) {
                    onNotify("error", String(err));
                  }
                }}
                className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 cursor-pointer shrink-0"
              >
                Swap Preset
              </button>
            </div>
          </div>

          {/* Style Selector */}
          <div className="rounded-xl p-3 bg-white/[0.02] border border-white/[0.06] space-y-2">
            <div className="text-[11px] uppercase tracking-wider text-zinc-500">
              Crosshair Style
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: "cross", label: "Classic +" },
                  { id: "dot", label: "Pure Dot" },
                  { id: "circle_dot", label: "Circle +" },
                  { id: "t_shape", label: "T-Shape" },
                  { id: "chevron", label: "Chevron ^" },
                  { id: "x_cross", label: "X-Cross" },
                ] as const
              ).map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() =>
                    patch({
                      style: st.id,
                      tStyleTopMissing: st.id === "t_shape",
                      presetName: "Custom",
                    })
                  }
                  className={`py-1.5 rounded-lg text-[11.5px] font-medium border transition-colors cursor-pointer ${
                    current.style === st.id
                      ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-300"
                      : "bg-white/[0.03] hover:bg-white/[0.07] border-white/[0.06] text-zinc-300"
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>
          </div>

          {/* Color Swatches + Full Custom Hex Picker */}
          <div className="rounded-xl p-3 bg-white/[0.02] border border-white/[0.06] space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] uppercase tracking-wider text-zinc-500">
                Color &amp; Custom Hex
              </span>
              <div className="flex items-center gap-1.5">
                <input
                  type="color"
                  value={current.color}
                  onChange={(e) =>
                    patchLive({ color: e.target.value, presetName: "Custom" })
                  }
                  onBlur={flushPendingSave}
                  className="w-6 h-5 rounded bg-transparent border border-white/15 cursor-pointer"
                />
                <span className="text-[11px] font-mono text-zinc-300 uppercase">
                  {current.color}
                </span>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {NEON_SWATCHES.map((sw) => (
                <button
                  key={sw.hex}
                  type="button"
                  title={sw.name}
                  onClick={() =>
                    patch({ color: sw.hex, presetName: "Custom" })
                  }
                  className={`w-6 h-6 rounded-full border-2 transition-transform cursor-pointer ${
                    current.color.toLowerCase() === sw.hex.toLowerCase()
                      ? "border-white scale-110"
                      : "border-white/20 hover:scale-105"
                  }`}
                  style={{ backgroundColor: sw.hex }}
                />
              ))}
            </div>
          </div>
        </div>

        {/* Granular Precision Sliders */}
        <div className="lg:col-span-7 rounded-2xl p-4 bg-white/[0.02] border border-white/[0.06] space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-3">
            <SliderRow
              label="Arm Length"
              value={current.lineLength}
              min={2}
              max={40}
              onChange={(v) => patchLive({ lineLength: v, presetName: "Custom" })}
              onCommitEnd={flushPendingSave}
            />
            <SliderRow
              label="Line Thickness"
              value={current.lineThickness}
              min={1}
              max={10}
              onChange={(v) =>
                patchLive({ lineThickness: v, presetName: "Custom" })
              }
              onCommitEnd={flushPendingSave}
            />
            <SliderRow
              label="Center Gap"
              value={current.centerGap}
              min={0}
              max={32}
              onChange={(v) => patchLive({ centerGap: v, presetName: "Custom" })}
              onCommitEnd={flushPendingSave}
            />
            <SliderRow
              label="Crosshair Opacity"
              value={current.opacity}
              min={10}
              max={100}
              unit="%"
              onChange={(v) => patchLive({ opacity: v, presetName: "Custom" })}
              onCommitEnd={flushPendingSave}
            />
            <SliderRow
              label="Center Dot Size"
              value={current.centerDotSize}
              min={1}
              max={14}
              onChange={(v) =>
                patchLive({ centerDotSize: v, centerDot: true, presetName: "Custom" })
              }
              onCommitEnd={flushPendingSave}
            />
            <SliderRow
              label="Circle Radius"
              value={current.circleRadius}
              min={4}
              max={48}
              onChange={(v) =>
                patchLive({ circleRadius: v, presetName: "Custom" })
              }
              onCommitEnd={flushPendingSave}
            />
            <SliderRow
              label="Outline Thickness"
              value={current.outlineThickness}
              min={1}
              max={5}
              onChange={(v) =>
                patchLive({
                  outlineThickness: v,
                  outlineEnabled: true,
                  presetName: "Custom",
                })
              }
              onCommitEnd={flushPendingSave}
            />
            <SliderRow
              label="Outline Opacity"
              value={current.outlineOpacity}
              min={10}
              max={100}
              unit="%"
              onChange={(v) =>
                patchLive({ outlineOpacity: v, presetName: "Custom" })
              }
              onCommitEnd={flushPendingSave}
            />
            <SliderRow
              label="Rotation Angle"
              value={current.rotationDeg}
              min={-45}
              max={45}
              unit="°"
              onChange={(v) => patchLive({ rotationDeg: v, presetName: "Custom" })}
              onCommitEnd={flushPendingSave}
            />
            <div className="grid grid-cols-2 gap-2.5">
              <SliderRow
                label="Offset X"
                value={current.offsetX}
                min={-150}
                max={150}
                unit=""
                onChange={(v) => patchLive({ offsetX: v })}
                onCommitEnd={flushPendingSave}
              />
              <SliderRow
                label="Offset Y"
                value={current.offsetY}
                min={-150}
                max={150}
                unit=""
                onChange={(v) => patchLive({ offsetY: v })}
                onCommitEnd={flushPendingSave}
              />
            </div>
          </div>

          {/* Precision Toggles */}
          <div className="pt-2.5 border-t border-white/[0.06] flex flex-wrap items-center gap-3">
            {[
              {
                label: "Center Dot",
                active: current.centerDot,
                toggle: () =>
                  patch({ centerDot: !current.centerDot, presetName: "Custom" }),
              },
              {
                label: "Black Outline",
                active: current.outlineEnabled,
                toggle: () =>
                  patch({
                    outlineEnabled: !current.outlineEnabled,
                    presetName: "Custom",
                  }),
              },
              {
                label: "T-Style (Hide Top Arm)",
                active: current.tStyleTopMissing,
                toggle: () =>
                  patch({
                    tStyleTopMissing: !current.tStyleTopMissing,
                    presetName: "Custom",
                  }),
              },
            ].map((t) => (
              <button
                key={t.label}
                type="button"
                onClick={t.toggle}
                className={`px-3 py-1.5 rounded-lg text-[11.5px] font-medium border transition-colors cursor-pointer ${
                  t.active
                    ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-300"
                    : "bg-white/[0.03] border-white/[0.07] text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {t.active ? "✓ " : ""}
                {t.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
