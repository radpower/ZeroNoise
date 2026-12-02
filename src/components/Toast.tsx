import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";
import type { ToastMessage } from "../types/system";

interface ToastProps {
  toast: ToastMessage | null;
  onDismiss: () => void;
}

export function Toast({ toast, onDismiss }: ToastProps) {
  if (!toast) return null;

  const styles =
    toast.kind === "success"
      ? "border-emerald-500/35 text-emerald-100"
      : toast.kind === "error"
      ? "border-rose-500/35 text-rose-100"
      : "border-cyan-500/35 text-cyan-100";

  return (
    <div className="fixed bottom-4 right-4 z-50 max-w-sm animate-view-enter">
      <div
        className={`glass-panel rounded-xl px-4 py-3 shadow-[0_12px_36px_rgba(0,0,0,0.65)] flex items-center gap-3 text-[12.5px] ${styles}`}
      >
        {toast.kind === "success" ? (
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
        ) : toast.kind === "error" ? (
          <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
        ) : (
          <Info className="w-4 h-4 shrink-0 text-cyan-400" />
        )}
        <span className="leading-snug flex-1">{toast.text}</span>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss notification"
          className="text-zinc-400 hover:text-zinc-100 transition-colors cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
