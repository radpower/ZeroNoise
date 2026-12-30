import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { X } from "lucide-react";

const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

interface MonitorTestModalProps {
  open: boolean;
  onClose: () => void;
}

type TestMode = "pixels" | "bleed" | "gradient" | "motion";

const PIXEL_COLORS = [
  { name: "Pure Black (#000000)", bg: "#000000", darkText: false },
  { name: "Pure White (#FFFFFF)", bg: "#FFFFFF", darkText: true },
  { name: "Pure Red (#FF0000)", bg: "#FF0000", darkText: false },
  { name: "Pure Green (#00FF00)", bg: "#00FF00", darkText: true },
  { name: "Pure Blue (#0000FF)", bg: "#0000FF", darkText: false },
  { name: "Cyan (#00FFFF)", bg: "#00FFFF", darkText: true },
  { name: "Magenta (#FF00FF)", bg: "#FF00FF", darkText: false },
  { name: "Yellow (#FFFF00)", bg: "#FFFF00", darkText: true },
];

const BLEED_GRAYS = [
  { name: "0% Pure Black (OLED Off / IPS Glow)", bg: "#000000" },
  { name: "5% Near-Black (Banding & Bleed)", bg: "#0D0D0D" },
  { name: "10% Dark Gray Uniformity", bg: "#1A1A1A" },
  { name: "25% Mid-Dark Gray", bg: "#404040" },
  { name: "50% Neutral Gray", bg: "#808080" },
];

export function MonitorTestModal({ open, onClose }: MonitorTestModalProps) {
  const [mode, setMode] = useState<TestMode>("pixels");
  const [colorIdx, setColorIdx] = useState(0);
  const [grayIdx, setGrayIdx] = useState(0);
  const [hudVisible, setHudVisible] = useState(true);
  const [measuredHz, setMeasuredHz] = useState(0);
  const [frameMs, setFrameMs] = useState(0);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hudTimerRef = useRef<number | null>(null);

  // Enter true fullscreen when opened and cleanly restore native Tauri window state on exit
  useEffect(() => {
    if (!open) return;
    setHudVisible(true);

    let wasMaximized = false;
    let enteredNativeFs = false;

    if (isTauriRuntime()) {
      const win = getCurrentWindow();
      win
        .isMaximized()
        .then((m) => {
          wasMaximized = m;
          return win.setFullscreen(true);
        })
        .then(() => {
          enteredNativeFs = true;
        })
        .catch(() => {
          const el = document.documentElement;
          if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
        });
    } else {
      const el = document.documentElement;
      if (el.requestFullscreen) {
        el.requestFullscreen().catch(() => {});
      }
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      } else if (e.key === "1") {
        setMode("pixels");
      } else if (e.key === "2") {
        setMode("bleed");
      } else if (e.key === "3") {
        setMode("gradient");
      } else if (e.key === "4") {
        setMode("motion");
      } else if (e.key === " " || e.key === "ArrowRight") {
        e.preventDefault();
        setColorIdx((i) => (i + 1) % PIXEL_COLORS.length);
        setGrayIdx((i) => (i + 1) % BLEED_GRAYS.length);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        setColorIdx((i) => (i - 1 + PIXEL_COLORS.length) % PIXEL_COLORS.length);
        setGrayIdx((i) => (i - 1 + BLEED_GRAYS.length) % BLEED_GRAYS.length);
      }
    };

    const onFsChange = () => {
      if (!enteredNativeFs && !document.fullscreenElement && open) {
        onClose();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("fullscreenchange", onFsChange);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("fullscreenchange", onFsChange);
      if (hudTimerRef.current !== null) {
        window.clearTimeout(hudTimerRef.current);
        hudTimerRef.current = null;
      }
      if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
      if (isTauriRuntime()) {
        const win = getCurrentWindow();
        win
          .setFullscreen(false)
          .then(() => {
            if (!wasMaximized) {
              return win.unmaximize().catch(() => {});
            }
          })
          .catch(() => {});
      }
    };
  }, [open, onClose]);

  // Smooth UFO-style motion blur & live Hz verification canvas loop
  useEffect(() => {
    if (!open || mode !== "motion") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;
    let lastTs = performance.now();
    let frameCount = 0;
    let fpsWindowStart = lastTs;
    const speeds = [480, 960, 1440]; // px/sec
    const positions = [0, 0, 0];

    let cssW = window.innerWidth;
    let cssH = window.innerHeight;
    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      cssW = window.innerWidth;
      cssH = window.innerHeight;
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    const draw = (now: number) => {
      const dt = Math.min((now - lastTs) / 1000, 0.05);
      lastTs = now;
      frameCount += 1;

      if (now - fpsWindowStart >= 450) {
        const elapsed = now - fpsWindowStart;
        const hz = Math.round((frameCount * 1000) / elapsed);
        setMeasuredHz(hz);
        setFrameMs(Math.round((elapsed / frameCount) * 10) / 10);
        frameCount = 0;
        fpsWindowStart = now;
      }

      const w = cssW;
      const h = cssH;
      ctx.fillStyle = "#090B10";
      ctx.fillRect(0, 0, w, h);

      // Subtle vertical reference grid for tracking ghosting trails
      ctx.strokeStyle = "rgba(255,255,255,0.04)";
      ctx.lineWidth = 1;
      for (let gx = 0; gx < w; gx += 64) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, h);
        ctx.stroke();
      }

      const laneHeight = h / 4;
      speeds.forEach((spd, idx) => {
        positions[idx] = (positions[idx] + spd * dt) % (w + 160);
        const y = laneHeight * (idx + 1);
        const x = positions[idx] - 80;

        // Track line
        ctx.fillStyle = "rgba(255,255,255,0.03)";
        ctx.fillRect(0, y - 34, w, 68);

        // Speed label
        ctx.fillStyle = "rgba(161,161,170,0.85)";
        ctx.font = "600 12px monospace";
        ctx.fillText(`${spd} px/s`, 24, y - 42);

        // High-contrast UFO / Motion target sprite
        ctx.fillStyle = "#10B981";
        ctx.beginPath();
        ctx.roundRect(x, y - 16, 72, 32, 10);
        ctx.fill();

        // Crisp inner white + cyan bars to expose LCD overdrive inverse ghosting
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(x + 12, y - 10, 10, 20);
        ctx.fillStyle = "#06B6D4";
        ctx.fillRect(x + 30, y - 10, 12, 20);
        ctx.fillStyle = "#09090B";
        ctx.fillRect(x + 50, y - 10, 10, 20);
      });

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
    };
  }, [open, mode]);

  if (!open) return null;

  const bumpHud = () => {
    setHudVisible(true);
    if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
    hudTimerRef.current = window.setTimeout(() => setHudVisible(false), 3000);
  };

  const activePixel = PIXEL_COLORS[colorIdx];
  const activeGray = BLEED_GRAYS[grayIdx];

  return createPortal(
    <div
      onMouseMove={bumpHud}
      onClick={() => {
        if (mode === "pixels") {
          setColorIdx((i) => (i + 1) % PIXEL_COLORS.length);
        } else if (mode === "bleed") {
          setGrayIdx((i) => (i + 1) % BLEED_GRAYS.length);
        }
      }}
      className="fixed inset-0 z-[110] select-none overflow-hidden"
      style={{
        backgroundColor:
          mode === "pixels"
            ? activePixel.bg
            : mode === "bleed"
            ? activeGray.bg
            : "#090B10",
      }}
    >
      {/* Mode 3: Fullscreen Color Gradient & Banding Check */}
      {mode === "gradient" && (
        <div className="w-full h-full flex flex-col">
          <div
            className="flex-1"
            style={{
              background: "linear-gradient(90deg, #000000 0%, #FFFFFF 100%)",
            }}
          />
          <div
            className="flex-1"
            style={{
              background: "linear-gradient(90deg, #000000 0%, #FF0000 100%)",
            }}
          />
          <div
            className="flex-1"
            style={{
              background: "linear-gradient(90deg, #000000 0%, #00FF00 100%)",
            }}
          />
          <div
            className="flex-1"
            style={{
              background: "linear-gradient(90deg, #000000 0%, #0000FF 100%)",
            }}
          />
          <div
            className="flex-1"
            style={{
              background:
                "linear-gradient(90deg, #FF0000, #FFFF00, #00FF00, #00FFFF, #0000FF, #FF00FF, #FF0000)",
            }}
          />
        </div>
      )}

      {/* Mode 4: Motion Blur / Ghosting UFO Canvas */}
      {mode === "motion" && (
        <canvas ref={canvasRef} className="w-full h-full block" />
      )}

      {/* Floating Auto-Hiding Control HUD */}
      <div
        onClick={(e) => e.stopPropagation()}
        className={`fixed top-5 left-1/2 -translate-x-1/2 z-[110] transition-opacity duration-300 ${
          hudVisible ? "opacity-100" : "opacity-0 pointer-events-none"
        }`}
      >
        <div className="flex flex-wrap items-center gap-2 px-3 py-2 rounded-2xl bg-[#0B0B0F]/92 border border-white/15 shadow-2xl backdrop-blur-md text-zinc-100">
          {(
            [
              { id: "pixels" as const, label: "1. Dead Pixels" },
              { id: "bleed" as const, label: "2. Bleed / Gray" },
              { id: "gradient" as const, label: "3. Banding" },
              { id: "motion" as const, label: "4. UFO Motion & Hz" },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setMode(t.id)}
              className={`px-3 py-1.5 rounded-xl text-[12px] font-medium transition-colors cursor-pointer ${
                mode === t.id
                  ? "bg-emerald-500 text-zinc-950 font-semibold"
                  : "bg-white/[0.06] hover:bg-white/[0.12] text-zinc-200"
              }`}
            >
              {t.label}
            </button>
          ))}

          <div className="h-5 w-px bg-white/10 mx-1" />

          <span className="text-[11.5px] font-mono text-zinc-300 px-1.5">
            {mode === "pixels"
              ? `${activePixel.name} · Click/Space`
              : mode === "bleed"
              ? `${activeGray.name} · Click/Space`
              : mode === "gradient"
              ? "8-bit / 10-bit Smooth Gradient"
              : `Live: ${measuredHz} Hz (${frameMs} ms)`}
          </span>

          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[12px] font-medium bg-rose-500/20 hover:bg-rose-500/35 border border-rose-500/30 text-rose-200 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            <span>Exit (Esc)</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
