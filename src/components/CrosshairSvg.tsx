import type { CrosshairSettings } from "../types/system";

export const DEFAULT_CROSSHAIR: CrosshairSettings = {
  enabled: false,
  style: "cross",
  color: "#10b981",
  opacity: 95,
  lineLength: 10,
  lineThickness: 2,
  centerGap: 4,
  centerDot: true,
  centerDotSize: 2,
  outlineEnabled: true,
  outlineThickness: 1,
  outlineOpacity: 85,
  circleRadius: 14,
  rotationDeg: 0,
  offsetX: 0,
  offsetY: 0,
  tStyleTopMissing: false,
  presetName: "CS2 Pro Static",
};

interface CrosshairSvgProps {
  settings: CrosshairSettings;
  size?: number;
}

export function CrosshairSvg({ settings, size = 260 }: CrosshairSvgProps) {
  const cx = size / 2;
  const cy = size / 2;
  const op = Math.max(0.1, Math.min(1, settings.opacity / 100));
  const outOp = Math.max(0.1, Math.min(1, settings.outlineOpacity / 100));
  const len = settings.lineLength;
  const thick = settings.lineThickness;
  const gap = settings.centerGap;
  const out = settings.outlineEnabled ? settings.outlineThickness : 0;
  const dotR = settings.centerDotSize / 2;
  const style = settings.style;
  const rot =
    style === "x_cross" ? settings.rotationDeg + 45 : settings.rotationDeg;

  const showTop =
    style !== "t_shape" && !settings.tStyleTopMissing;
  const showCrossArms =
    style === "cross" ||
    style === "t_shape" ||
    style === "x_cross" ||
    style === "circle_dot";
  const showCircle = style === "circle_dot";
  const showChevron = style === "chevron";
  const showDot = settings.centerDot || style === "dot";

  const drawRectArm = (
    key: string,
    x: number,
    y: number,
    w: number,
    h: number
  ) => (
    <g key={key}>
      {out > 0 && (
        <rect
          x={x - out}
          y={y - out}
          width={w + out * 2}
          height={h + out * 2}
          fill="#000000"
          fillOpacity={outOp}
          shapeRendering="crispEdges"
        />
      )}
      <rect
        x={x}
        y={y}
        width={w}
        height={h}
        fill={settings.color}
        fillOpacity={op}
        shapeRendering="crispEdges"
      />
    </g>
  );

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      className="pointer-events-none select-none overflow-visible"
    >
      <g transform={`rotate(${rot} ${cx} ${cy})`}>
        {/* Circle Ring (for Circle + Dot / Shotgun / Sniper styles) */}
        {showCircle && (
          <>
            {out > 0 && (
              <circle
                cx={cx}
                cy={cy}
                r={settings.circleRadius}
                fill="none"
                stroke="#000000"
                strokeOpacity={outOp}
                strokeWidth={thick + out * 2}
              />
            )}
            <circle
              cx={cx}
              cy={cy}
              r={settings.circleRadius}
              fill="none"
              stroke={settings.color}
              strokeOpacity={op}
              strokeWidth={thick}
            />
          </>
        )}

        {/* Cross / T-Shape / X-Cross Arms */}
        {showCrossArms && (
          <>
            {/* Top arm */}
            {showTop &&
              drawRectArm(
                "top",
                cx - thick / 2,
                cy - gap - len,
                thick,
                len
              )}
            {/* Bottom arm */}
            {drawRectArm("bottom", cx - thick / 2, cy + gap, thick, len)}
            {/* Left arm */}
            {drawRectArm("left", cx - gap - len, cy - thick / 2, len, thick)}
            {/* Right arm */}
            {drawRectArm("right", cx + gap, cy - thick / 2, len, thick)}
          </>
        )}

        {/* Tactical Chevron (^) Style */}
        {showChevron && (
          <>
            {out > 0 && (
              <polyline
                points={`${cx - len},${cy + len * 0.85} ${cx},${cy} ${
                  cx + len
                },${cy + len * 0.85}`}
                fill="none"
                stroke="#000000"
                strokeOpacity={outOp}
                strokeWidth={thick + out * 2}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}
            <polyline
              points={`${cx - len},${cy + len * 0.85} ${cx},${cy} ${
                cx + len
              },${cy + len * 0.85}`}
              fill="none"
              stroke={settings.color}
              strokeOpacity={op}
              strokeWidth={thick}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </>
        )}

        {/* Center Dot */}
        {showDot && (
          <>
            {out > 0 && (
              <circle
                cx={cx}
                cy={cy}
                r={dotR + out}
                fill="#000000"
                fillOpacity={outOp}
              />
            )}
            <circle
              cx={cx}
              cy={cy}
              r={dotR}
              fill={settings.color}
              fillOpacity={op}
            />
          </>
        )}
      </g>
    </svg>
  );
}
