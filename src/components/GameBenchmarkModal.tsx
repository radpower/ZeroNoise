import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { invoke } from "@tauri-apps/api/core";
import {
  AlertTriangle,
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
  gpuVramGb?: number | null;
}

interface GameEngineProfile {
  /** Real-world 1080p High GPU-limited FPS on a baseline 1.0 GPU (GTX 1650 Super / RX 580) */
  baseGpu1080High: number;
  /** Real-world CPU-limited FPS on a baseline 1.0 CPU (Ryzen 5 3600 / i5-10400F) */
  baseCpuFps: number;
  /** Typical VRAM footprint (GB) at 1080p High */
  vramHighGb: number;
  tag: string;
}

const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

const FEATURED_GAME_ORDER = [
  "counter-strike 2",
  "valorant",
  "rainbow six",
  "fortnite",
  "apex legends",
  "cyberpunk 2077",
  "grand theft auto v",
  "marvel rivals",
  "call of duty",
  "overwatch 2",
  "league of legends",
  "rocket league",
  "rust",
  "elden ring",
  "red dead redemption 2",
  "the finals",
  "pubg",
  "helldivers 2",
  "black myth",
  "escape from tarkov",
];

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

function classifyGameEngine(name: string): GameEngineProfile {
  const n = name.toLowerCase();

  // Ultra-lightweight competitive esports titles
  if (
    n.includes("valorant") ||
    n.includes("league of legends") ||
    n.includes("dota 2") ||
    n.includes("rocket league") ||
    n.includes("osu") ||
    n.includes("brawlhalla") ||
    n.includes("team fortress") ||
    n.includes("roblox") ||
    n.includes("minecraft")
  ) {
    return {
      baseGpu1080High: 175,
      baseCpuFps: 235,
      vramHighGb: 2.4,
      tag: "Ultra-Light Esports",
    };
  }

  // Counter-Strike 2 (Source 2 — heavier GPU & 4GB VRAM wall at High/Ultra)
  if (n.includes("counter-strike") || n === "cs2") {
    return {
      baseGpu1080High: 74,
      baseCpuFps: 165,
      vramHighGb: 4.2,
      tag: "Source 2 Competitive",
    };
  }

  // Rainbow Six Siege (well-optimized Vulkan/DX12 competitive shooter)
  if (n.includes("rainbow six")) {
    return {
      baseGpu1080High: 102,
      baseCpuFps: 195,
      vramHighGb: 3.8,
      tag: "Tactical FPS",
    };
  }

  // Mid-weight competitive shooters (Apex, Fortnite, Overwatch 2, PUBG)
  if (
    n.includes("apex") ||
    n.includes("fortnite") ||
    n.includes("overwatch") ||
    n.includes("pubg") ||
    n.includes("paladins") ||
    n.includes("splitgate")
  ) {
    return {
      baseGpu1080High: 76,
      baseCpuFps: 155,
      vramHighGb: 4.2,
      tag: "Competitive Shooter",
    };
  }

  // Heavy UE5 & modern large-scale shooters
  if (
    n.includes("marvel rivals") ||
    n.includes("the finals") ||
    n.includes("call of duty") ||
    n.includes("warzone") ||
    n.includes("helldivers") ||
    n.includes("arc raiders") ||
    n.includes("delta force") ||
    n.includes("bodycam") ||
    n.includes("gray zone") ||
    n.includes("ready or not")
  ) {
    return {
      baseGpu1080High: 42,
      baseCpuFps: 115,
      vramHighGb: 5.8,
      tag: "Heavy UE5 / Modern FPS",
    };
  }

  // Heavy Next-Gen AAA 3D (RT/Lumen/dense foliage & 6GB+ VRAM demand)
  if (
    n.includes("cyberpunk") ||
    n.includes("alan wake") ||
    n.includes("black myth") ||
    n.includes("red dead") ||
    n.includes("starfield") ||
    n.includes("stalker") ||
    n.includes("s.t.a.l.k.e.r") ||
    n.includes("monster hunter wilds") ||
    n.includes("flight simulator") ||
    n.includes("hogwarts") ||
    n.includes("indiana jones") ||
    n.includes("silent hill") ||
    n.includes("dragon's dogma") ||
    n.includes("remnant") ||
    n.includes("avatar") ||
    n.includes("star wars outlaws")
  ) {
    return {
      baseGpu1080High: 34,
      baseCpuFps: 95,
      vramHighGb: 6.5,
      tag: "Heavy Next-Gen AAA",
    };
  }

  // Open-world CPU + RAM heavy titles
  if (
    n.includes("rust") ||
    n.includes("tarkov") ||
    n.includes("dayz") ||
    n.includes("arma") ||
    n.includes("fivem") ||
    n.includes("gta") ||
    n.includes("grand theft auto") ||
    n.includes("battlefield") ||
    n.includes("beamng") ||
    n.includes("cities: skylines") ||
    n.includes("palworld")
  ) {
    return {
      baseGpu1080High: 64,
      baseCpuFps: 105,
      vramHighGb: 5.0,
      tag: "Open-World CPU+RAM",
    };
  }

  // Light Indie / Co-op / Stylized 3D
  if (
    n.includes("r.e.p.o") ||
    n.includes("lethal company") ||
    n.includes("schedule i") ||
    n.includes("rob run") ||
    n.includes("among us") ||
    n.includes("terraria") ||
    n.includes("stardew") ||
    n.includes("hades") ||
    n.includes("hollow knight") ||
    n.includes("phasmophobia") ||
    n.includes("content warning") ||
    n.includes("balatro") ||
    n.includes("vampire survivors") ||
    n.includes("celeste") ||
    n.includes("cuphead") ||
    n.includes("dead cells") ||
    n.includes("geometry dash") ||
    n.includes("subnautica") ||
    n.includes("valheim")
  ) {
    return {
      baseGpu1080High: 130,
      baseCpuFps: 205,
      vramHighGb: 2.8,
      tag: "Stylized / Indie 3D",
    };
  }

  // Modern AAA / AA 3D default (Elden Ring, Witcher 3, BG3, etc.)
  return {
    baseGpu1080High: 56,
    baseCpuFps: 125,
    vramHighGb: 5.2,
    tag: "Modern 3D Title",
  };
}

/** Real-world relative GPU raster scale (1.00 = GTX 1650 Super / GTX 1060 6GB / RX 580) */
function estimateGpuPower(gpuName: string, gpuScore: number | null): number {
  const g = gpuName.toLowerCase();
  if (g.includes("5090")) return 5.2;
  if (g.includes("4090")) return 4.25;
  if (g.includes("5080")) return 3.75;
  if (g.includes("4080") || g.includes("7900 xtx")) return 3.35;
  if (g.includes("5070 ti") || g.includes("4070 ti") || g.includes("7900 xt")) return 2.85;
  if (g.includes("5070") || g.includes("4070 super") || g.includes("3080 ti") || g.includes("7800 xt")) return 2.45;
  if (g.includes("4070") || g.includes("3080") || g.includes("6800 xt")) return 2.2;
  if (g.includes("3070") || g.includes("4060 ti") || g.includes("6800") || g.includes("7700 xt")) return 1.85;
  if (g.includes("4060") || g.includes("3060 ti") || g.includes("6700 xt") || g.includes("2080")) return 1.65;
  if (g.includes("3060") || g.includes("6650 xt") || g.includes("6600 xt") || g.includes("7600") || g.includes("2070")) return 1.42;
  if (g.includes("2060") || g.includes("1660") || g.includes("6600") || g.includes("5600 xt")) return 1.18;
  if (g.includes("1650 super") || g.includes("1060") || g.includes("580") || g.includes("5500 xt")) return 1.0;
  if (g.includes("1650") || g.includes("1050 ti") || g.includes("570") || g.includes("3050")) return 0.78;
  if (g.includes("1050") || g.includes("6400") || g.includes("gt 1030")) return 0.52;
  if (g.includes("intel") || g.includes("uhd") || g.includes("iris") || g.includes("radeon(tm) graphics")) return 0.3;
  if (gpuScore && gpuScore > 0) {
    return Math.max(0.45, Math.min(4.2, gpuScore / 1450));
  }
  return 1.0;
}

function inferVramGb(gpuName: string, reportedVramGb?: number | null): number {
  if (reportedVramGb && reportedVramGb > 0.5) return reportedVramGb;
  const g = gpuName.toLowerCase();
  if (g.includes("5090")) return 32;
  if (g.includes("4090") || g.includes("7900 xtx")) return 24;
  if (g.includes("7900 xt")) return 20;
  if (g.includes("5080") || g.includes("4080") || g.includes("7800 xt") || g.includes("6800") || g.includes("4070 ti super")) return 16;
  if (g.includes("4070") || g.includes("3060") || g.includes("6700 xt") || g.includes("7700 xt") || g.includes("5070")) return 12;
  if (g.includes("4060") || g.includes("3070") || g.includes("3060 ti") || g.includes("6600") || g.includes("7600") || g.includes("2070") || g.includes("2080") || g.includes("580")) return 8;
  if (g.includes("1660") || g.includes("2060") || g.includes("1060")) return 6;
  if (g.includes("1650") || g.includes("1050") || g.includes("570") || g.includes("6400")) return 4;
  return 8;
}

function sortCatalogForDisplay(list: FamousGameCatalogItem[]): FamousGameCatalogItem[] {
  const rankOf = (name: string) => {
    const low = name.toLowerCase();
    const idx = FEATURED_GAME_ORDER.findIndex((key) => low.includes(key));
    return idx >= 0 ? idx : 9999;
  };
  return [...list].sort((a, b) => {
    const ra = rankOf(a.name);
    const rb = rankOf(b.name);
    if (ra !== rb) return ra - rb;
    const ca = a.coverUrl ? 0 : 1;
    const cb = b.coverUrl ? 0 : 1;
    if (ca !== cb) return ca - cb;
    return a.name.localeCompare(b.name);
  });
}

export function GameBenchmarkModal({
  open,
  onClose,
  cpu,
  memory,
  gpuScore,
  gpuName,
  gpuVramGb,
}: GameBenchmarkModalProps) {
  const [catalog, setCatalog] = useState<FamousGameCatalogItem[]>(
    FALLBACK_POPULAR_GAMES
  );
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<FamousGameCatalogItem | null>(
    FALLBACK_POPULAR_GAMES[0]
  );
  const [resolution, setResolution] = useState<"1080p" | "1440p" | "4k">("1080p");
  const [failedCovers, setFailedCovers] = useState<Record<string, boolean>>({});
  const rightPaneRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || !isTauriRuntime()) return;
    invoke<FamousGameCatalogItem[]>("get_famous_games_catalog")
      .then((list) => {
        if (list && list.length > 0) {
          const sorted = sortCatalogForDisplay(list);
          setCatalog(sorted);
          setSelected((prev) => {
            if (!prev) return sorted[0];
            const match = sorted.find(
              (g) => g.name.toLowerCase() === prev.name.toLowerCase()
            );
            return match ?? sorted[0];
          });
        }
      })
      .catch(() => {});
  }, [open]);

  // Reset right-pane scroll whenever the selected game changes
  useEffect(() => {
    if (rightPaneRef.current) {
      rightPaneRef.current.scrollTop = 0;
    }
  }, [selected?.name]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return catalog;
    return catalog.filter(
      (g) =>
        g.name.toLowerCase().includes(q) ||
        g.exeName.toLowerCase().includes(q)
    );
  }, [catalog, query]);

  const effectiveVramGb = useMemo(
    () => inferVramGb(gpuName, gpuVramGb),
    [gpuName, gpuVramGb]
  );

  const fpsEstimate = useMemo(() => {
    if (!selected) return null;
    const prof = classifyGameEngine(selected.name);
    const gpuPower = estimateGpuPower(gpuName, gpuScore);

    // Baseline 1.0 CPU = Ryzen 5 3600 (Single ~1450, Multi ~15000 in ZeroNoise)
    const cpuPower = cpu
      ? Math.max(
          0.45,
          Math.min(
            2.1,
            (cpu.singleCoreScore / 1450) * 0.72 +
              (cpu.multiCoreScore / 15000) * 0.28
          )
        )
      : 1.0;

    // Realistic DDR4 vs DDR5 memory impact (~0.88..1.08)
    const ramFactor = memory
      ? Math.max(
          0.88,
          Math.min(
            1.08,
            0.94 +
              (memory.copyGbs / 45) * 0.08 +
              ((90 - memory.latencyNs) / 140) * 0.06
          )
        )
      : 1.0;

    const resGpuScale =
      resolution === "1080p" ? 1.0 : resolution === "1440p" ? 0.65 : 0.36;
    const resVramScale =
      resolution === "1080p" ? 1.0 : resolution === "1440p" ? 1.24 : 1.56;

    const presets = [
      { id: "low", label: "Competitive (Low)", gpuMul: 1.72, cpuMul: 1.0, vramMul: 0.65 },
      { id: "med", label: "Medium", gpuMul: 1.32, cpuMul: 0.96, vramMul: 0.85 },
      { id: "high", label: "High", gpuMul: 1.0, cpuMul: 0.92, vramMul: 1.0 },
      { id: "ultra", label: "Ultra", gpuMul: 0.72, cpuMul: 0.88, vramMul: 1.28 },
    ].map((p) => {
      const reqVram = prof.vramHighGb * p.vramMul * resVramScale;
      const vramLimited = reqVram > effectiveVramGb + 0.15;
      const vramPenalty = vramLimited
        ? Math.max(0.42, Math.pow(effectiveVramGb / reqVram, 1.15))
        : 1.0;

      const gpuFps =
        prof.baseGpu1080High * gpuPower * resGpuScale * p.gpuMul * vramPenalty;
      const cpuFps = prof.baseCpuFps * cpuPower * ramFactor * p.cpuMul;

      // True rendering pipeline smooth-min (p=6): CPU can NEVER push FPS above GPU limit
      const raw =
        1 /
        Math.pow(
          Math.pow(1 / Math.max(1, gpuFps), 6) +
            Math.pow(1 / Math.max(1, cpuFps), 6),
          1 / 6
        );

      const avgFps = Math.max(12, Math.min(540, Math.round(raw)));
      const lowRatio = vramLimited
        ? 0.52
        : 0.61 + Math.max(0, ramFactor - 0.92) * 0.45;
      const low1Fps = Math.max(8, Math.round(avgFps * lowRatio));

      return {
        ...p,
        avgFps,
        low1Fps,
        vramLimited,
        reqVramGb: Math.round(reqVram * 10) / 10,
      };
    });

    const gpuHigh = prof.baseGpu1080High * gpuPower * resGpuScale;
    const cpuHigh = prof.baseCpuFps * cpuPower * ramFactor * 0.92;
    const bottleneck =
      gpuHigh < cpuHigh * 0.82
        ? "GPU-Bound"
        : cpuHigh < gpuHigh * 0.82
        ? "CPU-Bound"
        : "Well Balanced";

    return { prof, presets, bottleneck };
  }, [selected, gpuName, gpuScore, effectiveVramGb, cpu, memory, resolution]);

  if (!open) return null;

  return createPortal(
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[100] bg-black/80 backdrop-blur-md flex items-center justify-center p-4 sm:p-6"
    >
      <div className="w-full max-w-4xl h-[82vh] max-h-[680px] rounded-3xl bg-[#0B0B10] border border-white/[0.11] shadow-[0_24px_80px_rgba(0,0,0,0.88)] flex flex-col overflow-hidden animate-pop-in">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-white/[0.07] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
              <Gamepad2 className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-[16px] font-bold text-zinc-100 truncate">
                Game Benchmark &amp; FPS Estimator ({catalog.length} Games)
              </h2>
              <p className="text-[12px] text-zinc-400 truncate">
                Real-world FPS estimate calibrated to your CPU, RAM, GPU raster tier &amp;{" "}
                {effectiveVramGb.toFixed(0)} GB VRAM.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-2 rounded-xl text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.07] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4.5 h-4.5" />
          </button>
        </div>

        {/* Two-Pane Body: Left Scrollable Official Game Banner Picker | Right Live FPS Report */}
        <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-12 overflow-hidden">
          {/* Left Pane: Search + Scrollable Official Game Banners */}
          <div className="md:col-span-5 border-b md:border-b-0 md:border-r border-white/[0.07] flex flex-col min-h-0 max-h-[30vh] md:max-h-none overflow-hidden">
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

            <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2">
              {filtered.map((game) => {
                const isSelected = selected?.name === game.name;
                const showImg =
                  Boolean(game.coverUrl) && !failedCovers[game.name];
                return (
                  <button
                    key={game.name}
                    type="button"
                    onClick={() => setSelected(game)}
                    className={`group relative w-full h-[64px] rounded-xl overflow-hidden border text-left transition-all duration-200 cursor-pointer shrink-0 ${
                      isSelected
                        ? "border-emerald-400/75 shadow-[0_0_20px_rgba(16,185,129,0.25)]"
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
                        className="absolute inset-0 w-full h-full object-cover opacity-60 group-hover:opacity-80 group-hover:scale-105 transition-all duration-300"
                      />
                    ) : (
                      <div className="absolute inset-0 bg-gradient-to-r from-emerald-950/60 to-zinc-900" />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-r from-[#09090B]/95 via-[#09090B]/68 to-transparent" />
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
          <div
            ref={rightPaneRef}
            className="md:col-span-7 min-h-0 overflow-y-auto p-5 space-y-4"
          >
            {selected && fpsEstimate ? (
              <>
                {/* Selected Game Hero Banner */}
                <div className="relative h-[136px] rounded-2xl overflow-hidden border border-white/[0.1] shrink-0">
                  {selected.coverUrl && !failedCovers[selected.name] ? (
                    <img
                      src={selected.coverUrl}
                      alt={selected.name}
                      className="absolute inset-0 w-full h-full object-cover opacity-80"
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
                      <h3 className="text-[20px] font-bold text-zinc-100 drop-shadow truncate">
                        {selected.name}
                      </h3>
                      <p className="text-[11.5px] text-zinc-300 font-mono truncate">
                        {gpuName || "Detected GPU"} ({effectiveVramGb.toFixed(0)} GB) ·{" "}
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
                      p.avgFps >= 120
                        ? "from-emerald-500 to-cyan-400"
                        : p.avgFps >= 60
                        ? "from-cyan-500 to-sky-400"
                        : p.avgFps >= 40
                        ? "from-amber-500 to-orange-400"
                        : "from-rose-500 to-amber-500";
                    return (
                      <div
                        key={p.id}
                        className="rounded-xl p-3.5 bg-white/[0.025] border border-white/[0.06] space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-[13px] font-medium text-zinc-200 truncate">
                              {p.label}
                            </span>
                            {p.vramLimited && (
                              <span
                                title={`Estimated ${p.reqVramGb} GB VRAM exceeds your ${effectiveVramGb.toFixed(0)} GB GPU memory`}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-[10px] font-mono text-amber-300 whitespace-nowrap shrink-0"
                              >
                                <AlertTriangle className="w-2.5 h-2.5" />
                                VRAM Limit
                              </span>
                            )}
                          </div>
                          <div className="flex items-baseline gap-3 font-mono shrink-0">
                            <span className="text-[18px] font-bold text-zinc-100 tabular-nums">
                              <AnimatedNumber value={p.avgFps} durationMs={340} />{" "}
                              <span className="text-[11px] font-normal text-emerald-400">
                                FPS
                              </span>
                            </span>
                            <span className="text-[11px] text-zinc-400 tabular-nums">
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
                      ? `At ${resolution.toUpperCase()}, ${selected.name} is GPU-limited on your ${gpuName || "GPU"}. Lowering textures/shadows (to stay under ${effectiveVramGb.toFixed(0)} GB VRAM) or enabling FSR/DLSS gives the biggest FPS jump.`
                      : fpsEstimate.bottleneck === "CPU-Bound"
                      ? `${selected.name} is CPU-driven at ${resolution.toUpperCase()}. Enabling ZeroNoise Focus Mode (0.5ms Timer + EcoQoS) helps stabilize 1% Low frame times.`
                      : `Your CPU and GPU are well balanced for ${selected.name} at ${resolution.toUpperCase()}.`}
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
    </div>,
    document.body
  );
}
