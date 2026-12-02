import {
  Activity,
  DownloadCloud,
  Gamepad2,
  Layers,
  Library,
  Loader2,
  Power,
  Shield,
  Wrench,
} from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import type { NavTab, UserProfile } from "../types/system";

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  focusActive: boolean;
  activeTrigger: string | null;
  profiles: UserProfile[];
  activeProfileId: string;
  onQuickSwitchProfile: (profileId: string) => void;
  checkingUpdate: boolean;
  availableUpdateVersion: string | null;
  onCheckUpdates: () => void;
}

const NAV_ITEMS: {
  id: NavTab;
  label: string;
  subtitle: string;
  shortcut: string;
  icon: typeof Activity;
}[] = [
  {
    id: "dashboard",
    label: "Dashboard",
    subtitle: "CPU, RAM, GPU & Health",
    shortcut: "Ctrl+1",
    icon: Activity,
  },
  {
    id: "games",
    label: "Game Library",
    subtitle: "Top 100+ Covers & Launch",
    shortcut: "Ctrl+2",
    icon: Library,
  },
  {
    id: "focus",
    label: "Game / Focus Mode",
    subtitle: "Boost, EcoQoS & Triggers",
    shortcut: "Ctrl+3",
    icon: Gamepad2,
  },
  {
    id: "debloat",
    label: "Gaming & Debloat",
    subtitle: "16 Tweaks & Safe Appx",
    shortcut: "Ctrl+4",
    icon: Shield,
  },
  {
    id: "tools",
    label: "System Tools",
    subtitle: "Speedtest, Cleaner & Boot",
    shortcut: "Ctrl+5",
    icon: Wrench,
  },
  {
    id: "profiles",
    label: "Profiles & Settings",
    subtitle: "Identity, Presets & App",
    shortcut: "Ctrl+6",
    icon: Layers,
  },
];

const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export function Sidebar({
  activeTab,
  onSelectTab,
  focusActive,
  activeTrigger,
  profiles,
  activeProfileId,
  onQuickSwitchProfile,
  checkingUpdate,
  availableUpdateVersion,
  onCheckUpdates,
}: SidebarProps) {
  const handleQuit = async () => {
    if (!isTauriRuntime()) return;
    await invoke("quit_app");
  };

  return (
    <aside className="w-60 shrink-0 border-r border-white/[0.06] bg-[#09090B] flex flex-col justify-between p-3">
      {/* Top: Quick Active Profile Switcher + Nav Links */}
      <div className="space-y-3 min-h-0 overflow-y-auto">
        {profiles.length > 0 && (
          <div className="glass-panel rounded-xl p-2.5 space-y-1.5">
            <div className="flex items-center justify-between px-0.5">
              <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-500">
                Active Profile
              </span>
              <button
                type="button"
                onClick={() => onSelectTab("profiles")}
                className="text-[10px] text-emerald-400 hover:text-emerald-300 transition-colors cursor-pointer"
              >
                Manage
              </button>
            </div>
            <select
              value={activeProfileId}
              onChange={(e) => onQuickSwitchProfile(e.target.value)}
              aria-label="Select active profile"
              className="w-full px-2 py-1.5 rounded-lg bg-zinc-950 border border-white/[0.08] text-[12px] font-medium text-zinc-100 focus:outline-none focus:border-emerald-500/50 cursor-pointer"
            >
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        )}

        <nav className="space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            const showFocusDot = item.id === "focus" && focusActive;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`w-full flex items-center gap-3 px-2.5 py-2 rounded-xl text-left transition-all duration-150 cursor-pointer border ${
                  isActive
                    ? "bg-white/[0.06] border-white/[0.1] text-zinc-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]"
                    : "bg-transparent border-transparent text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.03]"
                }`}
              >
                <div
                  className={`w-7.5 h-7.5 rounded-lg flex items-center justify-center transition-all relative shrink-0 ${
                    isActive
                      ? "bg-emerald-500/15 text-emerald-400 border border-emerald-500/25 shadow-[0_0_10px_rgba(16,185,129,0.15)]"
                      : "bg-white/[0.03] text-zinc-500 border border-white/[0.04]"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {showFocusDot && (
                    <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)] animate-pulse" />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[12.5px] font-medium leading-tight truncate">
                      {item.label}
                    </span>
                    <span className="text-[9px] font-mono text-zinc-600 shrink-0">
                      {item.shortcut}
                    </span>
                  </div>
                  <div className="text-[10.5px] text-zinc-500 leading-tight mt-0.5 truncate">
                    {showFocusDot
                      ? activeTrigger
                        ? `Auto: ${activeTrigger}`
                        : "Active now"
                      : item.subtitle}
                  </div>
                </div>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Bottom: Updater & Quit */}
      <div className="space-y-2 pt-3 border-t border-white/[0.06]">
        <button
          type="button"
          onClick={onCheckUpdates}
          disabled={checkingUpdate}
          className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-[11.5px] font-medium border transition-colors cursor-pointer disabled:opacity-60 ${
            availableUpdateVersion
              ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/20"
              : "bg-white/[0.02] hover:bg-white/[0.05] border-white/[0.06] text-zinc-400 hover:text-zinc-200"
          }`}
        >
          <span className="flex items-center gap-2">
            {checkingUpdate ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <DownloadCloud className="w-3.5 h-3.5" />
            )}
            <span>
              {checkingUpdate
                ? "Checking..."
                : availableUpdateVersion
                ? `Update to v${availableUpdateVersion}`
                : "Check for Updates"}
            </span>
          </span>
          {availableUpdateVersion && (
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
          )}
        </button>

        <button
          type="button"
          onClick={handleQuit}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-[12px] font-medium text-zinc-400 hover:text-rose-300 hover:bg-rose-500/10 border border-transparent hover:border-rose-500/20 transition-colors cursor-pointer"
        >
          <Power className="w-3.5 h-3.5" />
          <span>Quit Completely</span>
        </button>
      </div>
    </aside>
  );
}
