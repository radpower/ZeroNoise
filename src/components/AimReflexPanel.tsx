import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Check, Copy, Crosshair, RotateCcw, Zap } from "lucide-react";
import type { UserRecordsData } from "../types/system";

const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

interface GameYawDef {
  id: string;
  name: string;
  yaw: number; // degrees per mouse count at sensitivity = 1.0
}

const FPS_GAMES: GameYawDef[] = [
  { id: "cs2", name: "CS2 / Source / Apex", yaw: 0.022 },
  { id: "valorant", name: "VALORANT", yaw: 0.07 },
  { id: "fortnite", name: "Fortnite (%)", yaw: 0.005555 },
  { id: "ow2", name: "Overwatch 2 / CoD", yaw: 0.0066 },
  { id: "r6", name: "Rainbow Six Siege", yaw: 0.005729578 },
  { id: "pubg", name: "PUBG / Battlefield", yaw: 0.002222 },
];

const BEST_REACTION_KEY = "zeronoise_best_reaction_ms_v1";

export function AimReflexPanel() {
  // 1. Cross-Game Sensitivity Converter
  const [fromGame, setFromGame] = useState("cs2");
  const [toGame, setToGame] = useState("valorant");
  const [dpi, setDpi] = useState(800);
  const [sens, setSens] = useState("1.0");
  const [copiedSens, setCopiedSens] = useState(false);

  const sensMath = useMemo(() => {
    const src = FPS_GAMES.find((g) => g.id === fromGame) ?? FPS_GAMES[0];
    const dst = FPS_GAMES.find((g) => g.id === toGame) ?? FPS_GAMES[1];
    const sVal = Math.max(0.0001, Number(sens) || 0);
    const dVal = Math.max(100, dpi || 800);
    const degPerCount = sVal * src.yaw;
    const cm360 = (360 / (dVal * degPerCount)) * 2.54;
    const in360 = cm360 / 2.54;
    const converted = (sVal * src.yaw) / dst.yaw;
    const edpi = Math.round(sVal * dVal);
    const targetEdpi = Math.round(converted * dVal);
    return {
      converted,
      cm360,
      in360,
      edpi,
      targetEdpi,
      allGames: FPS_GAMES.map((g) => ({
        ...g,
        value: (sVal * src.yaw) / g.yaw,
      })),
    };
  }, [fromGame, toGame, dpi, sens]);

  // 2. 5-Round Competitive Reaction Time Benchmark
  const [phase, setPhase] = useState<
    "idle" | "waiting" | "ready" | "early" | "round_done" | "finished"
  >("idle");
  const [rounds, setRounds] = useState<number[]>([]);
  const [lastMs, setLastMs] = useState<number | null>(null);
  const [bestSingle, setBestSingle] = useState<number | null>(null);
  const [bestAvg, setBestAvg] = useState<number | null>(() => {
    try {
      const saved = Number(localStorage.getItem(BEST_REACTION_KEY));
      return Number.isFinite(saved) && saved > 0 ? saved : null;
    } catch {
      return null;
    }
  });
  const timerRef = useRef<number | null>(null);
  const readyAtRef = useRef<number>(0);

  // Load Reaction PB from persistent Rust AppData records.json (survives all app updates!)
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let mounted = true;
    invoke<UserRecordsData>("get_user_records")
      .then((rec) => {
        if (!mounted) return;
        if (rec.reactionBestAvgMs !== null) {
          setBestAvg(rec.reactionBestAvgMs);
        } else {
          // One-time migration if user already had a PB in localStorage
          try {
            const legacy = Number(localStorage.getItem(BEST_REACTION_KEY));
            if (Number.isFinite(legacy) && legacy > 0) {
              invoke<UserRecordsData>("save_reaction_pb", {
                avgMs: Math.round(legacy),
                bestSingleMs: null,
              }).catch(() => {});
            }
          } catch {
            // ignore
          }
        }
        if (rec.reactionBestSingleMs !== null) {
          setBestSingle(rec.reactionBestSingleMs);
        }
      })
      .catch(() => {});

    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, []);

  const scheduleNextRound = () => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
    setPhase("waiting");
    const delay = 1400 + Math.random() * 2400;
    timerRef.current = window.setTimeout(() => {
      readyAtRef.current = performance.now();
      setPhase("ready");
    }, delay);
  };

  const handlePadClick = () => {
    if (phase === "idle" || phase === "finished") {
      setRounds([]);
      setLastMs(null);
      scheduleNextRound();
      return;
    }
    if (phase === "waiting") {
      if (timerRef.current) window.clearTimeout(timerRef.current);
      setPhase("early");
      return;
    }
    if (phase === "early" || phase === "round_done") {
      scheduleNextRound();
      return;
    }
    if (phase === "ready") {
      const delta = Math.max(1, Math.round(performance.now() - readyAtRef.current));
      setLastMs(delta);
      const nextRounds = [...rounds, delta];
      setRounds(nextRounds);
      if (nextRounds.length >= 5) {
        const avg = Math.round(
          nextRounds.reduce((a, b) => a + b, 0) / nextRounds.length
        );
        const fastestSingle = Math.min(...nextRounds);
        if (bestAvg === null || avg < bestAvg) {
          setBestAvg(avg);
          try {
            localStorage.setItem(BEST_REACTION_KEY, String(avg));
          } catch {
            // ignore
          }
        }
        if (bestSingle === null || fastestSingle < bestSingle) {
          setBestSingle(fastestSingle);
        }
        if (isTauriRuntime()) {
          invoke<UserRecordsData>("save_reaction_pb", {
            avgMs: avg,
            bestSingleMs: fastestSingle,
          })
            .then((rec) => {
              if (rec.reactionBestAvgMs !== null) setBestAvg(rec.reactionBestAvgMs);
              if (rec.reactionBestSingleMs !== null) setBestSingle(rec.reactionBestSingleMs);
            })
            .catch(() => {});
        }
        setPhase("finished");
      } else {
        setPhase("round_done");
      }
    }
  };

  const avgMs =
    rounds.length > 0
      ? Math.round(rounds.reduce((a, b) => a + b, 0) / rounds.length)
      : null;

  const tierLabel =
    avgMs === null
      ? "5-round competitive reflex warmup"
      : avgMs < 165
      ? "Esports Pro Reflexes"
      : avgMs < 200
      ? "Competitive Ready"
      : avgMs < 245
      ? "Solid Gaming Reflexes"
      : "Warming Up";

  const handleCopySens = async () => {
    try {
      await navigator.clipboard.writeText(sensMath.converted.toFixed(4));
      setCopiedSens(true);
      window.setTimeout(() => setCopiedSens(false), 1600);
    } catch {
      // ignore
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Cross-Game Sensitivity Converter */}
      <div className="lg:col-span-7 glass-panel rounded-2xl p-5 space-y-4">
        <div className="flex items-center gap-2.5">
          <Crosshair className="w-4 h-4 text-emerald-400" />
          <div>
            <h2 className="text-[14px] font-semibold text-zinc-100">
              Sensitivity, eDPI &amp; cm/360° Converter
            </h2>
            <p className="text-[11.5px] text-zinc-400">
              Preserve identical muscle memory across CS2, VALORANT, Apex,
              Fortnite, OW2, CoD &amp; R6.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div>
            <label className="block text-[10.5px] uppercase tracking-wider text-zinc-500 mb-1">
              From Game
            </label>
            <select
              value={fromGame}
              onChange={(e) => setFromGame(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg bg-[#0D0D11] border border-white/[0.1] text-[12px] text-zinc-100 cursor-pointer"
            >
              {FPS_GAMES.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[10.5px] uppercase tracking-wider text-zinc-500 mb-1">
              In-Game Sens
            </label>
            <input
              type="number"
              step="0.01"
              min="0.01"
              value={sens}
              onChange={(e) => setSens(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg bg-[#0D0D11] border border-white/[0.1] text-[12px] font-mono text-zinc-100"
            />
          </div>
          <div>
            <label className="block text-[10.5px] uppercase tracking-wider text-zinc-500 mb-1">
              Mouse DPI
            </label>
            <input
              type="number"
              step="100"
              min="100"
              max="32000"
              value={dpi}
              onChange={(e) => setDpi(Number(e.target.value) || 800)}
              className="w-full px-2.5 py-1.5 rounded-lg bg-[#0D0D11] border border-white/[0.1] text-[12px] font-mono text-zinc-100"
            />
          </div>
          <div>
            <label className="block text-[10.5px] uppercase tracking-wider text-zinc-500 mb-1">
              Target Game
            </label>
            <select
              value={toGame}
              onChange={(e) => setToGame(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg bg-[#0D0D11] border border-white/[0.1] text-[12px] text-zinc-100 cursor-pointer"
            >
              {FPS_GAMES.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Highlight Result Row */}
        <div className="rounded-xl p-3.5 bg-emerald-500/[0.06] border border-emerald-500/25 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-[10.5px] uppercase tracking-wider text-emerald-400">
              Converted Sensitivity
            </div>
            <div className="flex items-center gap-2 mt-0.5">
              <span className="text-[24px] font-mono font-bold text-zinc-100">
                {sensMath.converted.toFixed(4)}
              </span>
              <button
                type="button"
                onClick={handleCopySens}
                className="p-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-zinc-200 cursor-pointer"
                title="Copy converted sensitivity"
              >
                {copiedSens ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>

          <div className="flex items-center gap-4 font-mono text-[12px]">
            <div>
              <div className="text-[10px] text-zinc-500">cm / 360°</div>
              <div className="text-zinc-100 font-semibold">
                {sensMath.cm360.toFixed(1)} cm
              </div>
            </div>
            <div>
              <div className="text-[10px] text-zinc-500">in / 360°</div>
              <div className="text-zinc-100 font-semibold">
                {sensMath.in360.toFixed(1)}&quot;
              </div>
            </div>
            <div>
              <div className="text-[10px] text-zinc-500">eDPI</div>
              <div className="text-emerald-300 font-semibold">
                {sensMath.edpi} → {sensMath.targetEdpi}
              </div>
            </div>
          </div>
        </div>

        {/* Quick Reference Across All Games */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {sensMath.allGames.map((g) => (
            <div
              key={g.id}
              className="rounded-lg px-2.5 py-2 bg-white/[0.02] border border-white/[0.06] flex items-center justify-between gap-2 text-[11px]"
            >
              <span className="text-zinc-400 truncate">{g.name.split(" / ")[0]}</span>
              <span className="font-mono font-semibold text-zinc-200">
                {g.value.toFixed(3)}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* 5-Round Reflex Reaction Time Benchmark */}
      <div className="lg:col-span-5 glass-panel rounded-2xl p-5 flex flex-col justify-between gap-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Zap className="w-4 h-4 text-amber-400" />
            <div>
              <h2 className="text-[14px] font-semibold text-zinc-100">
                Reflex Reaction Test
              </h2>
              <p className="text-[11px] text-zinc-400">{tierLabel}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              if (timerRef.current) window.clearTimeout(timerRef.current);
              setPhase("idle");
              setRounds([]);
              setLastMs(null);
            }}
            className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.06] text-zinc-400 cursor-pointer"
            title="Reset reflex test"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>

        <button
          type="button"
          onMouseDown={handlePadClick}
          className={`flex-1 min-h-[155px] rounded-2xl border flex flex-col items-center justify-center text-center p-4 transition-colors select-none cursor-pointer ${
            phase === "waiting"
              ? "bg-rose-500/20 border-rose-500/45 text-rose-100"
              : phase === "ready"
              ? "bg-emerald-500 border-emerald-300 text-zinc-950 shadow-[0_0_28px_rgba(16,185,129,0.55)]"
              : phase === "early"
              ? "bg-amber-500/20 border-amber-500/40 text-amber-100"
              : "bg-white/[0.03] hover:bg-white/[0.06] border-white/[0.09] text-zinc-100"
          }`}
        >
          {phase === "idle" && (
            <>
              <div className="text-[15px] font-semibold">Click to Start</div>
              <div className="text-[11.5px] text-zinc-400 mt-1">
                Wait for green, then click as fast as possible (5 rounds)
              </div>
            </>
          )}
          {phase === "waiting" && (
            <>
              <div className="text-[18px] font-bold tracking-wide">
                WAIT FOR GREEN...
              </div>
              <div className="text-[11.5px] opacity-80 mt-1">
                Round {rounds.length + 1} / 5
              </div>
            </>
          )}
          {phase === "ready" && (
            <div className="text-[26px] font-extrabold tracking-tight">
              CLICK NOW!
            </div>
          )}
          {phase === "early" && (
            <>
              <div className="text-[16px] font-bold">Too Early!</div>
              <div className="text-[11.5px] opacity-80 mt-1">
                Click to retry Round {rounds.length + 1}
              </div>
            </>
          )}
          {phase === "round_done" && (
            <>
              <div className="text-[28px] font-mono font-bold text-emerald-400">
                {lastMs} ms
              </div>
              <div className="text-[11.5px] text-zinc-400 mt-1">
                Round {rounds.length} / 5 · Click for next round
              </div>
            </>
          )}
          {phase === "finished" && (
            <>
              <div className="text-[11px] uppercase tracking-wider text-emerald-400">
                5-Round Average
              </div>
              <div className="text-[32px] font-mono font-bold text-zinc-100">
                {avgMs} ms
              </div>
              <div className="text-[11.5px] text-zinc-400 mt-1">
                Click anywhere here to run again
              </div>
            </>
          )}
        </button>

        <div className="flex items-center justify-between text-[11.5px] font-mono text-zinc-400">
          <span>
            Rounds:{" "}
            {rounds.length > 0 ? rounds.map((r) => `${r}`).join(" · ") : "—"}
          </span>
          {bestAvg !== null && (
            <span className="text-emerald-400">
              PB: {bestAvg} ms{bestSingle !== null ? ` (Best ${bestSingle} ms)` : ""}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
