import { useId } from "react";

interface SparklineProps {
  data: number[];
  strokeColor?: string;
  fillColor?: string;
  max?: number;
  height?: number;
}

export function Sparkline({
  data,
  strokeColor = "#10b981",
  max = 100,
  height = 40,
}: SparklineProps) {
  const gradId = useId();
  const width = 200;

  if (data.length < 2) {
    return (
      <div
        className="w-full flex items-end justify-center text-[10px] font-mono text-zinc-600"
        style={{ height }}
      >
        Collecting telemetry...
      </div>
    );
  }

  const clampedMax = Math.max(max, 1);
  const stepX = width / (data.length - 1);

  const pts = data.map((value, idx) => {
    const x = idx * stepX;
    const ratio = Math.min(Math.max(value / clampedMax, 0), 1);
    const y = height - 4 - ratio * (height - 8);
    return { x, y };
  });

  // Smooth quadratic Bezier spline through segment midpoints (bounded, no overshoot)
  let linePath = `M ${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
  if (pts.length === 2) {
    linePath += ` L ${pts[1].x.toFixed(1)},${pts[1].y.toFixed(1)}`;
  } else {
    for (let i = 1; i < pts.length - 2; i++) {
      const mx = (pts[i].x + pts[i + 1].x) / 2;
      const my = (pts[i].y + pts[i + 1].y) / 2;
      linePath += ` Q ${pts[i].x.toFixed(1)},${pts[i].y.toFixed(1)} ${mx.toFixed(1)},${my.toFixed(1)}`;
    }
    const prev = pts[pts.length - 2];
    const last = pts[pts.length - 1];
    linePath += ` Q ${prev.x.toFixed(1)},${prev.y.toFixed(1)} ${last.x.toFixed(1)},${last.y.toFixed(1)}`;
  }

  const areaPath = `${linePath} L ${width},${height} L 0,${height} Z`;
  const lastPt = pts[pts.length - 1];
  const dotTopPct = (lastPt.y / height) * 100;

  return (
    <div className="relative w-full" style={{ height }} aria-hidden="true">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        className="w-full h-full overflow-visible block"
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={strokeColor} stopOpacity="0.22" />
            <stop offset="100%" stopColor={strokeColor} stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={areaPath} fill={`url(#${gradId})`} />
        <path
          d={linePath}
          fill="none"
          stroke={strokeColor}
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <span
        className="pointer-events-none absolute right-0 w-1.5 h-1.5 rounded-full -translate-y-1/2 translate-x-1/2"
        style={{
          top: `${dotTopPct.toFixed(2)}%`,
          backgroundColor: strokeColor,
          boxShadow: `0 0 6px ${strokeColor}`,
        }}
      />
    </div>
  );
}
