import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Activity,
  Check,
  HardDrive,
  Loader2,
  Network,
  Plus,
  RefreshCw,
  Shield,
} from "lucide-react";
import type { ProcessBandwidthItem } from "../types/system";

interface BandwidthHogsCardProps {
  previewMode?: boolean;
  onNotify: (kind: "success" | "info" | "error", text: string) => void;
}

const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

const PREVIEW_HOGS: ProcessBandwidthItem[] = [
  {
    name: "chrome.exe",
    pidCount: 14,
    diskReadKbs: 420.5,
    diskWriteKbs: 810.2,
    diskTotalKbs: 1230.7,
    cpuPercent: 4.2,
    ramMb: 1240,
    tcpConnections: 18,
    isProtected: false,
  },
  {
    name: "Discord.exe",
    pidCount: 6,
    diskReadKbs: 18.0,
    diskWriteKbs: 44.3,
    diskTotalKbs: 62.3,
    cpuPercent: 1.5,
    ramMb: 412,
    tcpConnections: 7,
    isProtected: false,
  },
  {
    name: "OneDrive.exe",
    pidCount: 1,
    diskReadKbs: 120.4,
    diskWriteKbs: 280.9,
    diskTotalKbs: 401.3,
    cpuPercent: 2.1,
    ramMb: 145,
    tcpConnections: 4,
    isProtected: false,
  },
];

function formatRate(kbs: number): string {
  if (kbs >= 1024) return `${(kbs / 1024).toFixed(1)} MB/s`;
  if (kbs >= 1) return `${kbs.toFixed(0)} KB/s`;
  return "0 KB/s";
}

export function BandwidthHogsCard({
  previewMode,
  onNotify,
}: BandwidthHogsCardProps) {
  const [items, setItems] = useState<ProcessBandwidthItem[]>(
    previewMode ? PREVIEW_HOGS : []
  );
  const [scanning, setScanning] = useState(false);
  const [addedNames, setAddedNames] = useState<Record<string, boolean>>({});
  const [busyName, setBusyName] = useState<string | null>(null);

  const handleScan = useCallback(async () => {
    if (!isTauriRuntime()) {
      setItems(PREVIEW_HOGS);
      return;
    }
    setScanning(true);
    try {
      const list = await invoke<ProcessBandwidthItem[]>("scan_bandwidth_hogs");
      setItems(list);
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string"
          ? err
          : "Could not scan background disk & network activity."
      );
    } finally {
      setScanning(false);
    }
  }, [onNotify]);

  const hasLoadedRef = useRef(false);

  useEffect(() => {
    if (!previewMode && !hasLoadedRef.current) {
      hasLoadedRef.current = true;
      handleScan();
    }
  }, [previewMode, handleScan]);

  const handleAddToFocus = async (exeName: string) => {
    if (!isTauriRuntime()) return;
    setBusyName(exeName);
    try {
      await invoke("add_focus_target", {
        exeName,
        label: exeName.replace(/\.exe$/i, ""),
        category: "Background",
        mode: "ecoQos",
      });
      setAddedNames((prev) => ({ ...prev, [exeName.toLowerCase()]: true }));
      onNotify("success", `Added ${exeName} to Focus Mode targets (EcoQoS).`);
    } catch (err) {
      const msg =
        typeof err === "string"
          ? err
          : `Could not add ${exeName} to Focus Mode.`;
      const alreadyExists = msg.toLowerCase().includes("already");
      onNotify(alreadyExists ? "info" : "error", msg);
      if (alreadyExists) {
        setAddedNames((prev) => ({ ...prev, [exeName.toLowerCase()]: true }));
      }
    } finally {
      setBusyName(null);
    }
  };

  return (
    <div className="glass-panel rounded-2xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Activity className="w-4 h-4 text-amber-400" />
          <div>
            <h2 className="text-[14px] font-semibold text-zinc-100">
              Background Disk &amp; Network Activity
            </h2>
            <p className="text-[11.5px] text-zinc-400">
              Spots background apps using SSD I/O or active TCP sockets that can
              cause ping spikes — send them to Focus Mode in 1 click.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleScan}
          disabled={scanning}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.07] text-zinc-200 transition-colors cursor-pointer disabled:opacity-50"
        >
          {scanning ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
          ) : (
            <RefreshCw className="w-3.5 h-3.5" />
          )}
          <span>{scanning ? "Sampling..." : "Scan Now"}</span>
        </button>
      </div>

      {items.length === 0 ? (
        <div className="rounded-xl px-4 py-6 text-center text-[12.5px] text-zinc-500 bg-white/[0.02] border border-white/[0.05]">
          {scanning
            ? "Sampling real-time disk I/O & TCP sockets (650 ms)..."
            : "System is quiet — no heavy background disk or network hogs detected."}
        </div>
      ) : (
        <div className="rounded-xl bg-white/[0.02] border border-white/[0.06] divide-y divide-white/[0.05] max-h-[320px] overflow-y-auto">
          {items.map((item) => {
            const key = item.name.toLowerCase();
            const isAdded = addedNames[key];
            const isHeavyDisk = item.diskTotalKbs >= 512;
            const isHeavyNet = item.tcpConnections >= 8;
            return (
              <div
                key={item.name}
                className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-[13px] font-medium text-zinc-100 truncate">
                      {item.name}
                    </span>
                    {item.pidCount > 1 && (
                      <span className="text-[10.5px] font-mono text-zinc-500">
                        ×{item.pidCount}
                      </span>
                    )}
                    {item.isProtected && (
                      <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-white/[0.05] text-zinc-400 border border-white/[0.06]">
                        <Shield className="w-2.5 h-2.5" />
                        Protected
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-3 mt-1 text-[11px] font-mono text-zinc-400">
                    <span
                      className={`inline-flex items-center gap-1 ${
                        isHeavyDisk ? "text-amber-300 font-semibold" : ""
                      }`}
                    >
                      <HardDrive className="w-3 h-3 text-zinc-500" />
                      {formatRate(item.diskTotalKbs)}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 ${
                        isHeavyNet ? "text-cyan-300 font-semibold" : ""
                      }`}
                    >
                      <Network className="w-3 h-3 text-zinc-500" />
                      {item.tcpConnections} TCP
                    </span>
                    <span>CPU {item.cpuPercent.toFixed(1)}%</span>
                    <span>{item.ramMb.toFixed(0)} MB</span>
                  </div>
                </div>

                {!item.isProtected && (
                  <button
                    type="button"
                    disabled={isAdded || busyName === item.name}
                    onClick={() => handleAddToFocus(item.name)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11.5px] font-medium border transition-colors cursor-pointer disabled:cursor-default ${
                      isAdded
                        ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-300"
                        : "bg-white/[0.04] hover:bg-emerald-500/15 border-white/[0.08] hover:border-emerald-500/30 text-zinc-200 hover:text-emerald-200"
                    }`}
                  >
                    {isAdded ? (
                      <>
                        <Check className="w-3 h-3" />
                        <span>In Focus</span>
                      </>
                    ) : (
                      <>
                        <Plus className="w-3 h-3" />
                        <span>Add to Focus</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
