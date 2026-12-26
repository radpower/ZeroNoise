import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  AlertTriangle,
  Cable,
  CheckCircle2,
  Gauge,
  Loader2,
  Play,
  RefreshCw,
  Wifi,
} from "lucide-react";
import type {
  BufferbloatResult,
  NetworkAdapterDiagnostics,
} from "../types/system";

interface BufferbloatCardProps {
  previewMode?: boolean;
  privacyMode?: boolean;
  onNotify: (kind: "success" | "info" | "error", text: string) => void;
}

const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

const PREVIEW_NIC: NetworkAdapterDiagnostics = {
  name: "Ethernet",
  description: "Realtek PCIe GbE Family Controller",
  mediaType: "Ethernet",
  linkSpeedMbps: 1000,
  linkSpeedLabel: "1 Gbps",
  ipv4: "192.168.1.42",
  gateway: "192.168.1.1",
  mtu: 1500,
  speedWarning: false,
  speedNote: "Optimal wired 1 Gbps connection (full Gigabit+ duplex).",
};

export function BufferbloatCard({
  previewMode,
  privacyMode,
  onNotify,
}: BufferbloatCardProps) {
  const [nic, setNic] = useState<NetworkAdapterDiagnostics | null>(
    previewMode ? PREVIEW_NIC : null
  );
  const [loadingNic, setLoadingNic] = useState(false);
  const [testingBloat, setTestingBloat] = useState(false);
  const [bloat, setBloat] = useState<BufferbloatResult | null>(null);

  const loadNic = useCallback(async () => {
    if (!isTauriRuntime()) {
      setNic(PREVIEW_NIC);
      return;
    }
    setLoadingNic(true);
    try {
      const data = await invoke<NetworkAdapterDiagnostics | null>(
        "get_network_adapter_diagnostics"
      );
      setNic(data);
    } catch {
      // ignore
    } finally {
      setLoadingNic(false);
    }
  }, []);

  const hasLoadedRef = useRef(false);

  useEffect(() => {
    if (!hasLoadedRef.current) {
      hasLoadedRef.current = true;
      loadNic();
    }
  }, [loadNic]);

  const handleRunBufferbloat = async () => {
    if (!isTauriRuntime() || testingBloat) return;
    setTestingBloat(true);
    try {
      const res = await invoke<BufferbloatResult>("run_bufferbloat_test");
      setBloat(res);
      onNotify(
        "success",
        `Bufferbloat Grade: ${res.grade} (Idle ${res.idlePingMs}ms → +${res.downloadDeltaMs}ms DL / +${res.uploadDeltaMs}ms UL).`
      );
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Bufferbloat test failed."
      );
    } finally {
      setTestingBloat(false);
    }
  };

  const gradeBadgeStyle = (grade: string) => {
    if (grade === "A+" || grade === "A")
      return "bg-emerald-500/20 text-emerald-300 border-emerald-500/35";
    if (grade === "B") return "bg-cyan-500/20 text-cyan-300 border-cyan-500/35";
    if (grade === "C")
      return "bg-amber-500/20 text-amber-300 border-amber-500/35";
    return "bg-rose-500/20 text-rose-300 border-rose-500/35";
  };

  return (
    <div className="glass-panel rounded-2xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Gauge className="w-4 h-4 text-emerald-400" />
          <div>
            <h2 className="text-[14px] font-semibold text-zinc-100">
              Bufferbloat Grade &amp; Network Adapter Link
            </h2>
            <p className="text-[11.5px] text-zinc-400">
              Verifies Gigabit Ethernet link speed &amp; measures ping spikes
              under active download/upload load.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadNic}
            disabled={loadingNic}
            className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.07] text-zinc-300 cursor-pointer"
            title="Refresh adapter info"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${loadingNic ? "animate-spin" : ""}`}
            />
          </button>
          <button
            type="button"
            onClick={handleRunBufferbloat}
            disabled={testingBloat}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-semibold bg-emerald-500 hover:bg-emerald-400 text-zinc-950 transition-colors cursor-pointer disabled:opacity-60"
          >
            {testingBloat ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Play className="w-3.5 h-3.5 fill-current" />
            )}
            <span>
              {testingBloat ? "Testing Load (~8s)..." : "Test Bufferbloat"}
            </span>
          </button>
        </div>
      </div>

      {/* Active Network Adapter Link Status */}
      {nic && (
        <div
          className={`rounded-xl p-3.5 border flex flex-wrap items-center justify-between gap-3 ${
            nic.speedWarning
              ? "bg-amber-500/[0.06] border-amber-500/30"
              : "bg-white/[0.02] border-white/[0.06]"
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {nic.mediaType === "Wi-Fi" ? (
              <Wifi className="w-4 h-4 text-cyan-400 shrink-0" />
            ) : (
              <Cable className="w-4 h-4 text-emerald-400 shrink-0" />
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-[13px] font-semibold text-zinc-100">
                  {nic.name} ({nic.linkSpeedLabel})
                </span>
                {nic.speedWarning ? (
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                )}
              </div>
              <div className="text-[11.5px] text-zinc-400 truncate">
                {nic.speedNote}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 font-mono text-[11px] text-zinc-400">
            <span>IP {privacyMode ? "•••.•••.•••.•••" : nic.ipv4}</span>
            <span>GW {privacyMode ? "•••.•••.•••.•••" : nic.gateway}</span>
            <span>MTU {nic.mtu}</span>
          </div>
        </div>
      )}

      {/* Bufferbloat Grade Result */}
      {bloat && (
        <div className="rounded-xl p-4 bg-white/[0.02] border border-white/[0.07] flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div
              className={`w-14 h-14 rounded-2xl border flex items-center justify-center text-[24px] font-mono font-extrabold ${gradeBadgeStyle(
                bloat.grade
              )}`}
            >
              {bloat.grade}
            </div>
            <div>
              <div className="text-[13px] font-semibold text-zinc-100">
                Bufferbloat Rating
              </div>
              <p className="text-[11.5px] text-zinc-400 max-w-md">
                {bloat.summary}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3 font-mono text-center">
            <div className="px-3 py-2 rounded-lg bg-black/30 border border-white/[0.06]">
              <div className="text-[10px] text-zinc-500">IDLE</div>
              <div className="text-[14px] font-bold text-zinc-100">
                {bloat.idlePingMs}ms
              </div>
            </div>
            <div className="px-3 py-2 rounded-lg bg-black/30 border border-white/[0.06]">
              <div className="text-[10px] text-zinc-500">DL LOAD</div>
              <div className="text-[14px] font-bold text-cyan-300">
                +{bloat.downloadDeltaMs}ms
              </div>
            </div>
            <div className="px-3 py-2 rounded-lg bg-black/30 border border-white/[0.06]">
              <div className="text-[10px] text-zinc-500">UL LOAD</div>
              <div className="text-[14px] font-bold text-violet-300">
                +{bloat.uploadDeltaMs}ms
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
