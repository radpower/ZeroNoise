import { useCallback, useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Activity,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Flame,
  Gauge,
  Globe,
  HardDrive,
  Loader2,
  Power,
  RefreshCw,
  RotateCcw,
  Shield,
  ShieldCheck,
  Trash2,
  Wifi,
  Zap,
} from "lucide-react";
import type {
  CleanCategoryInfo,
  CleanExecutionResult,
  DnsBenchmarkItem,
  SpeedtestResult,
  StartupAppEntry,
} from "../types/system";

type ToolSubTab = "network" | "cleaner" | "startup";

interface ToolsViewProps {
  isElevated: boolean;
  previewMode?: boolean;
  onNotify: (kind: "success" | "info" | "error", text: string) => void;
}

const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

const PREVIEW_DNS: DnsBenchmarkItem[] = [
  {
    id: "cloudflare",
    name: "Cloudflare",
    primary: "1.1.1.1",
    secondary: "1.0.0.1",
    avgMs: 9.4,
    reachable: true,
  },
  {
    id: "google",
    name: "Google DNS",
    primary: "8.8.8.8",
    secondary: "8.8.4.4",
    avgMs: 14.2,
    reachable: true,
  },
  {
    id: "quad9",
    name: "Quad9 Security",
    primary: "9.9.9.9",
    secondary: "149.112.112.112",
    avgMs: 18.6,
    reachable: true,
  },
  {
    id: "opendns",
    name: "Cisco OpenDNS",
    primary: "208.67.222.222",
    secondary: "208.67.220.220",
    avgMs: 21.1,
    reachable: true,
  },
];

const PREVIEW_SPEEDTEST: SpeedtestResult = {
  pingMs: 11.4,
  jitterMs: 1.8,
  downloadMbps: 486.2,
  uploadMbps: 214.5,
  server: "Cloudflare Edge (speed.cloudflare.com)",
};

const PREVIEW_CLEAN: CleanCategoryInfo[] = [
  {
    id: "user_temp",
    title: "User Temp Files (%TEMP%)",
    description: "Temporary installer leftovers, logs, and app scratch files.",
    sizeMb: 642.4,
    fileCount: 1284,
    available: true,
  },
  {
    id: "windows_temp",
    title: "Windows System Temp",
    description: "System-wide temporary files in C:\\Windows\\Temp.",
    sizeMb: 184.2,
    fileCount: 312,
    available: true,
  },
  {
    id: "dx_shader_cache",
    title: "DirectX Shader Cache",
    description:
      "Compiled DirectX shader cache (safely rebuilt automatically when needed).",
    sizeMb: 412.8,
    fileCount: 94,
    available: true,
  },
  {
    id: "nvidia_cache",
    title: "NVIDIA Shader Cache (DXCache / GLCache)",
    description:
      "Clears stale NVIDIA shader caches that can cause stutter after driver updates.",
    sizeMb: 826.5,
    fileCount: 218,
    available: true,
  },
  {
    id: "amd_cache",
    title: "AMD Shader Cache (DxCache / GLCache)",
    description: "Clears stale AMD shader caches after Adrenalin driver updates.",
    sizeMb: 0,
    fileCount: 0,
    available: false,
  },
  {
    id: "delivery_opt_cache",
    title: "Windows Delivery Optimization Cache",
    description:
      "Leftover Windows Update peer-delivery cache files (safe to clear).",
    sizeMb: 218.0,
    fileCount: 41,
    available: true,
  },
];

const PREVIEW_STARTUP: StartupAppEntry[] = [
  {
    id: "user:ZeroNoise",
    name: "ZeroNoise",
    command: '"C:\\Program Files\\ZeroNoise\\zeronoise.exe" --minimized',
    scope: "user",
    enabled: true,
    isProtected: true,
  },
  {
    id: "user:Discord",
    name: "Discord",
    command: "C:\\Users\\Player\\AppData\\Local\\Discord\\Update.exe --processStart Discord.exe",
    scope: "user",
    enabled: true,
    isProtected: false,
  },
  {
    id: "user:Steam",
    name: "Steam",
    command: '"C:\\Program Files (x86)\\Steam\\steam.exe" -silent',
    scope: "user",
    enabled: true,
    isProtected: false,
  },
  {
    id: "user:Spotify",
    name: "Spotify",
    command: "C:\\Users\\Player\\AppData\\Roaming\\Spotify\\Spotify.exe --autostart",
    scope: "user",
    enabled: false,
    isProtected: false,
  },
  {
    id: "machine:SecurityHealth",
    name: "Windows Security Notification",
    command: "%windir%\\system32\\SecurityHealthSystray.exe",
    scope: "machine",
    enabled: true,
    isProtected: true,
  },
];

export function ToolsView({
  isElevated,
  previewMode,
  onNotify,
}: ToolsViewProps) {
  const [subTab, setSubTab] = useState<ToolSubTab>("network");

  // Network & Speedtest state
  const [speedtesting, setSpeedtesting] = useState(false);
  const [speedResult, setSpeedResult] = useState<SpeedtestResult | null>(
    previewMode ? PREVIEW_SPEEDTEST : null
  );
  const [dnsList, setDnsList] = useState<DnsBenchmarkItem[]>(
    previewMode ? PREVIEW_DNS : []
  );
  const [benchmarkingDns, setBenchmarkingDns] = useState(false);
  const [applyingDnsId, setApplyingDnsId] = useState<string | null>(null);
  const [flushingDns, setFlushingDns] = useState(false);

  // Cleaner state
  const [cleanCategories, setCleanCategories] = useState<CleanCategoryInfo[]>(
    previewMode ? PREVIEW_CLEAN : []
  );
  const [selectedCleanIds, setSelectedCleanIds] = useState<string[]>([
    "user_temp",
    "windows_temp",
    "dx_shader_cache",
    "nvidia_cache",
    "amd_cache",
    "delivery_opt_cache",
  ]);
  const [scanningJunk, setScanningJunk] = useState(false);
  const [cleaningJunk, setCleaningJunk] = useState(false);
  const [lastCleanResult, setLastCleanResult] =
    useState<CleanExecutionResult | null>(null);

  // Startup Manager state
  const [startupApps, setStartupApps] = useState<StartupAppEntry[]>(
    previewMode ? PREVIEW_STARTUP : []
  );
  const [loadingStartup, setLoadingStartup] = useState(false);
  const [busyStartupId, setBusyStartupId] = useState<string | null>(null);

  // Handlers — Network
  const handleBenchmarkDns = useCallback(async () => {
    if (!isTauriRuntime() || benchmarkingDns) return;
    setBenchmarkingDns(true);
    try {
      const items = await invoke<DnsBenchmarkItem[]>("benchmark_dns_servers");
      setDnsList(items);
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Failed to benchmark DNS servers."
      );
    } finally {
      setBenchmarkingDns(false);
    }
  }, [benchmarkingDns, onNotify]);

  const handleRunSpeedtest = async () => {
    if (!isTauriRuntime() || speedtesting) return;
    setSpeedtesting(true);
    try {
      const res = await invoke<SpeedtestResult>("run_speedtest");
      setSpeedResult(res);
      onNotify(
        "success",
        `Speedtest complete: ${res.downloadMbps.toFixed(1)} Mbps down / ${res.uploadMbps.toFixed(1)} Mbps up (${res.pingMs.toFixed(1)} ms).`
      );
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string"
          ? err
          : "Speedtest failed. Check your internet connection."
      );
    } finally {
      setSpeedtesting(false);
    }
  };

  const handleApplyDns = async (providerId: string) => {
    if (!isTauriRuntime() || applyingDnsId) return;
    setApplyingDnsId(providerId);
    try {
      const msg = await invoke<string>("apply_dns_provider", { providerId });
      onNotify("success", msg);
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Failed to apply DNS provider."
      );
    } finally {
      setApplyingDnsId(null);
    }
  };

  const handleFlushDns = async () => {
    if (!isTauriRuntime() || flushingDns) return;
    setFlushingDns(true);
    try {
      const msg = await invoke<string>("flush_dns_cache");
      onNotify("success", msg);
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Failed to flush DNS cache."
      );
    } finally {
      setFlushingDns(false);
    }
  };

  // Handlers — Junk & Shader Cleaner
  const handleScanJunk = useCallback(async () => {
    if (!isTauriRuntime() || scanningJunk) return;
    setScanningJunk(true);
    try {
      const cats = await invoke<CleanCategoryInfo[]>("scan_cleanable_junk");
      setCleanCategories(cats);
      setSelectedCleanIds(
        cats.filter((c) => c.available && c.sizeMb > 0).map((c) => c.id)
      );
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Failed to scan temp & shader caches."
      );
    } finally {
      setScanningJunk(false);
    }
  }, [scanningJunk, onNotify]);

  const handleRunCleanup = async () => {
    if (!isTauriRuntime() || cleaningJunk || selectedCleanIds.length === 0) {
      return;
    }
    setCleaningJunk(true);
    try {
      const res = await invoke<CleanExecutionResult>("run_safe_cleanup", {
        categoryIds: selectedCleanIds,
      });
      setCleanCategories(res.categories);
      setLastCleanResult(res);
      onNotify("success", res.message);
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Safe cleanup failed."
      );
    } finally {
      setCleaningJunk(false);
    }
  };

  const toggleCleanCategory = (id: string) => {
    setSelectedCleanIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  // Handlers — Startup Apps
  const handleLoadStartup = useCallback(async () => {
    if (!isTauriRuntime() || loadingStartup) return;
    setLoadingStartup(true);
    try {
      const list = await invoke<StartupAppEntry[]>("list_startup_apps");
      setStartupApps(list);
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Failed to read Windows startup apps."
      );
    } finally {
      setLoadingStartup(false);
    }
  }, [loadingStartup, onNotify]);

  const handleToggleStartup = async (app: StartupAppEntry) => {
    if (!isTauriRuntime() || busyStartupId || app.isProtected) return;
    setBusyStartupId(app.id);
    try {
      const updated = await invoke<StartupAppEntry[]>(
        "set_startup_app_enabled",
        {
          scope: app.scope,
          name: app.name,
          enable: !app.enabled,
        }
      );
      setStartupApps(updated);
      onNotify(
        "success",
        `${app.name} ${!app.enabled ? "enabled" : "disabled"} at Windows startup.`
      );
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Failed to update startup item."
      );
    } finally {
      setBusyStartupId(null);
    }
  };

  // Lazy load when switching sub-tabs
  useEffect(() => {
    if (!isTauriRuntime()) return;
    if (subTab === "network" && dnsList.length === 0) {
      handleBenchmarkDns();
    } else if (subTab === "cleaner" && cleanCategories.length === 0) {
      handleScanJunk();
    } else if (subTab === "startup" && startupApps.length === 0) {
      handleLoadStartup();
    }
  }, [
    subTab,
    dnsList.length,
    cleanCategories.length,
    startupApps.length,
    handleBenchmarkDns,
    handleScanJunk,
    handleLoadStartup,
  ]);

  const totalSelectedMb = useMemo(
    () =>
      cleanCategories
        .filter((c) => selectedCleanIds.includes(c.id))
        .reduce((acc, c) => acc + c.sizeMb, 0),
    [cleanCategories, selectedCleanIds]
  );

  const fastestDnsId = useMemo(() => {
    const reachable = dnsList.filter((d) => d.reachable && d.avgMs !== null);
    if (reachable.length === 0) return null;
    return reachable.reduce((best, cur) =>
      (cur.avgMs ?? 9999) < (best.avgMs ?? 9999) ? cur : best
    ).id;
  }, [dnsList]);

  return (
    <section
      key="tools"
      className="animate-view-enter max-w-4xl mx-auto space-y-5 pb-4"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-100">
            System Tools
          </h1>
          <p className="text-[13px] text-zinc-400 mt-1">
            Built-in Internet Speedtester, DNS ping optimizer, safe Temp &amp;
            GPU shader cleaner, and Startup Apps manager.
          </p>
        </div>

        {/* Sub-tab Segmented Control */}
        <div className="inline-flex items-center p-1 rounded-xl bg-white/[0.03] border border-white/[0.07]">
          <button
            type="button"
            onClick={() => setSubTab("network")}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium transition-all cursor-pointer ${
              subTab === "network"
                ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/25"
                : "text-zinc-400 hover:text-zinc-200 border border-transparent"
            }`}
          >
            <Wifi className="w-3.5 h-3.5" />
            <span>Network &amp; Speedtest</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab("cleaner")}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium transition-all cursor-pointer ${
              subTab === "cleaner"
                ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/25"
                : "text-zinc-400 hover:text-zinc-200 border border-transparent"
            }`}
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Temp &amp; Shaders</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab("startup")}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium transition-all cursor-pointer ${
              subTab === "startup"
                ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/25"
                : "text-zinc-400 hover:text-zinc-200 border border-transparent"
            }`}
          >
            <Power className="w-3.5 h-3.5" />
            <span>Startup Apps</span>
          </button>
        </div>
      </div>

      {/* =================================================================== */}
      {/* TAB 1: NETWORK OPTIMIZER & BUILT-IN INTERNET SPEEDTESTER            */}
      {/* =================================================================== */}
      {subTab === "network" && (
        <div className="space-y-4 animate-view-enter">
          {/* Speedtester Card */}
          <div className="glass-panel rounded-2xl p-5 space-y-4 border-emerald-500/15">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-500/12 border border-emerald-500/25 flex items-center justify-center text-emerald-400">
                  <Gauge className="w-4.5 h-4.5" />
                </div>
                <div>
                  <h2 className="text-[15px] font-semibold text-zinc-100">
                    Built-in Internet Speedtester
                  </h2>
                  <p className="text-[12px] text-zinc-400">
                    Measures live Ping, Jitter, Download, and Upload directly
                    against Cloudflare Edge servers.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleRunSpeedtest}
                disabled={speedtesting}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-[12.5px] font-semibold bg-emerald-500 hover:bg-emerald-400 active:scale-[0.98] text-zinc-950 shadow-[0_0_20px_rgba(16,185,129,0.28)] transition-all cursor-pointer disabled:opacity-60 disabled:cursor-wait"
              >
                {speedtesting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Zap className="w-4 h-4" />
                )}
                <span>
                  {speedtesting ? "Testing Connection..." : "Start Speedtest"}
                </span>
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
              <div className="rounded-xl bg-white/[0.025] border border-white/[0.06] p-3.5">
                <div className="flex items-center justify-between text-[11px] text-zinc-400">
                  <span>Ping (Latency)</span>
                  <Activity className="w-3.5 h-3.5 text-emerald-400" />
                </div>
                <p className="mt-2 text-2xl font-semibold font-mono tabular-nums text-zinc-100">
                  {speedResult ? speedResult.pingMs.toFixed(1) : "—"}
                  <span className="text-xs font-normal text-zinc-500 ml-1">
                    ms
                  </span>
                </p>
              </div>

              <div className="rounded-xl bg-white/[0.025] border border-white/[0.06] p-3.5">
                <div className="flex items-center justify-between text-[11px] text-zinc-400">
                  <span>Jitter</span>
                  <Flame className="w-3.5 h-3.5 text-amber-400" />
                </div>
                <p className="mt-2 text-2xl font-semibold font-mono tabular-nums text-zinc-100">
                  {speedResult ? speedResult.jitterMs.toFixed(1) : "—"}
                  <span className="text-xs font-normal text-zinc-500 ml-1">
                    ms
                  </span>
                </p>
              </div>

              <div className="rounded-xl bg-white/[0.025] border border-white/[0.06] p-3.5">
                <div className="flex items-center justify-between text-[11px] text-zinc-400">
                  <span>Download</span>
                  <ArrowDown className="w-3.5 h-3.5 text-cyan-400" />
                </div>
                <p className="mt-2 text-2xl font-semibold font-mono tabular-nums text-cyan-300">
                  {speedResult ? speedResult.downloadMbps.toFixed(1) : "—"}
                  <span className="text-xs font-normal text-zinc-500 ml-1">
                    Mbps
                  </span>
                </p>
              </div>

              <div className="rounded-xl bg-white/[0.025] border border-white/[0.06] p-3.5">
                <div className="flex items-center justify-between text-[11px] text-zinc-400">
                  <span>Upload</span>
                  <ArrowUp className="w-3.5 h-3.5 text-violet-400" />
                </div>
                <p className="mt-2 text-2xl font-semibold font-mono tabular-nums text-violet-300">
                  {speedResult ? speedResult.uploadMbps.toFixed(1) : "—"}
                  <span className="text-xs font-normal text-zinc-500 ml-1">
                    Mbps
                  </span>
                </p>
              </div>
            </div>

            {speedResult && (
              <p className="text-[11px] text-zinc-500 flex items-center justify-between">
                <span>Test server: {speedResult.server}</span>
                <span className="text-emerald-400">
                  {speedResult.pingMs < 25
                    ? "Excellent for competitive gaming"
                    : speedResult.pingMs < 55
                    ? "Good latency for online play"
                    : "Elevated ping — try a faster DNS or Ethernet"}
                </span>
              </p>
            )}
          </div>

          {/* DNS Benchmark & Optimizer */}
          <div className="glass-panel rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Globe className="w-4.5 h-4.5 text-cyan-400" />
                <div>
                  <h2 className="text-[14.5px] font-semibold text-zinc-100">
                    Gaming DNS Benchmark &amp; 1-Click Switcher
                  </h2>
                  <p className="text-[12px] text-zinc-400">
                    Test real TCP latency from your PC and switch active
                    adapters cleanly (100% reversible to ISP DHCP).
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleFlushDns}
                  disabled={flushingDns}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11.5px] font-medium bg-white/[0.04] hover:bg-white/[0.08] text-zinc-200 border border-white/[0.08] transition-colors cursor-pointer disabled:opacity-60"
                >
                  {flushingDns ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5 text-emerald-400" />
                  )}
                  <span>Flush DNS</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleApplyDns("dhcp")}
                  disabled={Boolean(applyingDnsId)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11.5px] font-medium bg-white/[0.04] hover:bg-white/[0.08] text-zinc-300 border border-white/[0.08] transition-colors cursor-pointer disabled:opacity-60"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Restore DHCP</span>
                </button>

                <button
                  type="button"
                  onClick={handleBenchmarkDns}
                  disabled={benchmarkingDns}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11.5px] font-medium bg-cyan-500/12 hover:bg-cyan-500/20 text-cyan-300 border border-cyan-500/25 transition-colors cursor-pointer disabled:opacity-60"
                >
                  {benchmarkingDns ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Activity className="w-3.5 h-3.5" />
                  )}
                  <span>Re-Ping</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {dnsList.length === 0 && benchmarkingDns ? (
                <div className="md:col-span-2 py-8 text-center text-[12.5px] text-zinc-500">
                  Measuring DNS server latencies...
                </div>
              ) : (
                dnsList.map((dns) => {
                  const isFastest = dns.id === fastestDnsId;
                  const isApplying = applyingDnsId === dns.id;
                  return (
                    <div
                      key={dns.id}
                      className={`rounded-xl p-3.5 border flex items-center justify-between gap-3 transition-colors ${
                        isFastest
                          ? "bg-emerald-500/[0.06] border-emerald-500/30"
                          : "bg-white/[0.02] border-white/[0.06]"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-[13px] font-semibold text-zinc-100">
                            {dns.name}
                          </span>
                          {isFastest && (
                            <span className="text-[9.5px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                              Fastest
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] font-mono text-zinc-500 mt-0.5">
                          {dns.primary} · {dns.secondary}
                        </p>
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0">
                        <span
                          className={`text-[13px] font-mono font-semibold tabular-nums ${
                            dns.reachable
                              ? isFastest
                                ? "text-emerald-300"
                                : "text-zinc-200"
                              : "text-rose-400"
                          }`}
                        >
                          {dns.avgMs !== null ? `${dns.avgMs.toFixed(1)} ms` : "Timeout"}
                        </span>

                        <button
                          type="button"
                          onClick={() => handleApplyDns(dns.id)}
                          disabled={Boolean(applyingDnsId) || !isElevated}
                          title={
                            isElevated
                              ? `Apply ${dns.name} DNS`
                              : "Requires Administrator elevation"
                          }
                          className="px-3 py-1.5 rounded-lg text-[11.5px] font-medium bg-white/[0.06] hover:bg-emerald-500/20 hover:text-emerald-300 text-zinc-200 border border-white/[0.08] hover:border-emerald-500/30 transition-colors cursor-pointer disabled:opacity-50"
                        >
                          {isApplying ? "Applying..." : "Apply"}
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 2: SAFE JUNK, TEMP & GPU SHADER CACHE CLEANER                   */}
      {/* =================================================================== */}
      {subTab === "cleaner" && (
        <div className="space-y-4 animate-view-enter">
          <div className="glass-panel rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4 border-emerald-500/15">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-500/12 border border-emerald-500/25 flex items-center justify-center text-emerald-400">
                <HardDrive className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-[15px] font-semibold text-zinc-100">
                  Safe Temp &amp; GPU Shader Cache Cleaner
                </h2>
                <p className="text-[12px] text-zinc-400">
                  Selected to reclaim:{" "}
                  <strong className="font-mono tabular-nums text-emerald-300">
                    {totalSelectedMb.toFixed(1)} MB
                  </strong>{" "}
                  • locked/in-use files are automatically skipped.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleScanJunk}
                disabled={scanningJunk || cleaningJunk}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-[12px] font-medium bg-white/[0.05] hover:bg-white/[0.1] text-zinc-200 border border-white/[0.08] transition-colors cursor-pointer disabled:opacity-60"
              >
                {scanningJunk ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                <span>Rescan</span>
              </button>

              <button
                type="button"
                onClick={handleRunCleanup}
                disabled={
                  cleaningJunk || scanningJunk || selectedCleanIds.length === 0
                }
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-[12.5px] font-semibold bg-emerald-500 hover:bg-emerald-400 active:scale-[0.98] text-zinc-950 shadow-[0_0_18px_rgba(16,185,129,0.28)] transition-all cursor-pointer disabled:opacity-50"
              >
                {cleaningJunk ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                <span>
                  {cleaningJunk
                    ? "Cleaning..."
                    : `Clean Selected (${totalSelectedMb.toFixed(0)} MB)`}
                </span>
              </button>
            </div>
          </div>

          {lastCleanResult && (
            <div className="glass-panel rounded-xl px-4 py-3 border-emerald-500/25 flex items-center justify-between text-[12.5px] text-emerald-300 animate-view-enter">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{lastCleanResult.message}</span>
              </div>
              <button
                type="button"
                onClick={() => setLastCleanResult(null)}
                className="text-[11px] text-zinc-400 hover:text-zinc-200 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          <div className="space-y-2.5">
            {scanningJunk && cleanCategories.length === 0 ? (
              <div className="glass-panel rounded-2xl p-10 text-center text-[13px] text-zinc-500">
                Scanning Windows Temp and GPU Shader Caches...
              </div>
            ) : (
              cleanCategories.map((cat) => {
                const checked = selectedCleanIds.includes(cat.id);
                return (
                  <label
                    key={cat.id}
                    className={`glass-panel rounded-2xl p-4 flex items-center justify-between gap-4 transition-colors ${
                      cat.available
                        ? "cursor-pointer hover:border-white/[0.14]"
                        : "opacity-50 cursor-not-allowed"
                    } ${checked ? "border-emerald-500/25" : ""}`}
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={!cat.available}
                        onChange={() => toggleCleanCategory(cat.id)}
                        className="mt-1 accent-emerald-500 w-4 h-4 rounded cursor-pointer"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-[13.5px] font-medium text-zinc-100">
                            {cat.title}
                          </span>
                          {!cat.available && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/[0.04] text-zinc-500">
                              Not present
                            </span>
                          )}
                        </div>
                        <p className="text-[12px] text-zinc-400 mt-0.5">
                          {cat.description}
                        </p>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <p className="text-[14px] font-semibold font-mono tabular-nums text-zinc-100">
                        {cat.sizeMb.toFixed(1)} MB
                      </p>
                      <p className="text-[11px] font-mono text-zinc-500 tabular-nums">
                        {cat.fileCount.toLocaleString()} files
                      </p>
                    </div>
                  </label>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 3: WINDOWS STARTUP APPS MANAGER                                 */}
      {/* =================================================================== */}
      {subTab === "startup" && (
        <div className="space-y-4 animate-view-enter">
          <div className="glass-panel rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-cyan-500/12 border border-cyan-500/25 flex items-center justify-center text-cyan-400">
                <Power className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-[15px] font-semibold text-zinc-100">
                  Windows Startup Apps Manager
                </h2>
                <p className="text-[12px] text-zinc-400">
                  Uses official Windows <code>StartupApproved\Run</code> flags —
                  non-destructive, 100% reversible, identical to Task Manager.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleLoadStartup}
              disabled={loadingStartup}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-[12px] font-medium bg-white/[0.05] hover:bg-white/[0.1] text-zinc-200 border border-white/[0.08] transition-colors cursor-pointer disabled:opacity-60"
            >
              {loadingStartup ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              <span>Refresh</span>
            </button>
          </div>

          <div className="space-y-2">
            {loadingStartup && startupApps.length === 0 ? (
              <div className="glass-panel rounded-2xl p-10 text-center text-[13px] text-zinc-500">
                Reading Windows startup entries...
              </div>
            ) : startupApps.length === 0 ? (
              <div className="glass-panel rounded-2xl p-10 text-center text-[13px] text-zinc-500">
                No startup applications found in Registry Run keys.
              </div>
            ) : (
              startupApps.map((app) => {
                const isBusy = busyStartupId === app.id;
                return (
                  <div
                    key={app.id}
                    className="glass-panel rounded-2xl px-4 py-3.5 flex items-center justify-between gap-4"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[13.5px] font-medium text-zinc-100 truncate">
                          {app.name}
                        </span>
                        <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-white/[0.04] text-zinc-400 border border-white/[0.06]">
                          {app.scope === "machine" ? "All Users" : "Current User"}
                        </span>
                        {app.isProtected && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded bg-emerald-500/12 text-emerald-300 border border-emerald-500/25">
                            <Shield className="w-2.5 h-2.5" />
                            Protected
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] font-mono text-zinc-500 truncate mt-1">
                        {app.command}
                      </p>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={app.enabled}
                      disabled={app.isProtected || isBusy}
                      onClick={() => handleToggleStartup(app)}
                      title={
                        app.isProtected
                          ? "Protected system/anti-cheat startup entry"
                          : app.enabled
                          ? "Disable at Windows startup"
                          : "Enable at Windows startup"
                      }
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
                        app.isProtected
                          ? "opacity-40 cursor-not-allowed bg-emerald-500/30 border-emerald-500/30"
                          : app.enabled
                          ? "bg-emerald-500 border-emerald-400 cursor-pointer"
                          : "bg-zinc-800 border-white/10 cursor-pointer"
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                          app.enabled ? "translate-x-5" : "translate-x-1"
                        }`}
                      />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Safety Footer */}
      <div className="glass-panel rounded-2xl p-4 flex items-start gap-3 border-emerald-500/15">
        <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
        <p className="text-[12px] text-zinc-400 leading-relaxed">
          <strong className="text-zinc-200 font-medium">
            100% Safe &amp; Anti-Cheat Compliant:
          </strong>{" "}
          All network, cleanup, and startup tools use standard Windows APIs and
          never touch game files, drivers, or anti-cheat services.
        </p>
      </div>
    </section>
  );
}
