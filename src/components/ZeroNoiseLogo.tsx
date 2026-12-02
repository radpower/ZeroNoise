interface ZeroNoiseLogoProps {
  size?: number;
  activeGlow?: boolean;
}

export function ZeroNoiseLogo({
  size = 26,
  activeGlow = false,
}: ZeroNoiseLogoProps) {
  return (
    <div
      style={{ width: size, height: size }}
      className={`rounded-lg bg-gradient-to-br from-zinc-900 to-[#07070A] border border-emerald-500/35 flex items-center justify-center shrink-0 transition-shadow ${
        activeGlow
          ? "animate-focus-glow border-emerald-400/60"
          : "shadow-[0_0_14px_rgba(16,185,129,0.16)]"
      }`}
    >
      <svg
        width={Math.round(size * 0.78)}
        height={Math.round(size * 0.78)}
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <defs>
          <linearGradient
            id="zn-wave-grad"
            x1="4"
            y1="8"
            x2="28"
            y2="24"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#34D399" />
            <stop offset="100%" stopColor="#22D3EE" />
          </linearGradient>
        </defs>
        <path
          d="M4.5 16L8.2 9.5H16.4L11.2 22.5H19.4L22.2 16H27.2"
          stroke="url(#zn-wave-grad)"
          strokeWidth="2.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="27.2" cy="16" r="2.1" fill="#F4F4F5" />
      </svg>
    </div>
  );
}
