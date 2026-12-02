import {
  Activity,
  DownloadCloud,
  Gamepad2,
  Loader2,
  Power,
  Shield,
  VolumeX,
} from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import type { NavTab } from "../types/system";

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  focusActive: boolean;
  activeTrigger: string | null;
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
    subtitle: "CPU, RAM & Estado",
    shortcut: "Ctrl+1",
    icon: Activity,
  },
  {
    id: "focus",
    label: "Game / Focus Mode",
    subtitle: "Boost, EcoQoS & Triggers",
    shortcut: "Ctrl+2",
    icon: Gamepad2,
  },
  {
    id: "debloat",
    label: "Gaming & Debloat",
    subtitle: "Registo & Appx Seguros",
    shortcut: "Ctrl+3",
    icon: Shield,
  },
];

const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export function Sidebar({
  activeTab,
  onSelectTab,
  focusActive,
  activeTrigger,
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
      {/* Navigation Links */}
      <nav className="space-y-1.5">
        <div className="px-2.5 pt-1 pb-2">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
            Módulos
          </p>
        </div>

        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          const showFocusDot = item.id === "focus" && focusActive;

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-all duration-150 cursor-pointer border ${
                isActive
                  ? "bg-white/[0.06] border-white/[0.1] text-zinc-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]"
                  : "bg-transparent border-transparent text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.03]"
              }`}
            >
              <div
                className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors relative ${
                  isActive
                    ? "bg-emerald-500/15 text-emerald-400 border border-emerald-500/25"
                    : "bg-white/[0.03] text-zinc-500 border border-white/[0.04]"
                }`}
              >
                <Icon className="w-4 h-4" />
                {showFocusDot && (
                  <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)] animate-pulse" />
                )}
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[13px] font-medium leading-tight truncate">
                    {item.label}
                  </span>
                  <span className="text-[9.5px] font-mono text-zinc-600 shrink-0">
                    {item.shortcut}
                  </span>
                </div>
                <div className="text-[11px] text-zinc-500 leading-tight mt-0.5 truncate">
                  {showFocusDot
                    ? activeTrigger
                      ? `Auto: ${activeTrigger}`
                      : "Ativo agora"
                    : item.subtitle}
                </div>
              </div>
            </button>
          );
        })}
      </nav>

      {/* Bottom: Zero-Footprint Status, Updater & Quit */}
      <div className="space-y-2 pt-3 border-t border-white/[0.06]">
        <div className="glass-panel rounded-xl p-3">
          <div className="flex items-center gap-2 text-emerald-400">
            <VolumeX className="w-3.5 h-3.5 shrink-0" />
            <span className="text-[11.5px] font-medium">Modo Silencioso</span>
          </div>
          <p className="text-[11px] text-zinc-500 mt-1 leading-relaxed">
            Fechar a janela envia o ZeroNoise para a{" "}
            <span className="text-zinc-300">System Tray</span> (~0% CPU).
          </p>
        </div>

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
                ? "A verificar..."
                : availableUpdateVersion
                ? `Atualizar v${availableUpdateVersion}`
                : "Procurar atualizações"}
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
          <span>Sair completamente</span>
        </button>
      </div>
    </aside>
  );
}
