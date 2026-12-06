import { useEffect, useRef, useState } from "react";

interface AnimatedNumberProps {
  value: number;
  decimals?: number;
  durationMs?: number;
  formatLocale?: boolean;
  suffix?: string;
}

function formatNumber(
  value: number,
  decimals: number,
  formatLocale: boolean
): string {
  return decimals > 0
    ? value.toFixed(decimals)
    : formatLocale
    ? Math.round(value).toLocaleString()
    : String(Math.round(value));
}

function prefersReducedMotion(): boolean {
  if (typeof document !== "undefined" && document.documentElement.dataset.reducedMotion === "true") {
    return true;
  }
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }
  return false;
}

export function AnimatedNumber({
  value,
  decimals = 0,
  durationMs = 520,
  formatLocale = false,
  suffix = "",
}: AnimatedNumberProps) {
  const initialFormatted = formatNumber(value, decimals, formatLocale);
  const [displayText, setDisplayText] = useState(initialFormatted);
  const fromRef = useRef(value);
  const lastFormattedRef = useRef(initialFormatted);

  useEffect(() => {
    const commitText = (next: string) => {
      if (next !== lastFormattedRef.current) {
        lastFormattedRef.current = next;
        setDisplayText(next);
      }
    };

    if (prefersReducedMotion() || durationMs <= 0) {
      fromRef.current = value;
      commitText(formatNumber(value, decimals, formatLocale));
      return;
    }

    const startVal = fromRef.current;
    const delta = value - startVal;
    if (Math.abs(delta) < 0.001) {
      fromRef.current = value;
      commitText(formatNumber(value, decimals, formatLocale));
      return;
    }

    const startTs = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const t = Math.min(1, (now - startTs) / durationMs);
      // Smooth ease-out-expo curve
      const eased = t === 1 ? 1 : 1 - Math.pow(2, -10 * t);
      const cur = startVal + delta * eased;
      fromRef.current = cur;
      commitText(formatNumber(cur, decimals, formatLocale));
      if (t < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        fromRef.current = value;
        commitText(formatNumber(value, decimals, formatLocale));
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [value, decimals, durationMs, formatLocale]);

  return (
    <>
      {displayText}
      {suffix}
    </>
  );
}
