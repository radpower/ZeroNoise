import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Cpu,
  Flame,
  Gamepad2,
  Monitor,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { AnimatedNumber } from "./AnimatedNumber";
import type {
  CpuBenchMetrics,
  FamousGameCatalogItem,
  MemoryBenchMetrics,
} from "../types/system";

interface GameBenchmarkModalProps {
  open: boolean;
  onClose: () => void;
  cpu: CpuBenchMetrics | null;
  memory: MemoryBenchMetrics | null;
  gpuScore: number | null;
  gpuName: string;
}

interface GameWorkloadProfile {
  cpuWeight: number; // 0..1 (higher = esports CPU-bound like CS2/VALORANT)
  gpuDemand: number; // higher = heavier AAA GPU load (1.0 = esports light, 3.8 = Cyberpunk)
  tag: string;
}

const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

const FALLBACK_POPULAR_GAMES: FamousGameCatalogItem[] = [
  {
    name: "Counter-Strike 2",
    exeName: "cs2.exe",
    coverUrl: "https://cdn.akamai.steamstatic.com/steam/apps/730/header.jpg",
    recommendedProfile: "Competitive FPS",
  },
  {
    name: "VALORANT",
    exeName: "VALORANT-Win64-Shipping.exe",
    coverUrl: "https://images.igdb.com/igdb/image/upload/t_cover_big/co2mvt.jpg",
    recommendedProfile: "Competitive FPS",
  },
  {
    name: "Tom Clancy's Rainbow Six Siege",
    exeName: "RainbowSix.exe",
    coverUrl: "https://cdn.akamai.steamstatic.com/steam/apps/359550/header.jpg",
    recommendedProfile: "Competitive FPS",
  },
  {
    name: "Fortnite",
    exeName: "FortniteClient-Win64-Shipping.exe",
    coverUrl: "https://images.igdb.com/igdb/image/upload/t_cover_big/co2ekt.jpg",
    recommendedProfile: "Competitive FPS",
  },
  {
    name: "Apex Legends",
    exeName: "r5apex.exe",
    coverUrl: "https://cdn.akamai.steamstatic.com/steam/apps/1172470/header.jpg",
    recommendedProfile: "Competitive FPS",
  },
  {
    name: "Cyberpunk 2077",
    exeName: "Cyberpunk2077.exe",
    coverUrl: "https://cdn.akamai.steamstatic.com/steam/apps/1091500/header.jpg",
    recommendedProfile: "Balanced Gaming",
  },
  {
    name: "Grand Theft Auto V",
    exeName: "GTA5.exe",
    coverUrl: "https://cdn.akamai.steamstatic.com/steam/apps/271590/header.jpg",
    recommendedProfile: "Balanced Gaming",
  },
  {
    name: "Marvel Rivals",
    exeName: "Marvel-Win64-Shipping.exe",
    coverUrl: "https://cdn.akamai.steamstatic.com/steam/apps/2767030/header.jpg",
    recommendedProfile: "Competitive FPS",
  },
];

function classifyGameWorkload(name: string): GameWorkloadProfile {
  const n = name.toLowerCase();
  if (
    n.includes("valorant") ||
    n.includes("league of legends") ||
    n.includes("dota 2") ||
    n.includes("rocket league") ||
    n.includes("osu") ||
    n.includes("brawlhalla") ||
    n.includes("roblox") ||
    n.includes("minecraft")
  ) {
    return { cpuWeight: 0.78, gpuDemand: 0.75, tag: "Ultra-Light Esports" };
  }
  if (
    n.includes("counter-strike") ||
    n.includes("rainbow six") ||
    n.includes("overwatch") ||
    n.includes("fortnite") ||
    n.includes("apex") ||
    n.includes("team fortress") ||
    n.includes("pubg") ||
    n.includes("the finals") ||
    n.includes("marvel rivals") ||
    n.includes("call of duty") ||
    n.includes("warzone") ||
    n.includes("rob run") ||
    n.includes("arc raiders")
  ) {
    return { cpuWeight: 0.62, gpuDemand: 1.45, tag: "Competitive Shooter" };
  }
  if (
    n.includes("cyberpunk") ||
    n.includes("alan wake") ||
    n.includes("black myth") ||
    n.includes("red dead") ||
    n.includes("starfield") ||
    n.includes("stalker") ||
    n.includes("monster hunter wilds") ||
    n.includes("flight simulator") ||
    n.includes("hogwarts") ||
    n.includes("helldivers") ||
    n.includes("indiana jones")
  ) {
    return { cpuWeight: 0.28, gpuDemand: 3.35, tag: "Heavy AAA 3D" };
  }
  if (
    n.includes("rust") ||
    n.includes("tarkov") ||
    n.includes("dayz") ||
    n.includes("arma") ||
    n.includes("fivem") ||
    n.includes("gta") ||
    n.includes("battlefield")
  ) {
    return { cpuWeight: 0.55, gpuDemand: 2.25, tag: "Open-World CPU+RAM" };
  }
  return { cpuWeight: 0.42, gpuDemand: 1.95, tag: "Modern 3D Title" };
}

function estimateGpuTierFactor(gpuName: string, gpuScore: number | null): number {
  const g = gpuName.toLowerCase();
  // Real-world relative GPU raster scale (1.0 = GTX 1650 Super / RX 580 baseline)
  if (g.includes("5090") || g.includes("4090")) return 4.6;
  if (g.includes("5080") || g.includes("4080") || g.includes("7900 xtx")) return 3.6;
  if (g.includes("5070 ti") || g.includes("4070 ti") || g.includes("7900 xt")) return 3.0;
  if (g.includes("5070") || g.includes("4070 super") || g.includes("3080") || g.includes("7800 xt")) return 2.55;
  if (g.includes("4070") || g.includes("3070") || g.includes("6800") || g.includes("7700 xt")) return 2.2;
  if (g.includes("4060 ti") || g.includes("3060 ti") || g.includes("6700 xt") || g.includes("2080")) return 1.85;
  if (g.includes("4060") || g.includes("3060") || g.includes("6600 xt") || g.includes("7600") || g.includes("2070")) return 1.55;
  if (g.includes("2060") || g.includes("1660") || g.includes("6600") || g.includes("5600 xt")) return 1.25;
  if (g.includes("1650 super") || g.includes("1060") || g.includes("580")) return 1.0;
  if (g.includes("1650") || g.includes("1050 ti") || g.includes("570")) return 0.78;
  if (g.includes("intel") || g.includes("uhd") || g.includes("radeon(tm) graphics")) return 0.42;
  // Fallback from measured GPU benchmark score
  if (gpuScore && gpuScore > 0) {
    return Math.max(0.5, Math.min(4.2, gpuScore / 1800));
  }
  return 1.2;
}

export function GameBenchmarkModal({
  open,
  onClose,
  cpu,
  memory,
  gpuScore,
  gpuName,
}: GameBenchmarkModalProps) {
  const [catalog, setCatalog] = useState<FamousGameCatalogItem[]>(
    FALLBACK_POPULAR_GAMES
  );
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<FamousGameCatalogItem | null>(null);
  const [resolution, setResolution] = useState<"1080p" | "1440p" | "4k">("1080p");
  const [failedCovers, setFailedCovers] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!open) return;
    if (!isTauriRuntime()) return;
    invoke<FamousGameCatalogItem[]>("get_famous_games_catalog")
      .then((list) => {
        if (list && list.length > 0) {
          setCatalog(list);
          if (!selected) setSelected(list[0]);
        }
      })
      .catch(() => {});
  }, [open, selected]);

  useEffect(() => {
    if (open && !selected && catalog.length > 0) {
      setSelected(catalog[0]);
    }
  }, [open, selected, catalog]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return catalog;
    return catalog.filter(
      (g) =>
        g.name.toLowerCase().includes(q) ||
        g.exeName.toLowerCase().includes(q)
    );
  }, [catalog, query]);

  const fpsEstimate = useMemo(() => {
    if (!selected) return null;
    const prof = classifyGameWorkload(selected.name);
    const gpuPower = estimateGpuTierFactor(gpuName, gpuScore);
    const cpuPower = cpu
      ? Math.max(0.55, Math.min(2.6, (cpu.singleCoreScore / 1050) * 0.65 + (cpu.multiCoreScore / 6500) * 0.35))
      : 1.05;
    const ramFactor = memory
      ? Math.max(0.9, Math.min(1.15, memory.copyGbs / 26))
      : 1.0;

    const resScale =
      resolution === "1080p" ? 1.0 : resolution === "1440p" ? 0.68 : 0.39;

    const presets = [
      { id: "low", label: "Competitive (Low)", mult: 1.48, cpuShift: 0.14 },
      { id: "med", label: "Medium", mult: 1.12, cpuShift: 0.04 },
      { id: "high", label: "High", mult: 0.84, cpuShift: -0.08 },
      { id: "ultra", label: "Ultra", mult: 0.62, cpuShift: -0.16 },
    ].map((p) => {
      const cpuCap = (290 * cpuPower * ramFactor) / Math.pow(prof.gpuDemand, 0.35);
      const gpuCap = (175 * gpuPower * resScale * p.mult) / prof.gpuDemand;
      const wCpu = Math.max(0.15, Math.min(0.85, prof.cpuWeight + p.cpuShift));
      const raw = Math.min(cpuCap, gpuCap * (1 - wCpu * 0.25) + cpuCap * (wCpu * 0.25));
      const avgFps = Math.max(18, Math.min(540, Math.round(raw)));
      const low1Fps = Math.max(12, Math.round(avgFps * (0.72 + ramFactor * 0.05)));
      return { ...p, avgFps, low1Fps };
    });

    const gpuAtHigh = (175 * gpuPower * resScale * 0.84) / prof.gpuDemand;
    const cpuAtHigh = (290 * cpuPower * ramFactor) / Math.pow(prof.gpuDemand, 0.35);
    const bottleneck =
      gpuAtHigh < cpuAtHigh * 0.85
        ? "GPU-Bound"
        : cpuAtHigh < gpuAtHigh * 0.85
        ? "CPU-Bound"
        : "Well Balanced";

    return { prof, presets, bottleneck };
  }, [selected, gpuName, gpuScore, cpu, memory, resolution]);

  if (!open) return null;

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 animate-pop-in"
    >
      <div className="w-full max-w-4xl max-h-[86vh] rounded-3xl bg-[#0B0B10] border border-white/[0.11] shadow-[0_24px_80px_rgba(0,0,0,0.85)] flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-white/[0.07] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
              <Gamepad2 className="w-4.5 h-4.5" />
            </div>
            <div>
              <h2 className="text-[16px] font-bold text-zinc-100">
                Game Benchmark &amp; FPS Estimator ({catalog.length} Games)
              </h2>
              <p className="text-[12px] text-zinc-400">
                Select any title to estimate real-world FPS calibrated to your
                ZeroNoise CPU, RAM &amp; GPU benchmark.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.07] transition-colors cursor-pointer"
          >
            <X className="w-4.5 h-4.5" />
          </button>
        </div>

        {/* Two-Pane Body: Left Scrollable Official Game Banner Picker | Right Live FPS Report */}
        <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-12 overflow-hidden">
          {/* Left Pane: Search + Scrollable Official Game Banners */}
          <div className="md:col-span-5 border-b md:border-b-0 md:border-r border-white/[0.07] flex flex-col min-h-0 max-h-[34vh] md:max-h-none">
            <div className="p-3 border-b border-white/[0.06] shrink-0">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search CS2, VALORANT, R6, Cyberpunk..."
                  className="w-full pl-8.5 pr-3 py-2 rounded-xl bg-white/[0.04] border border-white/[0.08] text-[12.5px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500/50"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-2">
              {filtered.map((game) => {
                const isSelected = selected?.name === game.name;
                const showImg =
                  Boolean(game.coverUrl) && !failedCovers[game.name];
                return (
                  <button
                    key={game.name}
                    type="button"
                    onClick={() => setSelected(game)}
                    className={`group relative w-full h-[64px] rounded-xl overflow-hidden border text-left transition-all duration-200 cursor-pointer ${
                      isSelected
                        ? "border-emerald-400/70 shadow-[0_0_20px_rgba(16,185,129,0.25)] scale-[1.01]"
                        : "border-white/[0.07] hover:border-white/[0.2]"
                    }`}
                  >
                    {showImg ? (
                      <img
                        src={game.coverUrl!}
                        alt={game.name}
                        loading="lazy"
                        onError={() =>
                          setFailedCovers((prev) => ({
                            ...prev,
                            [game.name]: true,
                          }))
                        }
                        className="absolute inset-0 w-full h-full object-cover opacity-55 group-hover:opacity-75 group-hover:scale-105 transition-all duration-300"
                      />
                    ) : (
                      <div className="absolute inset-0 bg-gradient-to-r from-emerald-950/60 to-zinc-900" />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-r from-[#09090B]/95 via-[#09090B]/70 to-transparent" />
                    <div className="relative z-10 h-full px-3.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[13px] font-semibold text-zinc-100 truncate">
                          {game.name}
                        </div>
                        <div className="text-[10.5px] font-mono text-zinc-400 truncate">
                          {game.exeName}
                        </div>
                      </div>
                      {isSelected && (
                        <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)] shrink-0" />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Pane: Selected Game Cinematic Banner & Calibrated FPS Breakdown */}
          <div className="md:col-span-7 overflow-y-auto p-5 space-y-4">
            {selected && fpsEstimate ? (
              <>
                {/* Selected Game Hero Banner */}
                <div className="relative h-[138px] rounded-2xl overflow-hidden border border-white/[0.1]">
                  {selected.coverUrl && !failedCovers[selected.name] ? (
                    <img
                      src={selected.coverUrl}
                      alt={selected.name}
                      className="absolute inset-0 w-full h-full object-cover opacity-75"
                    />
                  ) : (
                    <div className="absolute inset-0 bg-gradient-to-br from-emerald-950/60 via-[#0E0E13] to-cyan-950/40" />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-[#0B0B10] via-[#0B0B10]/50 to-transparent" />
                  <div className="relative z-10 h-full p-4 flex flex-col justify-between">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold bg-black/65 backdrop-blur-md border border-white/15 text-emerald-300">
                        <Sparkles className="w-3 h-3" />
                        {fpsEstimate.prof.tag}
                      </span>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold backdrop-blur-md border ${
                          fpsEstimate.bottleneck === "Well Balanced"
                            ? "bg-emerald-500/20 text-emerald-200 border-emerald-400/35"
                            : "bg-amber-500/20 text-amber-200 border-amber-400/35"
                        }`}
                      >
                        {fpsEstimate.bottleneck}
                      </span>
                    </div>
                    <div>
                      <h3 className="text-[20px] font-bold text-zinc-100 drop-shadow">
                        {selected.name}
                      </h3>
                      <p className="text-[11.5px] text-zinc-300 font-mono">
                        {gpuName || "Detected GPU"} ·{" "}
                        {cpu ? `${cpu.threadsUsed}T CPU` : "Standard CPU"}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Resolution Selector */}
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-[12px] text-zinc-400">
                    <Monitor className="w-4 h-4 text-emerald-400" />
                    <span>Target Display Resolution</span>
                  </div>
                  <div className="inline-flex p-1 rounded-xl bg-white/[0.04] border border-white/[0.08]">
                    {(["1080p", "1440p", "4k"] as const).map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setResolution(r)}
                        className={`px-3 py-1 rounded-lg text-[11.5px] font-mono font-semibold uppercase transition-all cursor-pointer ${
                          resolution === r
                            ? "bg-emerald-500 text-zinc-950"
                            : "text-zinc-400 hover:text-zinc-100"
                        }`}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Estimated FPS Bars Across 4 Graphics Presets */}
                <div className="space-y-2.5">
                  {fpsEstimate.presets.map((p) => {
                    const barPct = Math.min(100, Math.round((p.avgFps / 240) * 100));
                    const colorCls =
                      p.avgFps >= 144
                        ? "from-emerald-500 to-cyan-400"
                        : p.avgFps >= 60
                        ? "from-cyan-500 to-sky-400"
                        : "from-amber-500 to-rose-400";
                    return (
                      <div
                        key={p.id}
                        className="rounded-xl p-3.5 bg-white/[0.025] border border-white/[0.06] space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[13px] font-medium text-zinc-200">
                            {p.label}
                          </span>
                          <div className="flex items-baseline gap-3 font-mono">
                            <span className="text-[18px] font-bold text-zinc-100">
                              <AnimatedNumber value={p.avgFps} durationMs={360} />{" "}
                              <span className="text-[11px] font-normal text-emerald-400">
                                FPS
                              </span>
                            </span>
                            <span className="text-[11px] text-zinc-400">
                              1% Low: {p.low1Fps}
                            </span>
                          </div>
                        </div>
                        <div className="h-2 w-full rounded-full bg-white/[0.06] overflow-hidden">
                          <div
                            className={`h-full rounded-full bg-gradient-to-r ${colorCls} transition-all duration-500 ease-out`}
                            style={{ width: `${barPct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Bottleneck & Tuning Insight */}
                <div className="rounded-xl p-3.5 bg-white/[0.02] border border-white/[0.06] flex items-start gap-2.5 text-[12px] text-zinc-300">
                  {fpsEstimate.bottleneck === "CPU-Bound" ? (
                    <Cpu className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
                  ) : (
                    <Flame className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  )}
                  <span>
                    {fpsEstimate.bottleneck === "GPU-Bound"
                      ? `At ${resolution.toUpperCase()}, ${selected.name} is primarily GPU-limited. Lowering shadows/volumetrics or enabling DLSS/FSR gives the largest FPS jump.`
                      : fpsEstimate.bottleneck === "CPU-Bound"
                      ? `${selected.name} is heavily CPU-driven at ${resolution.toUpperCase()}. Enabling ZeroNoise Focus Mode (0.5ms Timer + EcoQoS) improves 1% Low stability.`
                      : `Your CPU and GPU are cleanly balanced for ${selected.name} at ${resolution.toUpperCase()}.`}
                  </span>
                </div>
              </>
            ) : (
              <div className="h-full flex items-center justify-center text-[13px] text-zinc-500">
                Select a game from the left to view FPS estimates.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
