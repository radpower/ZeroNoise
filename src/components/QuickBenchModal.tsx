import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Flame,
  Loader2,
  Play,
  X,
} from "lucide-react";
import type { QuickBenchResult } from "../types/system";

interface QuickBenchModalProps {
  open: boolean;
  onClose: () => void;
  onNotify: (kind: "success" | "info" | "error", text: string) => void;
}

const PREV_BENCH_KEY = "zeronoise_prev_bench_v1";

const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

function loadPrevBench(): QuickBenchResult | null {
  try {
    const raw = localStorage.getItem(PREV_BENCH_KEY);
    return raw ? (JSON.parse(raw) as QuickBenchResult) : null;
  } catch {
    return null;
  }
}

export function QuickBenchModal({
  open,
  onClose,
  onNotify,
}: QuickBenchModalProps) {
  const [running, setRunning] = useState(false);
  const [current, setCurrent] = useState<QuickBenchResult | null>(null);
  const [previous, setPrevious] = useState<QuickBenchResult | null>(() =>
    loadPrevBench()
  );

  if (!open) return null;

  const handleRun = async () => {
    if (!isTauriRuntime() || running) return;
    setRunning(true);
    try {
      const prevSnapshot = current ?? previous;
      const res = await invoke<QuickBenchResult>("run_quick_benchmark");
      if (prevSnapshot) setPrevious(prevSnapshot);
      setCurrent(res);
      try {
        localStorage.setItem(PREV_BENCH_KEY, JSON.stringify(res));
      } catch {
        // ignore
      }
      onNotify(
        "success",
        `Quick Benchmark done: ${res.singleCoreScore} SC / ${res.multiCoreScore} MC / ${res.memoryBandwidthGbs} GB/s RAM.`
      );
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Quick Benchmark failed."
      );
    } finally {
      setRunning(false);
    }
  };

  const renderDelta = (nowVal: number, prevVal?: number) => {
    if (!prevVal || prevVal <= 0) return null;
    const pct = ((nowVal - prevVal) / prevVal) * 100;
    if (Math.abs(pct) < 0.2) return null;
    const up = pct > 0;
    return (
      <span
        className={`text-[11px] font-mono font-semibold ${
          up ? "text-emerald-400" : "text-rose-400"
        }`}
      >
        {up ? `+${pct.toFixed(1)}%` : `${pct.toFixed(1)}%`}
      </span>
    );
  };

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !running) onClose();
      }}
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 animate-pop-in"
    >
      <div className="w-full max-w-lg rounded-2xl bg-[#0D0D11] border border-white/[0.1] shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/[0.07] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Flame className="w-4.5 h-4.5 text-emerald-400" />
            <div>
              <h2 className="text-[15px] font-semibold text-zinc-100">
                Quick CPU &amp; Memory Benchmark
              </h2>
              <p className="text-[11.5px] text-zinc-400">
                2.2-second native Rust test to compare performance before &amp;
                after Focus Mode.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={running}
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {current ? (
            <>
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-xl p-3.5 bg-white/[0.02] border border-white/[0.07]">
                  <div className="text-[10.5px] uppercase tracking-wider text-zinc-500">
                    Single-Core
                  </div>
                  <div className="text-[22px] font-mono font-bold text-zinc-100 mt-1">
                    {current.singleCoreScore}
                  </div>
                  <div className="mt-0.5">
                    {renderDelta(
                      current.singleCoreScore,
                      previous?.singleCoreScore
                    )}
                  </div>
                </div>
                <div className="rounded-xl p-3.5 bg-white/[0.02] border border-white/[0.07]">
                  <div className="text-[10.5px] uppercase tracking-wider text-zinc-500">
                    Multi-Core
                  </div>
                  <div className="text-[22px] font-mono font-bold text-emerald-400 mt-1">
                    {current.multiCoreScore}
                  </div>
                  <div className="mt-0.5">
                    {renderDelta(
                      current.multiCoreScore,
                      previous?.multiCoreScore
                    )}
                  </div>
                </div>
                <div className="rounded-xl p-3.5 bg-white/[0.02] border border-white/[0.07]">
                  <div className="text-[10.5px] uppercase tracking-wider text-zinc-500">
                    RAM Speed
                  </div>
                  <div className="text-[22px] font-mono font-bold text-cyan-400 mt-1">
                    {current.memoryBandwidthGbs.toFixed(1)}
                    <span className="text-[11px] font-normal text-zinc-400 ml-1">
                      GB/s
                    </span>
                  </div>
                  <div className="mt-0.5">
                    {renderDelta(
                      current.memoryBandwidthGbs,
                      previous?.memoryBandwidthGbs
                    )}
                  </div>
                </div>
              </div>

              <div
                className={`rounded-xl px-3.5 py-2.5 border flex items-start gap-2.5 text-[12px] ${
                  current.thermalWarning
                    ? "bg-amber-500/10 border-amber-500/30 text-amber-200"
                    : "bg-emerald-500/10 border-emerald-500/25 text-emerald-200"
                }`}
              >
                {current.thermalWarning ? (
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                )}
                <span>{current.summary}</span>
              </div>
            </>
          ) : (
            <div className="rounded-xl p-6 bg-white/[0.02] border border-white/[0.06] text-center space-y-2">
              <Cpu className="w-7 h-7 text-emerald-400 mx-auto" />
              <div className="text-[13.5px] font-medium text-zinc-200">
                Ready to benchmark Single-Core, Multi-Core &amp; RAM Bandwidth
              </div>
              <p className="text-[11.5px] text-zinc-500">
                Runs safely in ~2.2 seconds. Results are saved locally so you
                can compare before and after enabling Focus Mode.
              </p>
            </div>
          )}

          <div className="flex items-center justify-between gap-3">
            <span className="text-[11px] font-mono text-zinc-500">
              {previous
                ? `Last saved: ${previous.singleCoreScore} SC / ${previous.multiCoreScore} MC / ${previous.memoryBandwidthGbs.toFixed(1)} GB/s`
                : "No previous baseline yet"}
            </span>
            <button
              type="button"
              onClick={handleRun}
              disabled={running}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-[12.5px] font-semibold bg-emerald-500 hover:bg-emerald-400 text-zinc-950 transition-colors cursor-pointer disabled:opacity-60"
            >
              {running ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Play className="w-3.5 h-3.5 fill-current" />
              )}
              <span>
                {running
                  ? "Benchmarking (~2.2s)..."
                  : current
                  ? "Run Again"
                  : "Start Quick Bench"}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
