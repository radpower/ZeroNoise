import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  Activity,
  ArrowDown,
  ArrowUp,
  Flame,
  Globe,
  RotateCcw,
} from "lucide-react";
import { Sparkline } from "./Sparkline";
import type { SpeedtestProgress, SpeedtestResult } from "../types/system";

interface OoklaSpeedtestCardProps {
  previewMode?: boolean;
  onNotify: (kind: "success" | "info" | "error", text: string) => void;
}

const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

// Ookla-style non-linear dial scale (0 -> 1000 Mbps)
const SCALE_TICKS = [0, 5, 10, 25, 50, 100, 250, 500, 1000];

function mbpsToNormalized(mbps: number): number {
  if (mbps <= 0) return 0;
  for (let i = 1; i < SCALE_TICKS.length; i++) {
    if (mbps <= SCALE_TICKS[i]) {
      const prev = SCALE_TICKS[i - 1];
      const next = SCALE_TICKS[i];
      const frac = (mbps - prev) / (next - prev);
      return (i - 1 + frac) / (SCALE_TICKS.length - 1);
    }
  }
  return 1;
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArc(
  cx: number,
  cy: number,
  r: number,
  startAngle: number,
  endAngle: number
) {
  const start = polarToCartesian(cx, cy, r, endAngle);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const largeArcFlag = endAngle - startAngle <= 180 ? "0" : "1";
  return `M ${start.x} ${start.y} A ${r} ${r} 0 ${largeArcFlag} 0 ${end.x} ${end.y}`;
}

export function OoklaSpeedtestCard({
  previewMode,
  onNotify,
}: OoklaSpeedtestCardProps) {
  const [running, setRunning] = useState(false);
  const [phase, setPhase] = useState<"idle" | "ping" | "download" | "upload" | "done">(
    previewMode ? "done" : "idle"
  );
  const [liveMbps, setLiveMbps] = useState<number>(previewMode ? 486.2 : 0);
  const [pingMs, setPingMs] = useState<number | null>(previewMode ? 6.3 : null);
  const [jitterMs, setJitterMs] = useState<number | null>(
    previewMode ? 0.5 : null
  );
  const [downloadMbps, setDownloadMbps] = useState<number | null>(
    previewMode ? 486.2 : null
  );
  const [uploadMbps, setUploadMbps] = useState<number | null>(
    previewMode ? 214.8 : null
  );
  const [server, setServer] = useState<string>(
    previewMode ? "Cloudflare Edge • LIS (PT)" : "Cloudflare Edge"
  );
  const [dlCurve, setDlCurve] = useState<number[]>(
    previewMode ? [180, 320, 410, 465, 480, 488, 486] : []
  );
  const [ulCurve, setUlCurve] = useState<number[]>(
    previewMode ? [90, 145, 190, 210, 218, 215] : []
  );

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let active = true;
    let unlistenFn: (() => void) | null = null;

    listen<SpeedtestProgress>("speedtest-progress", (event) => {
      if (!active) return;
      const p = event.payload;
      setServer(p.server);
      if (p.pingMs !== null) setPingMs(p.pingMs);
      if (p.jitterMs !== null) setJitterMs(p.jitterMs);
      if (p.downloadMbps !== null) setDownloadMbps(p.downloadMbps);
      if (p.uploadMbps !== null) setUploadMbps(p.uploadMbps);

      if (p.phase === "ping") {
        setPhase("ping");
        setLiveMbps(0);
      } else if (p.phase === "download") {
        setPhase("download");
        setLiveMbps(p.currentMbps);
        setDlCurve((prev) => [...prev.slice(-34), p.currentMbps]);
      } else if (p.phase === "upload") {
        setPhase("upload");
        setLiveMbps(p.currentMbps);
        setUlCurve((prev) => [...prev.slice(-34), p.currentMbps]);
      } else if (p.phase === "done") {
        setPhase("done");
        setLiveMbps(p.downloadMbps ?? 0);
      }
    }).then((fn) => {
      unlistenFn = fn;
    });

    return () => {
      active = false;
      if (unlistenFn) unlistenFn();
    };
  }, []);

  const handleStart = async () => {
    if (!isTauriRuntime() || running) return;
    setRunning(true);
    setPhase("ping");
    setLiveMbps(0);
    setPingMs(null);
    setJitterMs(null);
    setDownloadMbps(null);
    setUploadMbps(null);
    setDlCurve([]);
    setUlCurve([]);

    try {
      const res = await invoke<SpeedtestResult>("run_speedtest");
      setPingMs(res.pingMs);
      setJitterMs(res.jitterMs);
      setDownloadMbps(res.downloadMbps);
      setUploadMbps(res.uploadMbps);
      setServer(res.server);
      setLiveMbps(res.downloadMbps);
      setPhase("done");
      onNotify(
        "success",
        `Speedtest complete: ${res.downloadMbps.toFixed(1)} Mbps down / ${res.uploadMbps.toFixed(1)} Mbps up (${res.pingMs.toFixed(1)} ms).`
      );
    } catch (err) {
      setPhase("idle");
      onNotify(
        "error",
        typeof err === "string"
          ? err
          : "Speedtest failed. Check your internet connection."
      );
    } finally {
      setRunning(false);
    }
  };

  // Gauge geometry: 240° sweep from -120° to +120°
  const cx = 140;
  const cy = 132;
  const radius = 102;
  const startAngle = -120;
  const endAngle = 120;
  const totalSweep = endAngle - startAngle;

  const normalized = mbpsToNormalized(liveMbps);
  const currentAngle = startAngle + normalized * totalSweep;

  const isUpload = phase === "upload";
  const accentStroke = isUpload ? "url(#ulGrad)" : "url(#dlGrad)";
  const glowColor = isUpload
    ? "rgba(167, 139, 250, 0.55)"
    : "rgba(34, 211, 238, 0.55)";

  const bgArc = useMemo(
    () => describeArc(cx, cy, radius, startAngle, endAngle),
    []
  );
  const valueArc =
    normalized > 0.005
      ? describeArc(cx, cy, radius, startAngle, Math.max(startAngle + 1, currentAngle))
      : null;

  const needleTip = polarToCartesian(cx, cy, radius - 14, currentAngle);
  const activeCurve = isUpload ? ulCurve : dlCurve;

  return (
    <div className="glass-panel rounded-2xl p-6 space-y-5 border-white/[0.08]">
      {/* Top Row: Compact Ookla Metric Strip (Ping | Jitter | Download | Upload) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div
          className={`rounded-xl px-3.5 py-2.5 border transition-colors ${
            phase === "ping"
              ? "bg-emerald-500/10 border-emerald-500/35"
              : "bg-white/[0.02] border-white/[0.06]"
          }`}
        >
          <div className="flex items-center gap-1.5 text-[11px] text-zinc-400 uppercase tracking-wider font-medium">
            <Activity className="w-3 h-3 text-emerald-400" />
            <span>Ping</span>
          </div>
          <p className="mt-1 text-xl font-semibold font-mono tabular-nums text-zinc-100">
            {pingMs !== null ? pingMs.toFixed(1) : "—"}
            <span className="text-[11px] font-normal text-zinc-500 ml-1">
              ms
            </span>
          </p>
        </div>

        <div className="rounded-xl px-3.5 py-2.5 bg-white/[0.02] border border-white/[0.06]">
          <div className="flex items-center gap-1.5 text-[11px] text-zinc-400 uppercase tracking-wider font-medium">
            <Flame className="w-3 h-3 text-amber-400" />
            <span>Jitter</span>
          </div>
          <p className="mt-1 text-xl font-semibold font-mono tabular-nums text-zinc-100">
            {jitterMs !== null ? jitterMs.toFixed(1) : "—"}
            <span className="text-[11px] font-normal text-zinc-500 ml-1">
              ms
            </span>
          </p>
        </div>

        <div
          className={`rounded-xl px-3.5 py-2.5 border transition-colors ${
            phase === "download"
              ? "bg-cyan-500/10 border-cyan-400/40"
              : "bg-white/[0.02] border-white/[0.06]"
          }`}
        >
          <div className="flex items-center gap-1.5 text-[11px] text-zinc-400 uppercase tracking-wider font-medium">
            <ArrowDown className="w-3 h-3 text-cyan-400" />
            <span>Download</span>
          </div>
          <p className="mt-1 text-xl font-semibold font-mono tabular-nums text-cyan-300">
            {downloadMbps !== null ? downloadMbps.toFixed(1) : "—"}
            <span className="text-[11px] font-normal text-zinc-500 ml-1">
              Mbps
            </span>
          </p>
        </div>

        <div
          className={`rounded-xl px-3.5 py-2.5 border transition-colors ${
            phase === "upload"
              ? "bg-violet-500/10 border-violet-400/40"
              : "bg-white/[0.02] border-white/[0.06]"
          }`}
        >
          <div className="flex items-center gap-1.5 text-[11px] text-zinc-400 uppercase tracking-wider font-medium">
            <ArrowUp className="w-3 h-3 text-violet-400" />
            <span>Upload</span>
          </div>
          <p className="mt-1 text-xl font-semibold font-mono tabular-nums text-violet-300">
            {uploadMbps !== null ? uploadMbps.toFixed(1) : "—"}
            <span className="text-[11px] font-normal text-zinc-500 ml-1">
              Mbps
            </span>
          </p>
        </div>
      </div>

      {/* Centerpiece: Ookla-Style Radial Speedometer Gauge */}
      <div className="flex flex-col items-center justify-center py-1">
        <div className="relative w-[280px] h-[220px] flex items-center justify-center">
          <svg viewBox="0 0 280 230" className="w-full h-full overflow-visible">
            <defs>
              <linearGradient id="dlGrad" x1="0%" y1="100%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#10b981" />
                <stop offset="100%" stopColor="#22d3ee" />
              </linearGradient>
              <linearGradient id="ulGrad" x1="0%" y1="100%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#818cf8" />
                <stop offset="100%" stopColor="#c084fc" />
              </linearGradient>
            </defs>

            {/* Background Track Arc */}
            <path
              d={bgArc}
              fill="none"
              stroke="rgba(255,255,255,0.07)"
              strokeWidth="12"
              strokeLinecap="round"
            />

            {/* Scale Tick Labels (0 .. 1000) */}
            {SCALE_TICKS.map((tick, idx) => {
              const angle =
                startAngle + (idx / (SCALE_TICKS.length - 1)) * totalSweep;
              const labelPos = polarToCartesian(cx, cy, radius + 21, angle);
              return (
                <text
                  key={tick}
                  x={labelPos.x}
                  y={labelPos.y}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  className="fill-zinc-500 text-[9.5px] font-mono select-none"
                >
                  {tick === 1000 ? "1G" : tick}
                </text>
              );
            })}

            {/* Active Speed Arc */}
            {valueArc && (
              <path
                d={valueArc}
                fill="none"
                stroke={accentStroke}
                strokeWidth="12"
                strokeLinecap="round"
                style={{
                  filter: `drop-shadow(0 0 8px ${glowColor})`,
                  transition: "all 120ms linear",
                }}
              />
            )}

            {/* Animated Needle Pointer (while running or after test) */}
            {(running || phase === "done") && (
              <g style={{ transition: "all 120ms linear" }}>
                <line
                  x1={cx}
                  y1={cy}
                  x2={needleTip.x}
                  y2={needleTip.y}
                  stroke={isUpload ? "#c084fc" : "#22d3ee"}
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  opacity="0.7"
                />
                <circle
                  cx={cx}
                  cy={cy}
                  r="4"
                  fill={isUpload ? "#c084fc" : "#22d3ee"}
                />
              </g>
            )}
          </svg>

          {/* Center Interactive Readout / GO Button */}
          <div className="absolute inset-0 flex flex-col items-center justify-center pt-5">
            {phase === "idle" ? (
              <button
                type="button"
                onClick={handleStart}
                className="group w-28 h-28 rounded-full border-2 border-cyan-400/50 hover:border-emerald-400 bg-[#09090B]/90 shadow-[0_0_32px_rgba(34,211,238,0.18)] hover:shadow-[0_0_40px_rgba(16,185,129,0.35)] flex flex-col items-center justify-center transition-all duration-200 active:scale-95 cursor-pointer"
              >
                <span
                  className="text-2xl font-bold tracking-wider text-zinc-100 group-hover:text-emerald-300 transition-colors"
                  style={{ fontFamily: "var(--font-display)" }}
                >
                  GO
                </span>
                <span className="text-[10px] font-mono text-zinc-500 mt-0.5 uppercase">
                  Speedtest
                </span>
              </button>
            ) : (
              <div className="text-center mt-10">
                <span
                  className={`text-[10px] font-mono uppercase tracking-[0.16em] ${
                    phase === "upload"
                      ? "text-violet-400"
                      : phase === "download"
                      ? "text-cyan-400"
                      : phase === "ping"
                      ? "text-emerald-400 animate-pulse"
                      : "text-zinc-400"
                  }`}
                >
                  {phase === "ping"
                    ? "Measuring Ping..."
                    : phase === "download"
                    ? "Testing Download"
                    : phase === "upload"
                    ? "Testing Upload"
                    : "Download Peak"}
                </span>

                <div className="text-4xl font-bold font-mono tabular-nums tracking-tight text-zinc-100 leading-none mt-1">
                  {phase === "ping"
                    ? pingMs !== null
                      ? pingMs.toFixed(1)
                      : "—"
                    : liveMbps.toFixed(1)}
                </div>
                <span className="text-[11px] font-mono text-zinc-500">
                  {phase === "ping" ? "ms" : "Mbps"}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Live Curve + Server Bar + Test Again Button */}
        <div className="w-full max-w-md space-y-3 mt-1">
          {activeCurve.length > 1 && (
            <div className="h-10 px-2">
              <Sparkline
                data={activeCurve}
                strokeColor={isUpload ? "#a78bfa" : "#22d3ee"}
                fillColor={
                  isUpload
                    ? "rgba(167, 139, 250, 0.14)"
                    : "rgba(34, 211, 238, 0.14)"
                }
              />
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/[0.06] text-[11.5px]">
            <div className="flex items-center gap-1.5 text-zinc-400 min-w-0">
              <Globe className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
              <span className="truncate">{server}</span>
            </div>

            {phase === "done" && (
              <button
                type="button"
                onClick={handleStart}
                disabled={running}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white/[0.05] hover:bg-emerald-500/20 hover:text-emerald-300 text-zinc-200 border border-white/[0.08] transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Test Again</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
