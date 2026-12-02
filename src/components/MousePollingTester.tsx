import { useRef, useState } from "react";
import { Mouse, RotateCcw } from "lucide-react";

export function MousePollingTester() {
  const [testing, setTesting] = useState(false);
  const [currentHz, setCurrentHz] = useState(0);
  const [peakHz, setPeakHz] = useState(0);
  const [avgHz, setAvgHz] = useState(0);
  const [samplesCount, setSamplesCount] = useState(0);

  const timestampsRef = useRef<number[]>([]);
  const hzHistoryRef = useRef<number[]>([]);
  const lastUiUpdateRef = useRef(0);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!testing) return;
    const native = e.nativeEvent;
    const coalesced =
      typeof native.getCoalescedEvents === "function"
        ? native.getCoalescedEvents()
        : [native];

    const now = performance.now();
    const list = timestampsRef.current;

    if (coalesced.length > 0) {
      for (const ev of coalesced) {
        list.push(ev.timeStamp || now);
      }
    } else {
      list.push(now);
    }

    // Keep sliding 500ms window
    const cutoff = now - 500;
    while (list.length > 0 && list[0] < cutoff) {
      list.shift();
    }

    if (now - lastUiUpdateRef.current >= 80 && list.length >= 4) {
      lastUiUpdateRef.current = now;
      const spanMs = Math.max(list[list.length - 1] - list[0], 10);
      const hz = Math.round(((list.length - 1) / spanMs) * 1000);
      if (hz > 0 && hz <= 10000) {
        hzHistoryRef.current.push(hz);
        if (hzHistoryRef.current.length > 40) hzHistoryRef.current.shift();
        const avg = Math.round(
          hzHistoryRef.current.reduce((a, b) => a + b, 0) /
            hzHistoryRef.current.length
        );
        setCurrentHz(hz);
        setPeakHz((prev) => Math.max(prev, hz));
        setAvgHz(avg);
        setSamplesCount((c) => c + coalesced.length);
      }
    }
  };

  const handleReset = () => {
    timestampsRef.current = [];
    hzHistoryRef.current = [];
    setCurrentHz(0);
    setPeakHz(0);
    setAvgHz(0);
    setSamplesCount(0);
  };

  const tierLabel =
    peakHz >= 3200
      ? "Ultra-High Polling (4K–8K Hz)"
      : peakHz >= 850
      ? "Esports Standard (1000 Hz)"
      : peakHz >= 400
      ? "Gaming (500 Hz)"
      : peakHz > 0
      ? "Office / Standard (125–250 Hz)"
      : "Move mouse rapidly in circles inside the pad";

  return (
    <div className="glass-panel rounded-2xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Mouse className="w-4.5 h-4.5 text-emerald-400" />
          <div>
            <h2 className="text-[15px] font-semibold text-zinc-100">
              Mouse Polling Rate Tester (Hz)
            </h2>
            <p className="text-[12px] text-zinc-400">
              Measures real hardware USB report rate using coalesced pointer
              events.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[12px] font-medium bg-white/[0.04] hover:bg-white/[0.09] text-zinc-300 border border-white/[0.08] transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (!testing) handleReset();
              setTesting((v) => !v);
            }}
            className={`px-3.5 py-1.5 rounded-xl text-[12px] font-semibold transition-colors cursor-pointer ${
              testing
                ? "bg-amber-500/20 text-amber-200 border border-amber-500/35"
                : "bg-emerald-500 hover:bg-emerald-400 text-zinc-950"
            }`}
          >
            {testing ? "Stop Test" : "Start Test"}
          </button>
        </div>
      </div>

      {/* Interactive Tracking Pad */}
      <div
        onPointerMove={handlePointerMove}
        className={`rounded-2xl border p-6 text-center transition-all select-none ${
          testing
            ? "bg-emerald-500/[0.04] border-emerald-500/40 cursor-crosshair"
            : "bg-white/[0.015] border-white/[0.06]"
        }`}
      >
        <div className="flex flex-wrap items-center justify-center gap-8">
          <div>
            <span className="text-[10.5px] font-mono uppercase tracking-wider text-zinc-500 block">
              Live Rate
            </span>
            <span className="text-3xl font-bold font-mono tabular-nums text-emerald-300">
              {currentHz}
              <span className="text-sm font-normal text-zinc-500 ml-1">Hz</span>
            </span>
          </div>

          <div className="w-px h-9 bg-white/[0.08]" />

          <div>
            <span className="text-[10.5px] font-mono uppercase tracking-wider text-zinc-500 block">
              Average
            </span>
            <span className="text-2xl font-semibold font-mono tabular-nums text-cyan-300">
              {avgHz}
              <span className="text-xs font-normal text-zinc-500 ml-1">Hz</span>
            </span>
          </div>

          <div className="w-px h-9 bg-white/[0.08]" />

          <div>
            <span className="text-[10.5px] font-mono uppercase tracking-wider text-zinc-500 block">
              Peak
            </span>
            <span className="text-2xl font-semibold font-mono tabular-nums text-zinc-100">
              {peakHz}
              <span className="text-xs font-normal text-zinc-500 ml-1">Hz</span>
            </span>
          </div>
        </div>

        <p className="text-[11.5px] text-zinc-400 mt-4 font-mono">
          {tierLabel}
          {samplesCount > 0 ? ` · ${samplesCount.toLocaleString()} events` : ""}
        </p>
      </div>
    </div>
  );
}
