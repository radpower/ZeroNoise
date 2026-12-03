import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Keyboard,
  MousePointerClick,
  RotateCcw,
} from "lucide-react";

interface KeyDef {
  code: string;
  label: string;
  w?: string; // Tailwind width class / flex basis
}

const KEYBOARD_ROWS: KeyDef[][] = [
  // Row 0: Function Row
  [
    { code: "Escape", label: "ESC", w: "w-[42px]" },
    { code: "F1", label: "F1", w: "w-[36px] ml-2" },
    { code: "F2", label: "F2", w: "w-[36px]" },
    { code: "F3", label: "F3", w: "w-[36px]" },
    { code: "F4", label: "F4", w: "w-[36px]" },
    { code: "F5", label: "F5", w: "w-[36px] ml-2" },
    { code: "F6", label: "F6", w: "w-[36px]" },
    { code: "F7", label: "F7", w: "w-[36px]" },
    { code: "F8", label: "F8", w: "w-[36px]" },
    { code: "F9", label: "F9", w: "w-[36px] ml-2" },
    { code: "F10", label: "F10", w: "w-[36px]" },
    { code: "F11", label: "F11", w: "w-[36px]" },
    { code: "F12", label: "F12", w: "w-[36px]" },
    { code: "Delete", label: "DEL", w: "w-[44px] ml-2" },
  ],
  // Row 1: Number Row
  [
    { code: "Backquote", label: "`", w: "w-[36px]" },
    { code: "Digit1", label: "1", w: "w-[36px]" },
    { code: "Digit2", label: "2", w: "w-[36px]" },
    { code: "Digit3", label: "3", w: "w-[36px]" },
    { code: "Digit4", label: "4", w: "w-[36px]" },
    { code: "Digit5", label: "5", w: "w-[36px]" },
    { code: "Digit6", label: "6", w: "w-[36px]" },
    { code: "Digit7", label: "7", w: "w-[36px]" },
    { code: "Digit8", label: "8", w: "w-[36px]" },
    { code: "Digit9", label: "9", w: "w-[36px]" },
    { code: "Digit0", label: "0", w: "w-[36px]" },
    { code: "Minus", label: "-", w: "w-[36px]" },
    { code: "Equal", label: "=", w: "w-[36px]" },
    { code: "Backspace", label: "BKSP", w: "w-[74px]" },
  ],
  // Row 2: QWERTY
  [
    { code: "Tab", label: "TAB", w: "w-[54px]" },
    { code: "KeyQ", label: "Q", w: "w-[36px]" },
    { code: "KeyW", label: "W", w: "w-[36px]" },
    { code: "KeyE", label: "E", w: "w-[36px]" },
    { code: "KeyR", label: "R", w: "w-[36px]" },
    { code: "KeyT", label: "T", w: "w-[36px]" },
    { code: "KeyY", label: "Y", w: "w-[36px]" },
    { code: "KeyU", label: "U", w: "w-[36px]" },
    { code: "KeyI", label: "I", w: "w-[36px]" },
    { code: "KeyO", label: "O", w: "w-[36px]" },
    { code: "KeyP", label: "P", w: "w-[36px]" },
    { code: "BracketLeft", label: "[", w: "w-[36px]" },
    { code: "BracketRight", label: "]", w: "w-[36px]" },
    { code: "Backslash", label: "\\", w: "w-[56px]" },
  ],
  // Row 3: ASDF
  [
    { code: "CapsLock", label: "CAPS", w: "w-[64px]" },
    { code: "KeyA", label: "A", w: "w-[36px]" },
    { code: "KeyS", label: "S", w: "w-[36px]" },
    { code: "KeyD", label: "D", w: "w-[36px]" },
    { code: "KeyF", label: "F", w: "w-[36px]" },
    { code: "KeyG", label: "G", w: "w-[36px]" },
    { code: "KeyH", label: "H", w: "w-[36px]" },
    { code: "KeyJ", label: "J", w: "w-[36px]" },
    { code: "KeyK", label: "K", w: "w-[36px]" },
    { code: "KeyL", label: "L", w: "w-[36px]" },
    { code: "Semicolon", label: ";", w: "w-[36px]" },
    { code: "Quote", label: "'", w: "w-[36px]" },
    { code: "Enter", label: "ENTER", w: "w-[86px]" },
  ],
  // Row 4: ZXCV + ArrowUp
  [
    { code: "ShiftLeft", label: "SHIFT", w: "w-[82px]" },
    { code: "KeyZ", label: "Z", w: "w-[36px]" },
    { code: "KeyX", label: "X", w: "w-[36px]" },
    { code: "KeyC", label: "C", w: "w-[36px]" },
    { code: "KeyV", label: "V", w: "w-[36px]" },
    { code: "KeyB", label: "B", w: "w-[36px]" },
    { code: "KeyN", label: "N", w: "w-[36px]" },
    { code: "KeyM", label: "M", w: "w-[36px]" },
    { code: "Comma", label: ",", w: "w-[36px]" },
    { code: "Period", label: ".", w: "w-[36px]" },
    { code: "Slash", label: "/", w: "w-[36px]" },
    { code: "ShiftRight", label: "SHIFT", w: "w-[66px]" },
    { code: "ArrowUp", label: "↑", w: "w-[38px] ml-2" },
  ],
  // Row 5: Bottom Modifiers + Arrows
  [
    { code: "ControlLeft", label: "CTRL", w: "w-[50px]" },
    { code: "MetaLeft", label: "WIN", w: "w-[46px]" },
    { code: "AltLeft", label: "ALT", w: "w-[46px]" },
    { code: "Space", label: "SPACE", w: "w-[224px]" },
    { code: "AltRight", label: "ALT", w: "w-[46px]" },
    { code: "ControlRight", label: "CTRL", w: "w-[50px]" },
    { code: "ArrowLeft", label: "←", w: "w-[38px] ml-2" },
    { code: "ArrowDown", label: "↓", w: "w-[38px]" },
    { code: "ArrowRight", label: "→", w: "w-[38px]" },
  ],
];

const TOTAL_LAYOUT_KEYS = KEYBOARD_ROWS.reduce((acc, r) => acc + r.length, 0);

interface MouseBtnStats {
  clicks: number;
  faults: number;
  lastMs: number | null;
  minGapMs: number | null;
  lastGapMs: number | null;
  flashing: boolean;
}

const INITIAL_BTN: MouseBtnStats = {
  clicks: 0,
  faults: 0,
  lastMs: null,
  minGapMs: null,
  lastGapMs: null,
  flashing: false,
};

const CHATTER_THRESHOLD_MS = 80;

export function InputTestersPanel() {
  // Visual Glowing Keyboard NKRO State
  const [capturingKb, setCapturingKb] = useState(false);
  const [activeKeys, setActiveKeys] = useState<Set<string>>(() => new Set());
  const [testedKeys, setTestedKeys] = useState<Set<string>>(() => new Set());
  const [peakNkro, setPeakNkro] = useState(0);
  const [lastKeyCode, setLastKeyCode] = useState<string>("—");

  // Mouse Double-Click / Chatter Detector State
  const [mouseStats, setMouseStats] = useState<Record<0 | 1 | 2, MouseBtnStats>>({
    0: { ...INITIAL_BTN },
    1: { ...INITIAL_BTN },
    2: { ...INITIAL_BTN },
  });
  const lastClickRef = useRef<Record<0 | 1 | 2, number | null>>({
    0: null,
    1: null,
    2: null,
  });

  useEffect(() => {
    if (!capturingKb) return;

    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const code = e.code;
      setLastKeyCode(code);
      setActiveKeys((prev) => {
        if (prev.has(code)) return prev;
        const next = new Set(prev);
        next.add(code);
        setPeakNkro((p) => Math.max(p, next.size));
        return next;
      });
      setTestedKeys((prev) => {
        if (prev.has(code)) return prev;
        const next = new Set(prev);
        next.add(code);
        return next;
      });
    };

    const onKeyUp = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const code = e.code;
      setActiveKeys((prev) => {
        if (!prev.has(code)) return prev;
        const next = new Set(prev);
        next.delete(code);
        return next;
      });
    };

    const onBlur = () => setActiveKeys(new Set());

    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("blur", onBlur);
    };
  }, [capturingKb]);

  const handleResetKeyboard = useCallback(() => {
    setActiveKeys(new Set());
    setTestedKeys(new Set());
    setPeakNkro(0);
    setLastKeyCode("—");
  }, []);

  const handleMousePadDown = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    const btn = e.button;
    if (btn !== 0 && btn !== 1 && btn !== 2) return;
    const key = btn as 0 | 1 | 2;
    const now = performance.now();
    const prev = lastClickRef.current[key];
    lastClickRef.current[key] = now;
    const gap = prev !== null ? Math.round(now - prev) : null;
    const isFault = gap !== null && gap > 0 && gap < CHATTER_THRESHOLD_MS;

    setMouseStats((curr) => {
      const old = curr[key];
      const nextMin =
        gap !== null
          ? old.minGapMs === null
            ? gap
            : Math.min(old.minGapMs, gap)
          : old.minGapMs;
      return {
        ...curr,
        [key]: {
          clicks: old.clicks + 1,
          faults: old.faults + (isFault ? 1 : 0),
          lastMs: now,
          minGapMs: nextMin,
          lastGapMs: gap,
          flashing: isFault,
        },
      };
    });

    if (isFault) {
      window.setTimeout(() => {
        setMouseStats((curr) => ({
          ...curr,
          [key]: { ...curr[key], flashing: false },
        }));
      }, 650);
    }
  };

  const handleResetMouse = () => {
    lastClickRef.current = { 0: null, 1: null, 2: null };
    setMouseStats({
      0: { ...INITIAL_BTN },
      1: { ...INITIAL_BTN },
      2: { ...INITIAL_BTN },
    });
  };

  const totalFaults =
    mouseStats[0].faults + mouseStats[1].faults + mouseStats[2].faults;
  const totalClicks =
    mouseStats[0].clicks + mouseStats[1].clicks + mouseStats[2].clicks;

  const nkroTier =
    peakNkro >= 10
      ? "Full N-Key Rollover (NKRO)"
      : peakNkro >= 6
      ? "6-Key Rollover (Gaming Ready)"
      : peakNkro > 0
      ? `${peakNkro}-Key Simultaneous`
      : "Press multiple keys together";

  return (
    <div className="space-y-5">
      {/* 1. Interactive Glowing Visual Keyboard NKRO / Ghosting Tester */}
      <div className="glass-panel rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Keyboard className="w-4 h-4 text-emerald-400" />
            <div>
              <h2 className="text-[14px] font-semibold text-zinc-100">
                Keyboard NKRO &amp; Ghosting Tester
              </h2>
              <p className="text-[11.5px] text-zinc-400">
                Keys glow live as you press them. Hold multiple keys to test
                simultaneous rollover without ghosting.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setCapturingKb((v) => !v);
                if (capturingKb) setActiveKeys(new Set());
              }}
              className={`px-3 py-1.5 rounded-lg text-[12px] font-semibold transition-all cursor-pointer ${
                capturingKb
                  ? "bg-emerald-500 text-zinc-950 shadow-[0_0_16px_rgba(16,185,129,0.45)]"
                  : "bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.08] text-zinc-100"
              }`}
            >
              {capturingKb ? "Listening (Click to Stop)" : "Start Keyboard Test"}
            </button>
            <button
              type="button"
              onClick={handleResetKeyboard}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11.5px] bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.06] text-zinc-300 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset</span>
            </button>
          </div>
        </div>

        {/* Live Telemetry Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="rounded-xl px-3 py-2 bg-white/[0.02] border border-white/[0.06]">
            <div className="text-[10.5px] uppercase tracking-wider text-zinc-500">
              Active Now
            </div>
            <div className="text-[18px] font-mono font-bold text-emerald-400 mt-0.5">
              {activeKeys.size}
            </div>
          </div>
          <div className="rounded-xl px-3 py-2 bg-white/[0.02] border border-white/[0.06]">
            <div className="text-[10.5px] uppercase tracking-wider text-zinc-500">
              Peak NKRO
            </div>
            <div className="text-[18px] font-mono font-bold text-cyan-400 mt-0.5">
              {peakNkro}
            </div>
          </div>
          <div className="rounded-xl px-3 py-2 bg-white/[0.02] border border-white/[0.06]">
            <div className="text-[10.5px] uppercase tracking-wider text-zinc-500">
              Tested Keys
            </div>
            <div className="text-[18px] font-mono font-bold text-zinc-100 mt-0.5">
              {testedKeys.size}
              <span className="text-[11px] font-normal text-zinc-500">
                /{TOTAL_LAYOUT_KEYS}
              </span>
            </div>
          </div>
          <div className="rounded-xl px-3 py-2 bg-white/[0.02] border border-white/[0.06]">
            <div className="text-[10.5px] uppercase tracking-wider text-zinc-500">
              Last Key Code
            </div>
            <div className="text-[13px] font-mono font-semibold text-zinc-200 mt-1.5 truncate">
              {lastKeyCode}
            </div>
          </div>
        </div>

        {/* Interactive Glowing Keyboard Layout */}
        <div
          onClick={() => {
            if (!capturingKb) setCapturingKb(true);
          }}
          className={`rounded-2xl p-4 bg-[#07070A] border transition-colors overflow-x-auto select-none ${
            capturingKb
              ? "border-emerald-500/40 shadow-[inset_0_0_24px_rgba(16,185,129,0.06)]"
              : "border-white/[0.07] cursor-pointer hover:border-white/[0.14]"
          }`}
        >
          <div className="min-w-[615px] flex flex-col gap-1.5 items-center">
            {KEYBOARD_ROWS.map((row, rIdx) => (
              <div key={rIdx} className="flex items-center gap-1.5">
                {row.map((k) => {
                  const isActive = activeKeys.has(k.code);
                  const isTested = testedKeys.has(k.code);
                  return (
                    <div
                      key={k.code}
                      className={`${k.w ?? "w-[36px]"} h-[36px] rounded-lg border flex items-center justify-center font-mono text-[10.5px] font-semibold transition-all duration-75 ${
                        isActive
                          ? "bg-emerald-400 text-zinc-950 border-emerald-200 shadow-[0_0_20px_rgba(52,211,153,0.95),0_0_6px_rgba(34,211,238,0.85)] scale-[0.94] -translate-y-[1px]"
                          : isTested
                          ? "bg-emerald-500/18 text-emerald-300 border-emerald-500/40 shadow-[0_0_10px_rgba(16,185,129,0.18)]"
                          : "bg-white/[0.03] text-zinc-400 border-white/[0.08]"
                      }`}
                    >
                      {k.label}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500 px-1">
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]" />
                Active glow
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500/25 border border-emerald-500/50" />
                Tested
              </span>
            </div>
            <span className="font-medium text-emerald-400/90">{nkroTier}</span>
          </div>
        </div>
      </div>

      {/* 2. Mouse Double-Click / Switch Chatter Detector */}
      <div className="glass-panel rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <MousePointerClick className="w-4 h-4 text-cyan-400" />
            <div>
              <h2 className="text-[14px] font-semibold text-zinc-100">
                Mouse Double-Click &amp; Switch Chatter Detector
              </h2>
              <p className="text-[11.5px] text-zinc-400">
                Click repeatedly inside the pad with Left, Right, or Middle
                button. Flags accidental bounces faster than{" "}
                {CHATTER_THRESHOLD_MS} ms.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {totalClicks > 0 && (
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11.5px] font-semibold border ${
                  totalFaults > 0
                    ? "bg-rose-500/15 border-rose-500/30 text-rose-300"
                    : "bg-emerald-500/12 border-emerald-500/25 text-emerald-300"
                }`}
              >
                {totalFaults > 0 ? (
                  <AlertTriangle className="w-3.5 h-3.5" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                )}
                <span>
                  {totalFaults > 0
                    ? `${totalFaults} Chatter Fault${totalFaults === 1 ? "" : "s"}`
                    : "Switches Healthy"}
                </span>
              </span>
            )}
            <button
              type="button"
              onClick={handleResetMouse}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11.5px] bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.06] text-zinc-300 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5 items-stretch">
          <div
            onMouseDown={handleMousePadDown}
            onContextMenu={(e) => e.preventDefault()}
            className={`md:col-span-5 rounded-xl border border-dashed flex flex-col items-center justify-center text-center p-6 select-none cursor-crosshair transition-colors ${
              mouseStats[0].flashing ||
              mouseStats[1].flashing ||
              mouseStats[2].flashing
                ? "bg-rose-500/15 border-rose-400/60"
                : "bg-white/[0.02] hover:bg-white/[0.04] border-white/[0.14]"
            }`}
          >
            <MousePointerClick className="w-6 h-6 text-cyan-400 mb-2" />
            <div className="text-[13px] font-semibold text-zinc-100">
              Click Here to Test Switches
            </div>
            <div className="text-[11px] text-zinc-500 mt-1">
              Left · Middle · Right clicks supported (context menu disabled here)
            </div>
          </div>

          <div className="md:col-span-7 grid grid-cols-3 gap-2.5">
            {(
              [
                { id: 0 as const, name: "Left Button" },
                { id: 1 as const, name: "Middle / Wheel" },
                { id: 2 as const, name: "Right Button" },
              ] as const
            ).map((btn) => {
              const st = mouseStats[btn.id];
              return (
                <div
                  key={btn.id}
                  className={`rounded-xl p-3 border flex flex-col justify-between transition-colors ${
                    st.faults > 0
                      ? "bg-rose-500/[0.06] border-rose-500/30"
                      : "bg-white/[0.02] border-white/[0.06]"
                  }`}
                >
                  <div className="text-[11.5px] font-medium text-zinc-300">
                    {btn.name}
                  </div>
                  <div className="my-2">
                    <div className="text-[20px] font-mono font-bold text-zinc-100">
                      {st.clicks}
                    </div>
                    <div className="text-[10.5px] text-zinc-500">clicks</div>
                  </div>
                  <div className="space-y-0.5 text-[11px] font-mono">
                    <div className="flex justify-between">
                      <span className="text-zinc-500">Min:</span>
                      <span className="text-zinc-300">
                        {st.minGapMs !== null ? `${st.minGapMs}ms` : "—"}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-zinc-500">Faults:</span>
                      <span
                        className={
                          st.faults > 0
                            ? "text-rose-400 font-semibold"
                            : "text-emerald-400"
                        }
                      >
                        {st.faults}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
