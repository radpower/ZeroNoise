import { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  Copy,
  Eye,
  EyeOff,
  Minus,
  Search,
  Settings2,
  ShieldAlert,
  Square,
  User,
  X,
} from "lucide-react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { invoke } from "@tauri-apps/api/core";
import { ZeroNoiseLogo } from "./ZeroNoiseLogo";
import type { NavTab, UserIdentity, UserProfile } from "../types/system";

interface TitleBarProps {
  version: string;
  isElevated: boolean;
  focusActive: boolean;
  privacyMode?: boolean;
  identity: UserIdentity;
  profiles: UserProfile[];
  activeProfileId: string;
  onQuickSwitchProfile: (profileId: string) => void;
  onTogglePrivacyMode?: () => void;
  onNavigate: (tab: NavTab) => void;
  onOpenSearch: () => void;
}

const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export function TitleBar({
  version,
  isElevated,
  focusActive,
  privacyMode,
  identity,
  profiles,
  activeProfileId,
  onQuickSwitchProfile,
  onTogglePrivacyMode,
  onNavigate,
  onOpenSearch,
}: TitleBarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [isMaximized, setIsMaximized] = useState(false);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    const win = getCurrentWindow();
    let unlisten: (() => void) | null = null;
    const syncMax = () => {
      Promise.all([win.isMaximized(), win.isFullscreen()])
        .then(([m, fs]) => setIsMaximized(m || fs))
        .catch(() => {});
    };
    syncMax();
    win
      .onResized(() => syncMax())
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});
    return () => {
      if (unlisten) unlisten();
    };
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        popoverRef.current &&
        !popoverRef.current.contains(e.target as Node)
      ) {
        setMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", onPointerDown);
    return () => window.removeEventListener("mousedown", onPointerDown);
  }, [menuOpen]);

  const handleMinimize = async () => {
    if (!isTauriRuntime()) return;
    await getCurrentWindow().minimize();
  };

  const handleToggleMaximize = async () => {
    if (!isTauriRuntime()) return;
    const win = getCurrentWindow();
    try {
      if (await win.isFullscreen()) {
        await win.setFullscreen(false);
        await win.unmaximize().catch(() => {});
        setIsMaximized(false);
        return;
      }
      await win.toggleMaximize();
      setIsMaximized(await win.isMaximized());
    } catch {
      // ignore
    }
  };

  const handleCloseToTray = async () => {
    if (!isTauriRuntime()) return;
    await invoke("hide_to_tray");
  };

  const activeProfile = profiles.find((p) => p.id === activeProfileId);
  const initials = identity.username
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <header
      data-tauri-drag-region
      className="relative z-40 h-12 shrink-0 flex items-center justify-between pl-4 pr-0 border-b border-white/[0.07] bg-[#09090B] select-none"
    >
      {/* Left: Brand Identity */}
      <div
        data-tauri-drag-region
        className="flex items-center gap-2.5 pointer-events-none"
      >
        <ZeroNoiseLogo size={24} activeGlow={focusActive} />
        <div className="flex items-baseline gap-2">
          <span
            className="text-[14px] font-bold tracking-tight text-zinc-100"
            style={{ fontFamily: "var(--font-display)" }}
          >
            ZeroNoise
          </span>
          <span className="text-[10px] font-mono text-zinc-500">
            v{version}
          </span>
        </div>
      </div>

      {/* Center: Quick Search Bar Trigger (Ctrl+K) */}
      <button
        type="button"
        onClick={onOpenSearch}
        title="Quick Search (Ctrl+K)"
        className="hidden md:flex items-center justify-between gap-3 h-7 w-64 lg:w-72 px-2.5 rounded-md bg-white/[0.035] hover:bg-white/[0.065] border border-white/[0.07] hover:border-white/[0.13] text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer"
      >
        <span className="flex items-center gap-2 text-[11.5px] truncate">
          <Search className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
          <span className="truncate">Search games, tweaks, tools...</span>
        </span>
        <kbd className="text-[9.5px] font-mono px-1.5 py-0.5 rounded bg-white/[0.05] border border-white/[0.08] text-zinc-500 shrink-0">
          Ctrl K
        </kbd>
      </button>

      {/* Right: User Profile + Active Profile Switcher, Privacy, UAC Warning & Window Controls */}
      <div className="h-full flex items-center gap-2">
        {/* User Profile Control */}
        <div className="relative" ref={popoverRef}>
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            title="Switch local profile or edit account"
            className={`h-7 flex items-center gap-2 pl-1 pr-2 rounded-md border transition-colors duration-150 cursor-pointer ${
              menuOpen
                ? "bg-white/[0.08] border-white/[0.16] text-zinc-100"
                : "bg-white/[0.03] hover:bg-white/[0.06] border-white/[0.07] hover:border-white/[0.13] text-zinc-200"
            }`}
          >
            <div className="w-5 h-5 rounded overflow-hidden bg-zinc-800 border border-white/[0.09] flex items-center justify-center shrink-0">
              {identity.avatarDataUrl ? (
                <img
                  src={identity.avatarDataUrl}
                  alt={identity.username}
                  className="w-full h-full object-cover"
                />
              ) : initials ? (
                <span className="text-[9.5px] font-semibold text-zinc-200">
                  {initials}
                </span>
              ) : (
                <User className="w-3 h-3 text-zinc-300" />
              )}
            </div>
            <span className="text-[11.5px] font-medium max-w-[100px] truncate">
              {privacyMode ? "Streamer" : identity.username}
            </span>
            {activeProfile && (
              <span className="hidden sm:inline text-[10.5px] text-zinc-400 border-l border-white/[0.09] pl-2 max-w-[110px] truncate">
                {activeProfile.name}
              </span>
            )}
            <ChevronDown
              className={`w-3 h-3 text-zinc-500 transition-transform duration-150 ${
                menuOpen ? "rotate-180 text-zinc-200" : ""
              }`}
            />
          </button>

          {menuOpen && (
            <div className="absolute right-0 mt-2 w-64 rounded-xl bg-[#17171C] border border-white/[0.1] shadow-[0_18px_48px_rgba(0,0,0,0.75)] p-3 space-y-2.5 animate-pop-in">
              <div className="flex items-center gap-3 pb-2.5 border-b border-white/[0.07]">
                <div className="w-9 h-9 rounded-lg overflow-hidden bg-zinc-800 border border-white/[0.1] flex items-center justify-center shrink-0">
                  {identity.avatarDataUrl ? (
                    <img
                      src={identity.avatarDataUrl}
                      alt={identity.username}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="text-[12px] font-semibold text-zinc-200">
                      {initials || "P"}
                    </span>
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold text-zinc-100 truncate">
                    {privacyMode ? "Streamer" : identity.username}
                  </div>
                  <div className="text-[11px] text-zinc-400 truncate">
                    {activeProfile?.name ?? "Default Profile"}
                  </div>
                </div>
              </div>

              {profiles.length > 0 && (
                <div className="space-y-1">
                  <p className="px-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-500">
                    Active Profile
                  </p>
                  {profiles.map((prof) => {
                    const isActive = prof.id === activeProfileId;
                    return (
                      <button
                        key={prof.id}
                        type="button"
                        onClick={() => {
                          onQuickSwitchProfile(prof.id);
                          setMenuOpen(false);
                        }}
                        className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[12px] transition-colors cursor-pointer ${
                          isActive
                            ? "bg-white/[0.08] text-zinc-100 font-medium"
                            : "text-zinc-300 hover:bg-white/[0.05]"
                        }`}
                      >
                        <span className="truncate">{prof.name}</span>
                        {isActive && (
                          <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  onNavigate("profiles");
                  setMenuOpen(false);
                }}
                className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-[12px] font-medium bg-white/[0.06] hover:bg-white/[0.11] text-zinc-100 border border-white/[0.08] transition-colors cursor-pointer"
              >
                <Settings2 className="w-3.5 h-3.5 text-zinc-300" />
                <span>Profile &amp; Settings</span>
              </button>
            </div>
          )}
        </div>

        {/* Quick Stream / Privacy Mode Toggle */}
        {onTogglePrivacyMode && (
          <button
            type="button"
            onClick={onTogglePrivacyMode}
            title={
              privacyMode
                ? "Stream / Privacy Mode ON (Hides IPs, HWIDs & Username)"
                : "Enable Stream / Privacy Mode (Hide IPs, HWIDs & Username)"
            }
            className={`w-7 h-7 rounded-md flex items-center justify-center border transition-colors cursor-pointer ${
              privacyMode
                ? "bg-white/[0.09] border-white/[0.16] text-emerald-400"
                : "bg-white/[0.03] hover:bg-white/[0.07] border-white/[0.07] text-zinc-400 hover:text-zinc-200"
            }`}
          >
            {privacyMode ? (
              <EyeOff className="w-3.5 h-3.5" />
            ) : (
              <Eye className="w-3.5 h-3.5" />
            )}
          </button>
        )}

        {/* Non-Admin UAC Warning (hidden when already elevated) */}
        {!isElevated && (
          <div
            className="w-7 h-7 rounded-md flex items-center justify-center border bg-amber-500/10 border-amber-500/20 text-amber-400"
            title="Standard Mode (Some Registry tweaks require Administrator)"
          >
            <ShieldAlert className="w-3.5 h-3.5" />
          </div>
        )}

        <div className="h-full flex items-center ml-1 border-l border-white/[0.06]">
          <button
            type="button"
            onClick={handleMinimize}
            aria-label="Minimize window"
            title="Minimize"
            className="h-full w-10 rounded-none flex items-center justify-center text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.08] transition-colors cursor-pointer"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={handleToggleMaximize}
            aria-label={isMaximized ? "Restore window" : "Maximize window"}
            title={isMaximized ? "Restore" : "Maximize"}
            className="h-full w-10 rounded-none flex items-center justify-center text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.08] transition-colors cursor-pointer"
          >
            {isMaximized ? (
              <Copy className="w-3 h-3 rotate-90" />
            ) : (
              <Square className="w-3 h-3" />
            )}
          </button>

          <button
            type="button"
            onClick={handleCloseToTray}
            aria-label="Hide to System Tray"
            title="Hide to System Tray (~0% CPU)"
            className="h-full w-10 rounded-none flex items-center justify-center text-zinc-400 hover:text-white hover:bg-rose-500/80 transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </header>
  );
}
