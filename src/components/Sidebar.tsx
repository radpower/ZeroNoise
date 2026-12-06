import { useEffect, useRef, useState } from "react";
import {
  Activity,
  Crosshair,
  DownloadCloud,
  Flame,
  Gamepad2,
  Library,
  Loader2,
  Palette,
  Power,
  Settings,
  Shield,
  ShieldCheck,
  Wrench,
} from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { useI18n } from "../i18n";
import type { NavTab } from "../types/system";

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  focusActive: boolean;
  checkingUpdate: boolean;
  availableUpdateVersion: string | null;
  onCheckUpdates: () => void;
}

interface NavGroup {
  title: string;
  items: {
    id: NavTab;
    label: string;
    shortcut: string;
    icon: typeof Activity;
  }[];
}

const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export function Sidebar({
  activeTab,
  onSelectTab,
  focusActive,
  checkingUpdate,
  availableUpdateVersion,
  onCheckUpdates,
}: SidebarProps) {
  const { t } = useI18n();
  const navRef = useRef<HTMLElement | null>(null);
  const itemRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [indicator, setIndicator] = useState<{ top: number; height: number } | null>(null);

  const navGroups: NavGroup[] = [
    {
      title: t.nav.groupGaming,
      items: [
        { id: "dashboard", label: t.nav.dashboard, shortcut: "Ctrl+1", icon: Activity },
        { id: "games", label: t.nav.games, shortcut: "Ctrl+2", icon: Library },
        { id: "focus", label: t.nav.focus, shortcut: "Ctrl+3", icon: Gamepad2 },
        { id: "overlays", label: t.nav.overlays, shortcut: "Ctrl+4", icon: Crosshair },
        { id: "rgb", label: t.nav.rgb, shortcut: "Ctrl+5", icon: Palette },
      ],
    },
    {
      title: t.nav.groupOptimize,
      items: [
        { id: "hookshield", label: t.nav.hookShield, shortcut: "Ctrl+6", icon: ShieldCheck },
        { id: "debloat", label: t.nav.debloat, shortcut: "Ctrl+7", icon: Shield },
      ],
    },
    {
      title: t.nav.groupSystem,
      items: [
        { id: "tools", label: t.nav.tools, shortcut: "Ctrl+8", icon: Wrench },
        { id: "benchmark", label: t.nav.benchmark, shortcut: "Ctrl+9", icon: Flame },
        { id: "profiles", label: t.nav.profiles, shortcut: "Ctrl+0", icon: Settings },
      ],
    },
  ];

  useEffect(() => {
    const navEl = navRef.current;
    const btnEl = itemRefs.current[activeTab];
    if (!navEl || !btnEl) return;
    const navRect = navEl.getBoundingClientRect();
    const btnRect = btnEl.getBoundingClientRect();
    setIndicator({
      top: btnRect.top - navRect.top,
      height: btnRect.height,
    });
  }, [activeTab]);

  const handleQuit = async () => {
    if (!isTauriRuntime()) return;
    await invoke("quit_app");
  };

  return (
    <aside className="w-52 shrink-0 border-r border-white/[0.06] bg-[#09090B] flex flex-col justify-between px-3 py-4">
      {/* Clean Grouped Navigation with Spring Sliding Active Pill */}
      <nav ref={navRef} className="relative space-y-6">
        {indicator && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-0 right-0 rounded-xl bg-white/[0.07] border border-white/[0.06]"
            style={{
              height: `${indicator.height}px`,
              transform: `translateY(${indicator.top}px)`,
              transition:
                "transform 280ms cubic-bezier(0.22, 1, 0.36, 1), height 200ms ease",
            }}
          >
            <span className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-4 rounded-r-full bg-emerald-400 shadow-sm shadow-emerald-400/75" />
          </div>
        )}
        {navGroups.map((group) => (
          <div key={group.title} className="space-y-1">
            <p className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
              {group.title}
            </p>
            {group.items.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              const showFocusDot = item.id === "focus" && focusActive;

              return (
                <button
                  key={item.id}
                  ref={(el) => {
                    itemRefs.current[item.id] = el;
                  }}
                  type="button"
                  title={`${item.label} (${item.shortcut})`}
                  onClick={() => onSelectTab(item.id)}
                  className={`relative z-10 w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-left transition-colors duration-150 cursor-pointer ${
                    isActive
                      ? "text-zinc-100"
                      : "text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.03]"
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon
                      className={`w-4 h-4 shrink-0 transition-transform duration-200 ${
                        isActive ? "text-emerald-400 scale-105" : "text-zinc-500"
                      }`}
                    />
                    <span className="text-[13px] font-medium truncate">
                      {item.label}
                    </span>
                  </span>

                  {showFocusDot && (
                    <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-sm shadow-emerald-400/80 animate-pulse shrink-0" />
                  )}
                  {item.id === "rgb" && (
                    <span className="text-[9px] font-mono font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-amber-300 shrink-0">
                      DEV
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Subtle Footer Actions */}
      <div className="space-y-1.5 pt-4 border-t border-white/[0.06]">
        <button
          type="button"
          onClick={onCheckUpdates}
          disabled={checkingUpdate}
          className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-[12px] font-medium transition-colors cursor-pointer disabled:opacity-60 ${
            availableUpdateVersion
              ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/25 hover:bg-emerald-500/20"
              : "text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.04]"
          }`}
        >
          <span className="flex items-center gap-2.5">
            {checkingUpdate ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <DownloadCloud className="w-3.5 h-3.5" />
            )}
            <span>
              {checkingUpdate
                ? t.nav.checkingUpdates
                : availableUpdateVersion
                ? `Update v${availableUpdateVersion}`
                : t.nav.checkUpdates}
            </span>
          </span>
          {availableUpdateVersion && (
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
          )}
        </button>

        <button
          type="button"
          onClick={handleQuit}
          className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-[12px] font-medium text-zinc-500 hover:text-rose-300 hover:bg-rose-500/10 transition-colors cursor-pointer"
        >
          <Power className="w-3.5 h-3.5" />
          <span>{t.nav.quit}</span>
        </button>
      </div>
    </aside>
  );
}
