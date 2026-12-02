import { Download, Loader2, Sparkles, X } from "lucide-react";

export interface AvailableUpdateInfo {
  version: string;
  body?: string;
}

interface UpdateBannerProps {
  update: AvailableUpdateInfo | null;
  downloading: boolean;
  progressPercent: number;
  onInstall: () => void;
  onDismiss: () => void;
}

export function UpdateBanner({
  update,
  downloading,
  progressPercent,
  onInstall,
  onDismiss,
}: UpdateBannerProps) {
  if (!update) return null;

  return (
    <div className="shrink-0 px-4 py-2.5 bg-emerald-500/[0.08] border-b border-emerald-500/25 flex flex-wrap items-center justify-between gap-3 animate-view-enter">
      <div className="flex items-center gap-2.5 min-w-0">
        <Sparkles className="w-4 h-4 text-emerald-400 shrink-0" />
        <div className="text-[12.5px] text-zinc-200 truncate">
          New version{" "}
          <span className="font-mono font-semibold text-emerald-300">
            v{update.version}
          </span>{" "}
          is available on GitHub!
          {update.body && (
            <span className="text-zinc-400 ml-2 hidden md:inline">
              — {update.body.split("\n")[0].slice(0, 80)}
            </span>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2.5">
        {downloading && (
          <div className="flex items-center gap-2">
            <div className="w-28 h-1.5 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full bg-emerald-400 transition-all duration-200"
                style={{ width: `${Math.min(progressPercent, 100)}%` }}
              />
            </div>
            <span className="text-[11px] font-mono text-emerald-300 tabular-nums">
              {progressPercent}%
            </span>
          </div>
        )}

        <button
          type="button"
          onClick={onInstall}
          disabled={downloading}
          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-[12px] font-semibold bg-emerald-500 hover:bg-emerald-400 text-zinc-950 transition-colors cursor-pointer disabled:opacity-60"
        >
          {downloading ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Download className="w-3.5 h-3.5" />
          )}
          <span>{downloading ? "Installing..." : "Update Now"}</span>
        </button>

        {!downloading && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss update banner"
            className="text-zinc-400 hover:text-zinc-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}
