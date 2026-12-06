import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  Gamepad2,
  Gauge,
  Layers,
  Library,
  Monitor,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  Shield,
  Sparkles,
  Wrench,
  X,
} from "lucide-react";
import type { GameEntry, NavTab, UserProfile } from "../types/system";

export interface QuickActionItem {
  id: string;
  group: "Action" | "Navigation" | "Game" | "Profile" | "Tweak";
  title: string;
  subtitle: string;
  keywords: string;
  icon: typeof Activity;
  onSelect: () => void;
}

interface QuickSearchModalProps {
  open: boolean;
  onClose: () => void;
  games: GameEntry[];
  profiles: UserProfile[];
  activeProfileId: string;
  focusActive: boolean;
  onNavigate: (tab: NavTab, subTab?: string) => void;
  onToggleFocus: () => void;
  onTrimRam: () => void;
  onToggleOverlay: () => void;
  onSwitchProfile: (profileId: string) => void;
  onLaunchGame: (gameId: string) => void;
  onRestartExplorer: () => void;
}

const TWEAK_SHORTCUTS: { title: string; keywords: string }[] = [
  { title: "Disable Sticky Keys Popup (Shift 5x)", keywords: "sticky keys shift popup" },
  { title: "Disable Mouse Acceleration (1:1 Raw Feel)", keywords: "mouse pointer precision raw aim" },
  { title: "Disable Xbox Game DVR", keywords: "xbox dvr capture fps" },
  { title: "MMCSS Gaming Priority & Network Throttling", keywords: "mmcss priority network latency" },
  { title: "Windows Game Mode & HAGS", keywords: "game mode hags gpu scheduling" },
  { title: "Disable Nagle's Algorithm (TCPNoDelay)", keywords: "nagle tcp nodelay ping" },
  { title: "Disable Taskbar Widgets & Copilot", keywords: "widgets copilot taskbar" },
  { title: "Disable Window & Taskbar Animations", keywords: "animations smooth instant" },
  { title: "Disable Transparency Effects (Acrylic / Mica)", keywords: "transparency blur dwm" },
  { title: "Ultimate Performance Power Plan", keywords: "power plan ultimate performance" },
];

export function QuickSearchModal({
  open,
  onClose,
  games,
  profiles,
  activeProfileId,
  focusActive,
  onNavigate,
  onToggleFocus,
  onTrimRam,
  onToggleOverlay,
  onSwitchProfile,
  onLaunchGame,
  onRestartExplorer,
}: QuickSearchModalProps) {
  const [query, setQuery] = useState("");
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    if (open) {
      setQuery("");
      setSelectedIdx(0);
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const items = useMemo<QuickActionItem[]>(() => {
    const list: QuickActionItem[] = [
      {
        id: "act-focus",
        group: "Action",
        title: focusActive ? "Disable Focus Mode & Restore All" : "Enable Game / Focus Mode",
        subtitle: "Shortcut: Ctrl+Alt+F",
        keywords: "focus mode boost freeze ecoqos",
        icon: Gamepad2,
        onSelect: onToggleFocus,
      },
      {
        id: "act-ram",
        group: "Action",
        title: "Trim Standby RAM Now",
        subtitle: "EmptyWorkingSet across background apps",
        keywords: "ram memory clean trim free",
        icon: Sparkles,
        onSelect: onTrimRam,
      },
      {
        id: "act-overlay",
        group: "Action",
        title: "Toggle Mini Game Bar Overlay",
        subtitle: "Shortcut: Ctrl+Alt+G",
        keywords: "overlay game bar hud fps floating",
        icon: Monitor,
        onSelect: onToggleOverlay,
      },
      {
        id: "act-crosshair",
        group: "Action",
        title: "Open Crosshair Overlay Studio",
        subtitle: "Shortcut: Ctrl+Alt+C · Overlays → Crosshair Studio",
        keywords: "crosshair mira dot reticle overlay aim ctrl alt c",
        icon: Monitor,
        onSelect: () => onNavigate("overlays", "crosshair"),
      },
      {
        id: "act-gamebar-studio",
        group: "Action",
        title: "Customize Mini Game Bar Studio",
        subtitle: "Overlays → Mini Game Bar (fonts, size, colors, hotspot)",
        keywords: "game bar studio customize font size opacity hotspot overlay",
        icon: Monitor,
        onSelect: () => onNavigate("overlays", "gamebar"),
      },
      {
        id: "act-rgb-studio",
        group: "Navigation",
        title: "RGB Studio (Hardware & Peripherals Lighting)",
        subtitle: "OpenRGB SDK, Win11 Dynamic Lighting, Theme Sync & Focus Blackout (Ctrl+5)",
        keywords: "rgb led lighting openrgb dynamic lighting blackout stealth aura icue chroma ghub",
        icon: Sparkles,
        onSelect: () => onNavigate("rgb"),
      },
      {
        id: "act-hookshield",
        group: "Navigation",
        title: "Hook Shield (Block Overlays & Vulkan Layers)",
        subtitle: "Block Steam, Discord, Fossilize, OBS, NVIDIA & AMD hooks (Ctrl+6)",
        keywords: "hook shield zerohook overlay dll block vulkan fossilize steam discord",
        icon: Shield,
        onSelect: () => onNavigate("hookshield", "overlays"),
      },
      {
        id: "act-live-dll",
        group: "Action",
        title: "Live DLL Hook Inspector",
        subtitle: "Hook Shield → Live DLL Inspector (Anti-Cheat Safe)",
        keywords: "live dll hook inspector loaded modules reshade optiscaler",
        icon: Search,
        onSelect: () => onNavigate("hookshield", "inspector"),
      },
      {
        id: "act-defender",
        group: "Action",
        title: "Windows Defender Game Exclusions",
        subtitle: "Hook Shield → Defender Exclusions",
        keywords: "defender antivirus exclusion stutter shader folder",
        icon: Shield,
        onSelect: () => onNavigate("hookshield", "defender"),
      },
      {
        id: "act-fth",
        group: "Action",
        title: "Fault Tolerant Heap (FTH) & Game Mode List",
        subtitle: "Hook Shield → FTH & Game Mode (Ryzen X3D CCD)",
        keywords: "fth fault tolerant heap crash throttle game mode x3d ccd",
        icon: Gamepad2,
        onSelect: () => onNavigate("hookshield", "fth_gamemode"),
      },
      {
        id: "act-speedtest",
        group: "Action",
        title: "Internet Speedtest, Bufferbloat & DNS",
        subtitle: "Tools → Network",
        keywords: "speedtest ookla internet download upload ping dns bufferbloat nic route",
        icon: Gauge,
        onSelect: () => onNavigate("tools", "network"),
      },
      {
        id: "act-audio-display",
        group: "Action",
        title: "Display Hz, Volume Mixer & Input Testers",
        subtitle: "Tools → Audio & Display",
        keywords: "hz refresh rate audio mixer volume mouse polling nkro sensitivity reflex",
        icon: Monitor,
        onSelect: () => onNavigate("tools", "display"),
      },
      {
        id: "act-storage",
        group: "Action",
        title: "S.M.A.R.T. Disk Health, TRIM & Junk/Clips Cleaner",
        subtitle: "Tools → Storage",
        keywords: "storage smart ssd nvme trim cleaner cache clips shadowplay",
        icon: Wrench,
        onSelect: () => onNavigate("tools", "storage"),
      },
      {
        id: "act-security",
        group: "Action",
        title: "Anti-Cheat Readiness, HWID & BSOD Crash Logs",
        subtitle: "Tools → Security & HWID",
        keywords: "security tpm secure boot hvci vanguard faceit hwid bsod crash tdr",
        icon: Shield,
        onSelect: () => onNavigate("tools", "security"),
      },
      {
        id: "act-explorer",
        group: "Action",
        title: "Restart Windows Explorer",
        subtitle: "Apply Taskbar, Widgets & Start Menu tweaks immediately",
        keywords: "restart explorer taskbar refresh",
        icon: RefreshCw,
        onSelect: onRestartExplorer,
      },
      {
        id: "nav-dashboard",
        group: "Navigation",
        title: "Overview & Rig Specs",
        subtitle: "CPU, RAM, GPU telemetry, Gaming Health & XMP/EXPO Specs",
        keywords: "dashboard overview telemetry health rig specs xmp expo bios motherboard",
        icon: Activity,
        onSelect: () => onNavigate("dashboard"),
      },
      {
        id: "nav-games",
        group: "Navigation",
        title: "Game Library",
        subtitle: "8 PC Launchers, Playtime tracking & 130+ games database",
        keywords: "games library steam epic riot xbox battlenet ea ubisoft gog rob run launcher",
        icon: Library,
        onSelect: () => onNavigate("games"),
      },
      {
        id: "nav-focus",
        group: "Navigation",
        title: "Focus Mode",
        subtitle: "In-Game Boosts, App Rules & Auto-Trigger",
        keywords: "focus targets rules triggers",
        icon: Gamepad2,
        onSelect: () => onNavigate("focus"),
      },
      {
        id: "nav-tweaks",
        group: "Navigation",
        title: "System Tweaks",
        subtitle: "16 reversible Registry tweaks & Appx cleanup",
        keywords: "tweaks debloat registry restore point",
        icon: Shield,
        onSelect: () => onNavigate("debloat"),
      },
      {
        id: "nav-tools",
        group: "Navigation",
        title: "Tools",
        subtitle: "Speedtest, Bufferbloat, Crosshair Studio, Sensitivity/Reflex, Keyboard NKRO, Power, Winget & Security",
        keywords: "tools cleaner temp shader cache discord crash dump startup smart disk lifespan trim ssd mixer volume mouse polling double click chatter keyboard nkro ghosting monitor dead pixel ufo motion power plan powercfg ultimate silent bandwidth hogs event viewer bsod tdr tpm secure boot hvci vbs dma vanguard faceit ricochet hwid serial uuid mac crosshair sensitivity edpi cm360 reaction reflex bufferbloat winget",
        icon: Wrench,
        onSelect: () => onNavigate("tools"),
      },
      {
        id: "nav-benchmark",
        group: "Navigation",
        title: "Benchmark Suite",
        subtitle: "Full CPU, RAM Latency/Bandwidth, Storage 4K IOPS & 3D GPU Benchmark (Ctrl+9)",
        keywords: "benchmark cpu ram memory latency bandwidth ssd nvme disk iops gpu 3d fps score",
        icon: Gauge,
        onSelect: () => onNavigate("benchmark"),
      },
      {
        id: "nav-settings",
        group: "Navigation",
        title: "Settings",
        subtitle: "OLED Accent Themes, Discord RPC, Game Bar, Guards & Profiles",
        keywords: "settings profile avatar username preferences theme accent emerald cyan crimson amber violet discord rpc rich presence",
        icon: Settings,
        onSelect: () => onNavigate("profiles"),
      },
    ];

    for (const g of games) {
      list.push({
        id: `game-${g.id}`,
        group: "Game",
        title: `Launch ${g.name}`,
        subtitle: `${g.source.toUpperCase()} · ${g.processName || "Custom"}`,
        keywords: `${g.name} ${g.processName} ${g.source} play launch`,
        icon: Play,
        onSelect: () => onLaunchGame(g.id),
      });
    }

    for (const p of profiles) {
      list.push({
        id: `prof-${p.id}`,
        group: "Profile",
        title: `Switch Profile: ${p.name}`,
        subtitle: p.id === activeProfileId ? "Currently active" : p.description,
        keywords: `${p.name} ${p.description} profile preset`,
        icon: Layers,
        onSelect: () => onSwitchProfile(p.id),
      });
    }

    for (const tw of TWEAK_SHORTCUTS) {
      list.push({
        id: `tweak-${tw.title}`,
        group: "Tweak",
        title: tw.title,
        subtitle: "Open in System Tweaks",
        keywords: `${tw.title} ${tw.keywords}`,
        icon: RotateCcw,
        onSelect: () => onNavigate("debloat"),
      });
    }

    return list;
  }, [
    games,
    profiles,
    activeProfileId,
    focusActive,
    onNavigate,
    onToggleFocus,
    onTrimRam,
    onToggleOverlay,
    onSwitchProfile,
    onLaunchGame,
    onRestartExplorer,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items.slice(0, 10);
    return items
      .filter(
        (it) =>
          it.title.toLowerCase().includes(q) ||
          it.subtitle.toLowerCase().includes(q) ||
          it.keywords.toLowerCase().includes(q)
      )
      .slice(0, 12);
  }, [items, query]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    itemRefs.current[selectedIdx]?.scrollIntoView({ block: "nearest" });
  }, [open, selectedIdx]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedIdx((prev) =>
          filtered.length > 0 ? (prev + 1) % filtered.length : 0
        );
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedIdx((prev) =>
          filtered.length > 0
            ? (prev - 1 + filtered.length) % filtered.length
            : 0
        );
      } else if (e.key === "Enter" && filtered[selectedIdx]) {
        e.preventDefault();
        filtered[selectedIdx].onSelect();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, filtered, selectedIdx, onClose]);

  if (!open) return null;

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-start justify-center pt-[12vh] px-4 transition-opacity duration-150"
    >
      <div className="w-full max-w-xl rounded-2xl bg-[#0D0D11]/98 border border-white/[0.11] shadow-[0_24px_64px_rgba(0,0,0,0.85)] overflow-hidden animate-pop-in">
        {/* Search Input */}
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-white/[0.07]">
          <Search className="w-4 h-4 text-emerald-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search games, tweaks, speedtest, profiles, or commands..."
            className="flex-1 bg-transparent text-[13.5px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-md text-zinc-500 hover:text-zinc-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Results */}
        <div className="max-h-[360px] overflow-y-auto p-2 space-y-0.5">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-[12.5px] text-zinc-500">
              No matches for &ldquo;{query}&rdquo;
            </div>
          ) : (
            filtered.map((item, idx) => {
              const Icon = item.icon;
              const isSelected = idx === selectedIdx;
              return (
                <button
                  key={item.id}
                  ref={(el) => {
                    itemRefs.current[idx] = el;
                  }}
                  type="button"
                  onMouseEnter={() => setSelectedIdx(idx)}
                  onClick={() => {
                    item.onSelect();
                    onClose();
                  }}
                  className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left transition-colors cursor-pointer ${
                    isSelected
                      ? "bg-emerald-500/15 text-zinc-100"
                      : "text-zinc-300 hover:bg-white/[0.04]"
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Icon
                      className={`w-[15px] h-[15px] shrink-0 transition-colors ${
                        isSelected ? "text-emerald-400" : "text-zinc-500"
                      }`}
                    />
                    <div className="min-w-0">
                      <p className="text-[13px] font-medium truncate">
                        {item.title}
                      </p>
                      <p className="text-[11px] text-zinc-500 truncate">
                        {item.subtitle}
                      </p>
                    </div>
                  </div>

                  <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500 shrink-0">
                    {item.group}
                  </span>
                </button>
              );
            })
          )}
        </div>

        {/* Keyboard Footer */}
        <div className="px-4 py-2 border-t border-white/[0.06] flex items-center justify-between text-[10.5px] text-zinc-500 font-mono">
          <span>↑↓ Navigate · Enter Select</span>
          <span>Esc Close</span>
        </div>
      </div>
    </div>
  );
}
