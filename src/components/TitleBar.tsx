import { Minus, ShieldAlert, ShieldCheck, X } from "lucide-react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { invoke } from "@tauri-apps/api/core";

interface TitleBarProps {
  version: string;
  isElevated: boolean;
  pollingActive: boolean;
  pollingIntervalMs: number;
}

const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export function TitleBar({
  version,
  isElevated,
  pollingActive,
  pollingIntervalMs,
}: TitleBarProps) {
  const handleMinimize = async () => {
    if (!isTauriRuntime()) return;
    await getCurrentWindow().minimize();
  };

  const handleCloseToTray = async () => {
    if (!isTauriRuntime()) return;
    await invoke("hide_to_tray");
  };

  return (
    <header
      data-tauri-drag-region
      className="h-11 shrink-0 flex items-center justify-between px-3.5 border-b border-white/[0.06] bg-[#09090B]/95 backdrop-blur-md select-none"
    >
      {/* Left: Brand Identity */}
      <div
        data-tauri-drag-region
        className="flex items-center gap-2.5 pointer-events-none"
      >
        <div className="w-6 h-6 rounded-md bg-gradient-to-br from-zinc-800 to-zinc-950 border border-emerald-500/35 flex items-center justify-center shadow-[0_0_12px_rgba(16,185,129,0.16)]">
          <span className="text-[11px] font-bold tracking-tight text-emerald-400">
            Z
          </span>
        </div>
        <div className="flex items-baseline gap-2">
          <span className="text-[13px] font-semibold tracking-tight text-zinc-100">
            ZeroNoise
          </span>
          <span className="text-[10px] font-mono text-zinc-500">
            v{version}
          </span>
        </div>
      </div>

      {/* Right: Telemetry Pill + Privilege Pill + Window Controls */}
      <div className="flex items-center gap-2">
        {/* Polling Status Indicator */}
        <div
          className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.03] border border-white/[0.06] text-[11px] text-zinc-400"
          title="O polling de sensores pausa automaticamente (~0% CPU) quando a janela é escondida na bandeja."
        >
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              pollingActive
                ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.85)] animate-pulse"
                : "bg-zinc-600"
            }`}
          />
          <span className="font-mono text-[10.5px]">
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
              ? "A executar com privilégios de Administrador (UAC)."
              : "Sem elevação UAC — algumas ações de Registo e Ponto de Restauro requerem Administrador."
          }
        >
          {isElevated ? (
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
          ) : (
            <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
          )}
          <span className="hidden md:inline">
            {isElevated ? "Admin" : "Modo Padrão"}
          </span>
        </div>

        <div className="w-px h-4 bg-white/[0.08] mx-1" />

        {/* Minimize */}
        <button
          type="button"
          onClick={handleMinimize}
          aria-label="Minimizar janela"
          title="Minimizar"
          className="w-7 h-7 rounded-md flex items-center justify-center text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.07] transition-colors cursor-pointer"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>

        {/* Close to System Tray */}
        <button
          type="button"
          onClick={handleCloseToTray}
          aria-label="Esconder na bandeja do sistema"
          title="Fechar para a System Tray (~0% CPU)"
          className="w-7 h-7 rounded-md flex items-center justify-center text-zinc-400 hover:text-emerald-300 hover:bg-emerald-500/15 transition-colors cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </header>
  );
}
