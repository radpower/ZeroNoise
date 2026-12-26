import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  Activity,
  ArrowDown,
  ArrowUp,
  Flame,
  Globe,
  History,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { Sparkline } from "./Sparkline";
import type {
  SpeedtestProgress,
  SpeedtestResult,
  UserRecordsData,
} from "../types/system";

interface SpeedtestHistoryEntry extends SpeedtestResult {
  timestamp: number;
}

const HISTORY_STORAGE_KEY = "zeronoise_speedtest_history_v1";

function loadSpeedtestHistory(): SpeedtestHistoryEntry[] {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 8) : [];
  } catch {
    return [];
  }
}

function saveSpeedtestHistory(entries: SpeedtestHistoryEntry[]) {
  try {
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(entries.slice(0, 8)));
  } catch {
    // ignore storage errors
  }
}

interface OoklaSpeedtestCardProps {
  previewMode?: boolean;
  onNotify: (kind: "success" | "info" | "error", text: string) => void;
}

const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

// Smooth logarithmic scale (0 -> 1000 Mbps)
const SCALE_STOPS = [0, 10, 25, 50, 100, 250, 500, 1000];

function mbpsToProgress(mbps: number): number {
  if (mbps <= 0) return 0;
  for (let i = 1; i < SCALE_STOPS.length; i++) {
    if (mbps <= SCALE_STOPS[i]) {
      const lo = SCALE_STOPS[i - 1];
      const hi = SCALE_STOPS[i];
      const frac = (mbps - lo) / (hi - lo);
      return (i - 1 + frac) / (SCALE_STOPS.length - 1);
    }
  }
  return 1;
}

export function OoklaSpeedtestCard({
  previewMode,
  onNotify,
}: OoklaSpeedtestCardProps) {
  const [running, setRunning] = useState(false);
  const [phase, setPhase] = useState<
    "idle" | "ping" | "download" | "upload" | "done"
  >(previewMode ? "done" : "idle");
  const [phasePct, setPhasePct] = useState(0);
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
  const [history, setHistory] = useState<SpeedtestHistoryEntry[]>(() =>
    loadSpeedtestHistory()
  );
  const [showHistory, setShowHistory] = useState(false);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let active = true;
    let unlistenFn: (() => void) | null = null;

    // Load persistent Speedtest History from Rust AppData records.json (survives updates!)
    invoke<UserRecordsData>("get_user_records")
      .then((rec) => {
        if (active && rec.speedtestHistory && rec.speedtestHistory.length > 0) {
          setHistory(rec.speedtestHistory);
        }
      })
      .catch(() => {});

    listen<SpeedtestProgress>("speedtest-progress", (event) => {
      if (!active) return;
      const p = event.payload;
      setServer(p.server);
      setPhasePct(p.progressPercent);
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
      if (active) {
        unlistenFn = fn;
      } else {
        fn();
      }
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
    setPhasePct(0);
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
      setPhasePct(100);
      const entry: SpeedtestHistoryEntry = { ...res, timestamp: Date.now() };
      setHistory((prev) => {
        const next = [entry, ...prev].slice(0, 12);
        saveSpeedtestHistory(next);
        return next;
      });
      invoke<UserRecordsData>("save_speedtest_record", { entry })
        .then((rec) => {
          if (rec.speedtestHistory) setHistory(rec.speedtestHistory);
        })
        .catch(() => {});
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

  // True 60fps CSS stroke-dashoffset ring geometry (240° sweep)
  const r = 92;
  const fullCirc = 2 * Math.PI * r;
  const arcFraction = 240 / 360;
  const arcLen = fullCirc * arcFraction;
  const norm =
    phase === "ping"
      ? (phasePct / 100) * 0.15
      : phase === "idle"
      ? 0
      : mbpsToProgress(liveMbps);
  const dashOffset = arcLen * (1 - Math.min(Math.max(norm, 0), 1));

  const isUpload = phase === "upload";
  const strokeGrad = isUpload ? "url(#znUlGrad)" : "url(#znDlGrad)";
  const activeCurve = isUpload ? ulCurve : dlCurve;

  return (
    <div className="glass-panel rounded-2xl p-6 space-y-6">
      {/* Main Split: Sleek Minimalist Radial Ring (Left) + Clean Metrics Grid (Right) */}
      <div className="flex flex-col md:flex-row items-center gap-6">
        {/* Left: Silky 60fps OLED Radial Ring */}
        <div className="relative w-[228px] h-[204px] shrink-0 flex items-center justify-center">
          <svg
            viewBox="0 0 220 220"
            className="w-[220px] h-[220px] overflow-visible"
          >
            <defs>
              <linearGradient id="znDlGrad" x1="0%" y1="100%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#10b981" />
                <stop offset="100%" stopColor="#22d3ee" />
              </linearGradient>
              <linearGradient id="znUlGrad" x1="0%" y1="100%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#818cf8" />
                <stop offset="100%" stopColor="#c084fc" />
              </linearGradient>
            </defs>

            {/* Subtle Outer Track Ring (240deg rotated to start at bottom-left 150deg) */}
            <circle
              cx="110"
              cy="110"
              r={r}
              fill="none"
              stroke="rgba(255,255,255,0.065)"
              strokeWidth="10"
              strokeLinecap="round"
              strokeDasharray={`${arcLen} ${fullCirc}`}
              transform="rotate(150 110 110)"
            />

            {/* Smooth GPU-interpolated Active Arc */}
            <circle
              cx="110"
              cy="110"
              r={r}
              fill="none"
              stroke={strokeGrad}
              strokeWidth="10"
              strokeLinecap="round"
              strokeDasharray={`${arcLen} ${fullCirc}`}
              strokeDashoffset={dashOffset}
              transform="rotate(150 110 110)"
              style={{
                transition:
                  "stroke-dashoffset 280ms cubic-bezier(0.22, 1, 0.36, 1), stroke 250ms ease",
                filter:
                  phase !== "idle"
                    ? isUpload
                      ? "drop-shadow(0 0 10px rgba(167,139,250,0.45))"
                      : "drop-shadow(0 0 10px rgba(34,211,238,0.45))"
                    : "none",
              }}
            />
          </svg>

          {/* Center Button / Live Value */}
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            {phase === "idle" ? (
              <button
                type="button"
                onClick={handleStart}
                className="group relative w-28 h-28 rounded-full bg-white/[0.03] hover:bg-emerald-500/12 border border-white/[0.12] hover:border-emerald-400/60 shadow-lg shadow-emerald-500/10 hover:shadow-emerald-500/25 flex flex-col items-center justify-center transition-all duration-200 active:scale-95 cursor-pointer"
              >
                <span
                  className="text-2xl font-bold tracking-wider text-zinc-100 group-hover:text-emerald-300 transition-colors"
                  style={{ fontFamily: "var(--font-display)" }}
                >
                  GO
                </span>
                <span className="text-[10px] font-mono text-zinc-500 uppercase tracking-widest mt-0.5">
                  Start
                </span>
              </button>
            ) : (
              <div className="text-center">
                <span
                  className={`text-[10px] font-mono uppercase tracking-[0.16em] ${
                    phase === "upload"
                      ? "text-violet-400"
                      : phase === "download"
                      ? "text-cyan-400"
                      : phase === "ping"
                      ? "text-emerald-400"
                      : "text-zinc-500"
                  }`}
                >
                  {phase === "ping"
                    ? "Ping"
                    : phase === "download"
                    ? "Download"
                    : phase === "upload"
                    ? "Upload"
                    : "Download"}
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

          {/* Bottom Min/Max Scale Hints */}
          <div className="absolute bottom-2 inset-x-10 flex items-center justify-between text-[10px] font-mono text-zinc-600 pointer-events-none">
            <span>0</span>
            <span>1 Gbps</span>
          </div>
        </div>

        {/* Right: Clean Metrics Grid + Live Curve + Controls */}
        <div className="flex-1 w-full space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div
              className={`rounded-xl px-4 py-3 border transition-colors ${
                phase === "download"
                  ? "bg-cyan-500/[0.07] border-cyan-400/35"
                  : "bg-white/[0.02] border-white/[0.06]"
              }`}
            >
              <div className="flex items-center gap-1.5 text-[11px] text-zinc-400 font-medium">
                <ArrowDown className="w-3.5 h-3.5 text-cyan-400" />
                <span>Download</span>
              </div>
              <p className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-cyan-300">
                {downloadMbps !== null ? downloadMbps.toFixed(1) : "—"}
                <span className="text-[11px] font-normal text-zinc-500 ml-1">
                  Mbps
                </span>
              </p>
            </div>

            <div
              className={`rounded-xl px-4 py-3 border transition-colors ${
                phase === "upload"
                  ? "bg-violet-500/[0.07] border-violet-400/35"
                  : "bg-white/[0.02] border-white/[0.06]"
              }`}
            >
              <div className="flex items-center gap-1.5 text-[11px] text-zinc-400 font-medium">
                <ArrowUp className="w-3.5 h-3.5 text-violet-400" />
                <span>Upload</span>
              </div>
              <p className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-violet-300">
                {uploadMbps !== null ? uploadMbps.toFixed(1) : "—"}
                <span className="text-[11px] font-normal text-zinc-500 ml-1">
                  Mbps
                </span>
              </p>
            </div>

            <div className="rounded-xl px-4 py-2.5 bg-white/[0.02] border border-white/[0.06] flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[11.5px] text-zinc-400">
                <Activity className="w-3.5 h-3.5 text-emerald-400" />
                Ping
              </span>
              <span className="text-[14px] font-semibold font-mono tabular-nums text-zinc-100">
                {pingMs !== null ? `${pingMs.toFixed(1)} ms` : "—"}
              </span>
            </div>

            <div className="rounded-xl px-4 py-2.5 bg-white/[0.02] border border-white/[0.06] flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[11.5px] text-zinc-400">
                <Flame className="w-3.5 h-3.5 text-amber-400" />
                Jitter
              </span>
              <span className="text-[14px] font-semibold font-mono tabular-nums text-zinc-100">
                {jitterMs !== null ? `${jitterMs.toFixed(1)} ms` : "—"}
              </span>
            </div>
          </div>

          {/* Live Curve */}
          <div className="h-11 rounded-xl bg-white/[0.015] border border-white/[0.05] px-2 flex items-center">
            {activeCurve.length > 1 ? (
              <Sparkline
                data={activeCurve}
                strokeColor={isUpload ? "#a78bfa" : "#22d3ee"}
                fillColor={
                  isUpload
                    ? "rgba(167, 139, 250, 0.12)"
                    : "rgba(34, 211, 238, 0.12)"
                }
              />
            ) : (
              <span className="w-full text-center text-[11px] text-zinc-600 font-mono">
                {running
                  ? "Sampling real-wire throughput..."
                  : "Click GO to test real Download, Upload & Ping"}
              </span>
            )}
          </div>

          {/* Server Footer + History Toggle + Retest */}
          <div className="flex items-center justify-between gap-2 text-[11.5px]">
            <div className="flex items-center gap-1.5 text-zinc-400 min-w-0">
              <Globe className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
              <span className="truncate">{server}</span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {history.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowHistory((v) => !v)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] text-zinc-300 border border-white/[0.07] transition-colors cursor-pointer"
                >
                  <History className="w-3 h-3 text-cyan-400" />
                  <span>History ({history.length})</span>
                </button>
              )}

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

      {/* Collapsible Recent Speedtest History */}
      {showHistory && history.length > 0 && (
        <div className="pt-4 border-t border-white/[0.06] space-y-2 animate-view-enter">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
              Recent Speedtests
            </span>
            <button
              type="button"
              onClick={() => {
                setHistory([]);
                saveSpeedtestHistory([]);
                setShowHistory(false);
                if (isTauriRuntime()) {
                  invoke("clear_speedtest_records").catch(() => {});
                }
              }}
              className="inline-flex items-center gap-1 text-[11px] text-zinc-500 hover:text-rose-300 cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
              <span>Clear</span>
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {history.map((item) => (
              <div
                key={item.timestamp}
                className="rounded-xl px-3 py-2 bg-white/[0.02] border border-white/[0.05] flex items-center justify-between text-[11.5px] font-mono tabular-nums"
              >
                <span className="text-zinc-500 text-[10.5px]">
                  {new Date(item.timestamp).toLocaleDateString([], {
                    month: "short",
                    day: "numeric",
                  })}{" "}
                  {new Date(item.timestamp).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
                <div className="flex items-center gap-2.5">
                  <span className="text-emerald-300">
                    {item.pingMs.toFixed(0)}ms
                  </span>
                  <span className="text-cyan-300">
                    ↓{item.downloadMbps.toFixed(0)}
                  </span>
                  <span className="text-violet-300">
                    ↑{item.uploadMbps.toFixed(0)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
