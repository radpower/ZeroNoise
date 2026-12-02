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
  fillColor = "rgba(16, 185, 129, 0.14)",
  max = 100,
  height = 40,
}: SparklineProps) {
  const width = 200;

  if (data.length < 2) {
    return (
      <div
        className="w-full flex items-end justify-center text-[10px] font-mono text-zinc-600"
        style={{ height }}
      >
        A recolher telemetria...
      </div>
    );
  }

  const clampedMax = Math.max(max, 1);
  const stepX = width / (data.length - 1);

  const points = data.map((value, idx) => {
    const x = idx * stepX;
    const ratio = Math.min(Math.max(value / clampedMax, 0), 1);
    const y = height - 3 - ratio * (height - 6);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const linePath = `M ${points.join(" L ")}`;
  const areaPath = `${linePath} L ${width},${height} L 0,${height} Z`;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className="w-full overflow-visible"
      style={{ height }}
      aria-hidden="true"
    >
      <path d={areaPath} fill={fillColor} />
      <path
        d={linePath}
        fill="none"
        stroke={strokeColor}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
