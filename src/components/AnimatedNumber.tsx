import { useEffect, useRef, useState } from "react";

interface AnimatedNumberProps {
  value: number;
  decimals?: number;
  durationMs?: number;
  formatLocale?: boolean;
  suffix?: string;
}

export function AnimatedNumber({
  value,
  decimals = 0,
  durationMs = 520,
  formatLocale = false,
  suffix = "",
}: AnimatedNumberProps) {
  const [display, setDisplay] = useState(value);
  const fromRef = useRef(value);

  useEffect(() => {
    const reduced =
      typeof document !== "undefined" &&
      document.documentElement.dataset.reducedMotion === "true";
    if (reduced || durationMs <= 0) {
      fromRef.current = value;
      setDisplay(value);
      return;
    }

    const startVal = fromRef.current;
    const delta = value - startVal;
    if (Math.abs(delta) < 0.001) {
      setDisplay(value);
      return;
    }

    const startTs = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const t = Math.min(1, (now - startTs) / durationMs);
      // Smooth ease-out-expo curve
      const eased = t === 1 ? 1 : 1 - Math.pow(2, -10 * t);
      const cur = startVal + delta * eased;
      setDisplay(cur);
      if (t < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        fromRef.current = value;
        setDisplay(value);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [value, durationMs]);

  const formatted =
    decimals > 0
      ? display.toFixed(decimals)
      : formatLocale
      ? Math.round(display).toLocaleString()
      : String(Math.round(display));

  return (
    <>
      {formatted}
      {suffix}
    </>
  );
}
