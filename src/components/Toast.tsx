import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";
import type { ToastMessage } from "../types/system";

interface ToastProps {
  toast: ToastMessage | null;
  onDismiss: () => void;
}

export function Toast({ toast, onDismiss }: ToastProps) {
  if (!toast) return null;

  const accentBar =
    toast.kind === "success"
      ? "bg-emerald-400"
      : toast.kind === "error"
      ? "bg-rose-400"
      : "bg-cyan-400";

  return (
    <div
      key={toast.id}
      className="fixed bottom-4 right-4 z-50 max-w-sm animate-view-enter"
    >
      <div className="relative overflow-hidden rounded-lg bg-[#141418] border border-white/[0.09] shadow-[0_14px_36px_rgba(0,0,0,0.65)] pl-3.5 pr-3 py-2.5 flex items-center gap-2.5 text-[12.5px] text-zinc-100">
        <span
          aria-hidden="true"
          className={`absolute left-0 top-0 bottom-0 w-0.5 ${accentBar}`}
        />
        {toast.kind === "success" ? (
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
        ) : toast.kind === "error" ? (
          <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
        ) : (
          <Info className="w-4 h-4 shrink-0 text-cyan-400" />
        )}
        <span className="leading-snug flex-1 text-zinc-100">{toast.text}</span>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss notification"
          className="p-0.5 rounded text-zinc-500 hover:text-zinc-100 transition-colors cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
