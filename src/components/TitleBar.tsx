import { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  Eye,
  EyeOff,
  Minus,
  Search,
  Settings2,
  ShieldAlert,
  ShieldCheck,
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
  const popoverRef = useRef<HTMLDivElement | null>(null);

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
      className="relative z-40 h-12 shrink-0 flex items-center justify-between px-4 border-b border-white/[0.06] bg-[#09090B]/95 backdrop-blur-md select-none"
    >
      {/* Left: Brand Identity */}
      <div
        data-tauri-drag-region
        className="flex items-center gap-2.5 pointer-events-none"
      >
        <ZeroNoiseLogo size={24} activeGlow={focusActive} />
        <div className="flex items-baseline gap-2">
          <span
            className="text-[14px] font-semibold tracking-tight text-zinc-100"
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
        className="hidden md:flex items-center justify-between gap-3 w-64 lg:w-72 px-3 py-1 rounded-full bg-white/[0.035] hover:bg-white/[0.065] border border-white/[0.07] hover:border-white/[0.14] text-zinc-400 hover:text-zinc-200 transition-all cursor-pointer"
      >
        <span className="flex items-center gap-2 text-[11.5px] truncate">
          <Search className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
          <span className="truncate">Search games, tweaks, tools...</span>
        </span>
        <kbd className="text-[9.5px] font-mono px-1.5 py-0.5 rounded bg-white/[0.05] border border-white/[0.08] text-zinc-500 shrink-0">
          Ctrl K
        </kbd>
      </button>

      {/* Right: User Profile + Active Profile Pill, Admin Indicator & Window Controls */}
      <div className="flex items-center gap-2">
        {/* User Profile Pill (Avatar + Username + Active Profile Switcher) */}
        <div className="relative" ref={popoverRef}>
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            title="Switch local profile or edit account"
            className={`flex items-center gap-2 pl-1 pr-2.5 py-0.5 rounded-full border transition-all duration-150 cursor-pointer ${
              menuOpen
                ? "bg-white/[0.08] border-emerald-500/40 text-zinc-100"
                : "bg-white/[0.03] hover:bg-white/[0.06] border-white/[0.07] hover:border-white/[0.14] text-zinc-200"
            }`}
          >
            <div className="w-6 h-6 rounded-full overflow-hidden bg-gradient-to-br from-emerald-500/30 to-cyan-500/30 border border-emerald-400/35 flex items-center justify-center shrink-0">
              {identity.avatarDataUrl ? (
                <img
                  src={identity.avatarDataUrl}
                  alt={identity.username}
                  className="w-full h-full object-cover"
                />
              ) : initials ? (
                <span className="text-[10px] font-semibold text-emerald-200">
                  {initials}
                </span>
              ) : (
                <User className="w-3.5 h-3.5 text-emerald-300" />
              )}
            </div>
            <span className="text-[11.5px] font-medium max-w-[100px] truncate">
              {privacyMode ? "Streamer" : identity.username}
            </span>
            {activeProfile && (
              <span className="hidden sm:inline text-[10px] text-emerald-400/90 border-l border-white/[0.1] pl-2 max-w-[110px] truncate">
                {activeProfile.name}
              </span>
            )}
            <ChevronDown
              className={`w-3 h-3 text-zinc-500 transition-transform duration-150 ${
                menuOpen ? "rotate-180 text-emerald-400" : ""
              }`}
            />
          </button>

          {menuOpen && (
            <div className="absolute right-0 mt-2 w-64 rounded-2xl glass-panel border-white/[0.1] shadow-[0_18px_48px_rgba(0,0,0,0.8)] p-3 space-y-2.5 animate-pop-in">
              <div className="flex items-center gap-3 pb-2.5 border-b border-white/[0.07]">
                <div className="w-9 h-9 rounded-full overflow-hidden bg-gradient-to-br from-emerald-500/30 to-cyan-500/30 border border-emerald-400/40 flex items-center justify-center shrink-0">
                  {identity.avatarDataUrl ? (
                    <img
                      src={identity.avatarDataUrl}
                      alt={identity.username}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="text-[12px] font-semibold text-emerald-200">
                      {initials || "P"}
                    </span>
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold text-zinc-100 truncate">
                    {privacyMode ? "Streamer" : identity.username}
                  </div>
                  <div className="text-[11px] text-emerald-400/90 truncate">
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
                            ? "bg-emerald-500/15 text-emerald-200"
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
                className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-[12px] font-medium bg-white/[0.06] hover:bg-white/[0.11] text-zinc-100 border border-white/[0.08] transition-colors cursor-pointer"
              >
                <Settings2 className="w-3.5 h-3.5 text-emerald-400" />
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
            className={`w-7 h-7 rounded-full flex items-center justify-center border transition-all cursor-pointer ${
              privacyMode
                ? "bg-cyan-500/20 border-cyan-400/45 text-cyan-300 shadow-[0_0_12px_rgba(34,211,238,0.25)]"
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

        {/* Compact UAC Shield Icon */}
        <div
          className={`w-7 h-7 rounded-full flex items-center justify-center border ${
            isElevated
              ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-400"
              : "bg-amber-500/10 border-amber-500/20 text-amber-400"
          }`}
          title={
            isElevated
              ? "Administrator (UAC Elevated)"
              : "Standard Mode (Some Registry tweaks require Admin)"
          }
        >
          {isElevated ? (
            <ShieldCheck className="w-3.5 h-3.5" />
          ) : (
            <ShieldAlert className="w-3.5 h-3.5" />
          )}
        </div>

        <div className="w-px h-4 bg-white/[0.08] mx-0.5" />

        <button
          type="button"
          onClick={handleMinimize}
          aria-label="Minimize window"
          title="Minimize"
          className="w-7 h-7 rounded-md flex items-center justify-center text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.07] transition-colors cursor-pointer"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={handleCloseToTray}
          aria-label="Hide to System Tray"
          title="Hide to System Tray (~0% CPU)"
          className="w-7 h-7 rounded-md flex items-center justify-center text-zinc-400 hover:text-emerald-300 hover:bg-emerald-500/15 transition-colors cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </header>
  );
}
