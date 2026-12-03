import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  CheckCircle2,
  Download,
  Loader2,
  Package,
  RefreshCw,
} from "lucide-react";
import type { WingetScanResult } from "../types/system";

interface WingetUpdaterCardProps {
  onNotify: (kind: "success" | "info" | "error", text: string) => void;
}

const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export function WingetUpdaterCard({ onNotify }: WingetUpdaterCardProps) {
  const [result, setResult] = useState<WingetScanResult | null>(null);
  const [scanning, setScanning] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [updatedIds, setUpdatedIds] = useState<Record<string, boolean>>({});

  const handleScan = async () => {
    if (!isTauriRuntime() || scanning) return;
    setScanning(true);
    try {
      const res = await invoke<WingetScanResult>("check_winget_upgrades");
      setResult(res);
      onNotify("info", res.message);
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Could not scan winget upgrades."
      );
    } finally {
      setScanning(false);
    }
  };

  const handleUpgrade = async (id: string, name: string) => {
    if (!isTauriRuntime() || updatingId) return;
    setUpdatingId(id);
    try {
      const msg = await invoke<string>("upgrade_winget_package", {
        packageId: id,
      });
      setUpdatedIds((prev) => ({ ...prev, [id]: true }));
      onNotify("success", msg || `Updated ${name}.`);
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : `Failed to update ${name}.`
      );
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <div className="glass-panel rounded-2xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Package className="w-4.5 h-4.5 text-cyan-400" />
          <div>
            <h2 className="text-[14.5px] font-semibold text-zinc-100">
              Apps &amp; Gaming Runtimes Updater (winget)
            </h2>
            <p className="text-[12px] text-zinc-400">
              Checks for outdated Discord, OBS, Steam, VC++ Redistributables,
              and desktop tools via Windows Package Manager.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleScan}
          disabled={scanning}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[12px] font-medium bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-zinc-200 transition-colors cursor-pointer disabled:opacity-50"
        >
          {scanning ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400" />
          ) : (
            <RefreshCw className="w-3.5 h-3.5" />
          )}
          <span>{scanning ? "Scanning winget..." : "Scan Outdated Apps"}</span>
        </button>
      </div>

      {result && result.items.length === 0 && (
        <div className="rounded-xl px-4 py-4 flex items-center justify-center gap-2 text-[12.5px] text-emerald-300 bg-emerald-500/[0.05] border border-emerald-500/20">
          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          <span>{result.message}</span>
        </div>
      )}

      {result && result.items.length > 0 && (
        <div className="rounded-xl bg-white/[0.02] border border-white/[0.06] divide-y divide-white/[0.05] max-h-[280px] overflow-y-auto">
          {result.items.map((pkg) => {
            const done = Boolean(updatedIds[pkg.id]);
            const busy = updatingId === pkg.id;
            return (
              <div
                key={pkg.id}
                className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-[13px] font-medium text-zinc-100 truncate">
                      {pkg.name}
                    </span>
                    {pkg.isGamingRelevant && (
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/25">
                        Gaming / Runtime
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] font-mono text-zinc-400 mt-0.5">
                    {pkg.id} · {pkg.currentVersion} →{" "}
                    <span className="text-emerald-300">
                      {pkg.availableVersion}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={done || busy || updatingId !== null}
                  onClick={() => handleUpgrade(pkg.id, pkg.name)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11.5px] font-semibold border transition-colors cursor-pointer disabled:opacity-60 ${
                    done
                      ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-300"
                      : "bg-white/[0.05] hover:bg-emerald-500/20 border-white/[0.08] hover:border-emerald-500/35 text-zinc-100"
                  }`}
                >
                  {busy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : done ? (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {busy ? "Updating..." : done ? "Updated" : "Update"}
                  </span>
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
