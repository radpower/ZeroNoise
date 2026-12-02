import { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  Minus,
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
  pollingActive: boolean;
  pollingIntervalMs: number;
  focusActive: boolean;
  identity: UserIdentity;
  profiles: UserProfile[];
  activeProfileId: string;
  onQuickSwitchProfile: (profileId: string) => void;
  onNavigate: (tab: NavTab) => void;
}

const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export function TitleBar({
  version,
  isElevated,
  pollingActive,
  pollingIntervalMs,
  focusActive,
  identity,
  profiles,
  activeProfileId,
  onQuickSwitchProfile,
  onNavigate,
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
      className="relative z-40 h-12 shrink-0 flex items-center justify-between px-3.5 border-b border-white/[0.06] bg-[#09090B]/95 backdrop-blur-md select-none"
    >
      {/* Left: Redesigned Brand Identity */}
      <div
        data-tauri-drag-region
        className="flex items-center gap-2.5 pointer-events-none"
      >
        <ZeroNoiseLogo size={26} activeGlow={focusActive} />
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

      {/* Right: User Profile Pill + Telemetry + UAC + Window Controls */}
      <div className="flex items-center gap-2">
        {/* User Profile Pill (Avatar + Username + Quick Popover) */}
        <div className="relative" ref={popoverRef}>
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            title="Account & Local Profiles"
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
            <span className="text-[11.5px] font-medium max-w-[110px] truncate">
              {identity.username}
            </span>
            <ChevronDown
              className={`w-3 h-3 text-zinc-500 transition-transform duration-150 ${
                menuOpen ? "rotate-180 text-emerald-400" : ""
              }`}
            />
          </button>

          {menuOpen && (
            <div className="absolute right-0 mt-2 w-64 rounded-2xl glass-panel border-white/[0.1] shadow-[0_18px_48px_rgba(0,0,0,0.75)] p-3 space-y-2.5 animate-pop-in">
              {/* Identity Header */}
              <div className="flex items-center gap-3 pb-2.5 border-b border-white/[0.07]">
                <div className="w-10 h-10 rounded-full overflow-hidden bg-gradient-to-br from-emerald-500/30 to-cyan-500/30 border border-emerald-400/40 flex items-center justify-center shrink-0">
                  {identity.avatarDataUrl ? (
                    <img
                      src={identity.avatarDataUrl}
                      alt={identity.username}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="text-[13px] font-semibold text-emerald-200">
                      {initials || "P"}
                    </span>
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold text-zinc-100 truncate">
                    {identity.username}
                  </div>
                  <div className="text-[11px] text-emerald-400/90 truncate">
                    {activeProfile?.name ?? "Default Profile"}
                  </div>
                </div>
              </div>

              {/* Quick Local Profile Switcher */}
              {profiles.length > 0 && (
                <div className="space-y-1">
                  <p className="px-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-500">
                    Switch Profile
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

              {/* Customize Profile / Photo Action */}
              <button
                type="button"
                onClick={() => {
                  onNavigate("profiles");
                  setMenuOpen(false);
                }}
                className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-[12px] font-medium bg-white/[0.06] hover:bg-white/[0.11] text-zinc-100 border border-white/[0.08] transition-colors cursor-pointer"
              >
                <Settings2 className="w-3.5 h-3.5 text-emerald-400" />
                <span>Edit Profile &amp; Photo</span>
              </button>
            </div>
          )}
        </div>

        {/* Polling Status Indicator */}
        <div
          className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.03] border border-white/[0.06] text-[11px] text-zinc-400"
          title="Sensor polling pauses automatically (~0% CPU) when hidden in the System Tray."
        >
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              pollingActive
                ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.85)] animate-pulse"
                : "bg-zinc-600"
            }`}
          />
          <span className="font-mono text-[10.5px] tabular-nums">
            {pollingActive
              ? `${(pollingIntervalMs / 1000).toFixed(1)}s`
              : "Standby"}
          </span>
        </div>

        {/* UAC Privilege Badge */}
        <div
          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-medium ${
            isElevated
              ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-300"
              : "bg-amber-500/10 border-amber-500/20 text-amber-300"
          }`}
          title={
            isElevated
              ? "Running with Windows Administrator (UAC) privileges."
              : "Standard mode — Registry tweaks and Restore Points require Administrator."
          }
        >
          {isElevated ? (
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
          ) : (
            <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
          )}
          <span className="hidden md:inline">
            {isElevated ? "Admin" : "Standard"}
          </span>
        </div>

        <div className="w-px h-4 bg-white/[0.08] mx-0.5" />

        {/* Minimize */}
        <button
          type="button"
          onClick={handleMinimize}
          aria-label="Minimize window"
          title="Minimize"
          className="w-7 h-7 rounded-md flex items-center justify-center text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.07] transition-colors cursor-pointer"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>

        {/* Close to System Tray */}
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
