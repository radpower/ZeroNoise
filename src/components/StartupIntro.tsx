import { useCallback, useEffect, useRef, useState } from "react";
import { ZeroNoiseLogo } from "./ZeroNoiseLogo";

interface StartupIntroProps {
  onFinish: () => void;
}

export function StartupIntro({ onFinish }: StartupIntroProps) {
  const [exiting, setExiting] = useState(false);
  const finishedRef = useRef(false);

  const complete = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    onFinish();
  }, [onFinish]);

  useEffect(() => {
    if (
      typeof document !== "undefined" &&
      (document.documentElement.dataset.reducedMotion === "true" ||
        document.visibilityState === "hidden")
    ) {
      complete();
      return;
    }

    let exitTimer: number | null = null;
    const startExitTimer = window.setTimeout(() => {
      setExiting(true);
      exitTimer = window.setTimeout(complete, 320);
    }, 1150);

    const handleSkip = () => {
      complete();
    };

    window.addEventListener("keydown", handleSkip, { once: true });
    return () => {
      window.clearTimeout(startExitTimer);
      if (exitTimer !== null) window.clearTimeout(exitTimer);
      window.removeEventListener("keydown", handleSkip);
    };
  }, [complete]);

  return (
    <div
      role="presentation"
      onClick={complete}
      style={{
        opacity: exiting ? 0 : 1,
        transform: exiting ? "scale(1.04)" : "scale(1)",
        filter: exiting ? "blur(6px)" : "blur(0px)",
        transition:
          "opacity 320ms cubic-bezier(0.16, 1, 0.3, 1), transform 320ms cubic-bezier(0.16, 1, 0.3, 1), filter 320ms cubic-bezier(0.16, 1, 0.3, 1)",
      }}
      className="fixed inset-0 z-[120] bg-[#09090B] flex items-center justify-center select-none overflow-hidden cursor-pointer"
    >
      {/* Ambient radial accent pulse behind center */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute w-[420px] h-[420px] rounded-full"
        style={{
          background:
            "radial-gradient(circle, color-mix(in srgb, var(--color-emerald-500) 20%, transparent) 0%, transparent 68%)",
          animation: "introRingPulse 1200ms cubic-bezier(0.16, 1, 0.3, 1) both",
        }}
      />

      {/* Center Brand Choreography */}
      <div className="relative z-10 flex flex-col items-center">
        <div className="relative flex items-center justify-center">
          {/* Expanding accent halo ring */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -inset-3 rounded-2xl border border-emerald-400/40"
            style={{
              boxShadow:
                "0 0 28px color-mix(in srgb, var(--color-emerald-400) 32%, transparent)",
              animation:
                "introRingPulse 920ms cubic-bezier(0.16, 1, 0.3, 1) 100ms both",
            }}
          />

          {/* Spring logo entrance */}
          <div
            style={{
              animation:
                "introLogoIn 580ms cubic-bezier(0.34, 1.45, 0.64, 1) both",
            }}
          >
            <ZeroNoiseLogo size={64} />
          </div>
        </div>

        {/* Crisp expanding light-beam hairline */}
        <div
          aria-hidden="true"
          className="mt-6 w-56 h-px bg-gradient-to-r from-transparent via-emerald-400/80 to-transparent origin-center"
          style={{
            animation: "introBeam 620ms cubic-bezier(0.16, 1, 0.3, 1) 200ms both",
          }}
        />

        {/* Animated tracking title reveal */}
        <h1
          className="mt-4 text-[22px] font-bold uppercase text-zinc-100"
          style={{
            fontFamily: "var(--font-display)",
            animation:
              "introTextReveal 620ms cubic-bezier(0.16, 1, 0.3, 1) 260ms both",
          }}
        >
          ZERONOISE
        </h1>

        {/* Subtitle fade-in */}
        <p
          className="mt-1.5 text-[10.5px] font-mono uppercase tracking-[0.26em] text-zinc-400"
          style={{
            animation:
              "introTextReveal 540ms cubic-bezier(0.16, 1, 0.3, 1) 420ms both",
          }}
        >
          ZERO NOISE · PURE PERFORMANCE
        </p>
      </div>
    </div>
  );
}
