import { useCallback, useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Activity,
  CheckCircle2,
  Globe,
  HardDrive,
  Loader2,
  Power,
  Radio,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  ShieldCheck,
  Trash2,
  Wifi,
} from "lucide-react";
import { OoklaSpeedtestCard } from "./OoklaSpeedtestCard";
import type {
  CleanCategoryInfo,
  CleanExecutionResult,
  DnsBenchmarkItem,
  GameServerPingItem,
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
    avgMs: 6.4,
    reachable: true,
  },
  {
    id: "google",
    name: "Google DNS",
    primary: "8.8.8.8",
    secondary: "8.8.4.4",
    avgMs: 11.2,
    reachable: true,
  },
  {
    id: "quad9",
    name: "Quad9 Security",
    primary: "9.9.9.9",
    secondary: "149.112.112.112",
    avgMs: 16.5,
    reachable: true,
  },
  {
    id: "opendns",
    name: "Cisco OpenDNS",
    primary: "208.67.222.222",
    secondary: "208.67.220.220",
    avgMs: 19.3,
    reachable: true,
  },
];

const PREVIEW_GAME_PINGS: GameServerPingItem[] = [
  {
    id: "cloudflare",
    name: "Cloudflare Backbone",
    region: "Nearest PoP",
    pingMs: 6.2,
    jitterMs: 0.4,
    status: "excellent",
  },
  {
    id: "discord",
    name: "Discord Voice",
    region: "Cloudflare Edge",
    pingMs: 9.8,
    jitterMs: 0.9,
    status: "excellent",
  },
  {
    id: "steam",
    name: "Steam / Counter-Strike 2",
    region: "Global Edge",
    pingMs: 18.4,
    jitterMs: 1.5,
    status: "excellent",
  },
  {
    id: "riot",
    name: "Riot Games / VALORANT",
    region: "Riot Edge",
    pingMs: 22.1,
    jitterMs: 1.2,
    status: "excellent",
  },
  {
    id: "epic",
    name: "Epic Games / Fortnite",
    region: "AWS Edge",
    pingMs: 26.7,
    jitterMs: 2.1,
    status: "excellent",
  },
  {
    id: "ea",
    name: "EA / Apex Legends",
    region: "EA Network",
    pingMs: 31.4,
    jitterMs: 2.4,
    status: "excellent",
  },
];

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
    command: "C:\\Users\\Player\\AppData\\Local\\Discord\\Update.exe",
    scope: "user",
    enabled: true,
    isProtected: false,
  },
  {
    id: "user:Spotify",
    name: "Spotify",
    command: "C:\\Users\\Player\\AppData\\Roaming\\Spotify\\Spotify.exe",
    scope: "user",
    enabled: false,
    isProtected: false,
  },
];

export function ToolsView({
  isElevated,
  previewMode,
  onNotify,
}: ToolsViewProps) {
  const [subTab, setSubTab] = useState<ToolSubTab>("network");

  // Network state
  const [dnsList, setDnsList] = useState<DnsBenchmarkItem[]>(
    previewMode ? PREVIEW_DNS : []
  );
  const [benchmarkingDns, setBenchmarkingDns] = useState(false);
  const [applyingDnsId, setApplyingDnsId] = useState<string | null>(null);
  const [flushingDns, setFlushingDns] = useState(false);

  // Live Game Server Ping Monitor state
  const [gamePings, setGamePings] = useState<GameServerPingItem[]>(
    previewMode ? PREVIEW_GAME_PINGS : []
  );
  const [pingingServers, setPingingServers] = useState(false);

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
  const [startupQuery, setStartupQuery] = useState("");
  const [loadingStartup, setLoadingStartup] = useState(false);
  const [busyStartupId, setBusyStartupId] = useState<string | null>(null);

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

  const handlePingGameServers = useCallback(async () => {
    if (!isTauriRuntime() || pingingServers) return;
    setPingingServers(true);
    try {
      const items = await invoke<GameServerPingItem[]>("ping_game_servers");
      setGamePings(items);
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Failed to ping game networks."
      );
    } finally {
      setPingingServers(false);
    }
  }, [pingingServers, onNotify]);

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

  useEffect(() => {
    if (!isTauriRuntime()) return;
    if (subTab === "network") {
      if (dnsList.length === 0) handleBenchmarkDns();
      if (gamePings.length === 0) handlePingGameServers();
    } else if (subTab === "cleaner" && cleanCategories.length === 0) {
      handleScanJunk();
    } else if (subTab === "startup" && startupApps.length === 0) {
      handleLoadStartup();
    }
  }, [
    subTab,
    dnsList.length,
    gamePings.length,
    cleanCategories.length,
    startupApps.length,
    handleBenchmarkDns,
    handlePingGameServers,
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

  const filteredStartup = useMemo(() => {
    const q = startupQuery.trim().toLowerCase();
    if (!q) return startupApps;
    return startupApps.filter(
      (a) =>
        a.name.toLowerCase().includes(q) || a.command.toLowerCase().includes(q)
    );
  }, [startupApps, startupQuery]);

  return (
    <section
      key="tools"
      className="animate-view-enter max-w-4xl mx-auto space-y-6 pb-8"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight text-zinc-100">
            Tools
          </h1>
          <p className="text-[13px] text-zinc-400 mt-0.5">
            Live Ookla-style speedtester, game server ping monitor, cleaner, and
            startup manager.
          </p>
        </div>

        <div className="inline-flex items-center p-1 rounded-xl bg-white/[0.03] border border-white/[0.06]">
          <button
            type="button"
            onClick={() => setSubTab("network")}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium transition-colors cursor-pointer ${
              subTab === "network"
                ? "bg-white/[0.09] text-zinc-100"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Wifi className="w-3.5 h-3.5" />
            <span>Network</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab("cleaner")}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium transition-colors cursor-pointer ${
              subTab === "cleaner"
                ? "bg-white/[0.09] text-zinc-100"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Cleaner</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab("startup")}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium transition-colors cursor-pointer ${
              subTab === "startup"
                ? "bg-white/[0.09] text-zinc-100"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Power className="w-3.5 h-3.5" />
            <span>Startup</span>
          </button>
        </div>
      </div>

      {/* =================================================================== */}
      {/* TAB 1: OOKLA SPEEDTESTER + GAME SERVER PING + DNS SWITCHER          */}
      {/* =================================================================== */}
      {subTab === "network" && (
        <div className="space-y-5 animate-view-enter">
          <OoklaSpeedtestCard previewMode={previewMode} onNotify={onNotify} />

          {/* Live Game Server Ping Monitor */}
          <div className="glass-panel rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Radio className="w-4 h-4 text-emerald-400" />
                <div>
                  <h2 className="text-[14.5px] font-semibold text-zinc-100">
                    Game Network Ping Monitor
                  </h2>
                  <p className="text-[12px] text-zinc-400">
                    Live TCP latency &amp; jitter to major gaming platforms from
                    your connection.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={handlePingGameServers}
                disabled={pingingServers}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[12px] font-medium bg-white/[0.04] hover:bg-white/[0.09] text-zinc-200 border border-white/[0.08] transition-colors cursor-pointer disabled:opacity-60"
              >
                {pingingServers ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5 text-emerald-400" />
                )}
                <span>Ping All</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {gamePings.length === 0 && pingingServers ? (
                <div className="sm:col-span-2 lg:col-span-3 py-6 text-center text-[12.5px] text-zinc-500">
                  Measuring live gaming network latencies...
                </div>
              ) : (
                gamePings.map((srv) => (
                  <div
                    key={srv.id}
                    className="rounded-xl px-3.5 py-3 bg-white/[0.02] border border-white/[0.06] flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            srv.status === "excellent"
                              ? "bg-emerald-400"
                              : srv.status === "good"
                              ? "bg-amber-400"
                              : "bg-rose-400"
                          }`}
                        />
                        <span className="text-[12.5px] font-medium text-zinc-100 truncate">
                          {srv.name}
                        </span>
                      </div>
                      <p className="text-[10.5px] text-zinc-500 mt-0.5 pl-4">
                        {srv.region}
                        {srv.jitterMs !== null
                          ? ` · ±${srv.jitterMs.toFixed(1)}ms`
                          : ""}
                      </p>
                    </div>

                    <span
                      className={`text-[13px] font-mono font-semibold tabular-nums shrink-0 ${
                        srv.status === "excellent"
                          ? "text-emerald-300"
                          : srv.status === "good"
                          ? "text-amber-300"
                          : "text-rose-400"
                      }`}
                    >
                      {srv.pingMs !== null ? `${srv.pingMs.toFixed(0)}ms` : "—"}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* DNS Benchmark & Switcher */}
          <div className="glass-panel rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Globe className="w-4 h-4 text-cyan-400" />
                <div>
                  <h2 className="text-[14.5px] font-semibold text-zinc-100">
                    Gaming DNS Switcher
                  </h2>
                  <p className="text-[12px] text-zinc-400">
                    Compare DNS latency and switch active adapters cleanly (100%
                    reversible).
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleFlushDns}
                  disabled={flushingDns}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11.5px] font-medium bg-white/[0.04] hover:bg-white/[0.08] text-zinc-200 border border-white/[0.08] transition-colors cursor-pointer disabled:opacity-60"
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
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11.5px] font-medium bg-white/[0.04] hover:bg-white/[0.08] text-zinc-300 border border-white/[0.08] transition-colors cursor-pointer disabled:opacity-60"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>DHCP</span>
                </button>

                <button
                  type="button"
                  onClick={handleBenchmarkDns}
                  disabled={benchmarkingDns}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11.5px] font-medium bg-cyan-500/12 hover:bg-cyan-500/20 text-cyan-300 border border-cyan-500/25 transition-colors cursor-pointer disabled:opacity-60"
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
              {dnsList.map((dns) => {
                const isFastest = dns.id === fastestDnsId;
                const isApplying = applyingDnsId === dns.id;
                return (
                  <div
                    key={dns.id}
                    className={`rounded-xl p-3.5 border flex items-center justify-between gap-3 ${
                      isFastest
                        ? "bg-emerald-500/[0.05] border-emerald-500/25"
                        : "bg-white/[0.02] border-white/[0.06]"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[13px] font-semibold text-zinc-100">
                          {dns.name}
                        </span>
                        {isFastest && (
                          <span className="text-[9.5px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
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
                        {dns.avgMs !== null
                          ? `${dns.avgMs.toFixed(1)} ms`
                          : "Timeout"}
                      </span>

                      <button
                        type="button"
                        onClick={() => handleApplyDns(dns.id)}
                        disabled={Boolean(applyingDnsId) || !isElevated}
                        className="px-3 py-1.5 rounded-lg text-[11.5px] font-medium bg-white/[0.05] hover:bg-emerald-500/20 hover:text-emerald-300 text-zinc-200 border border-white/[0.08] transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {isApplying ? "..." : "Apply"}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 2: SAFE TEMP & GPU SHADER CACHE CLEANER                         */}
      {/* =================================================================== */}
      {subTab === "cleaner" && (
        <div className="space-y-4 animate-view-enter">
          <div className="glass-panel rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-500/12 border border-emerald-500/25 flex items-center justify-center text-emerald-400">
                <HardDrive className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-[15px] font-semibold text-zinc-100">
                  Temp &amp; GPU Shader Cache Cleaner
                </h2>
                <p className="text-[12px] text-zinc-400">
                  Selected:{" "}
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
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-[12.5px] font-semibold bg-emerald-500 hover:bg-emerald-400 active:scale-[0.98] text-zinc-950 transition-all cursor-pointer disabled:opacity-50"
              >
                {cleaningJunk ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                <span>
                  {cleaningJunk
                    ? "Cleaning..."
                    : `Clean (${totalSelectedMb.toFixed(0)} MB)`}
                </span>
              </button>
            </div>
          </div>

          {lastCleanResult && (
            <div className="glass-panel rounded-xl px-4 py-2.5 border-emerald-500/25 flex items-center justify-between text-[12.5px] text-emerald-300 animate-view-enter">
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

          <div className="glass-panel rounded-2xl divide-y divide-white/[0.05] overflow-hidden">
            {scanningJunk && cleanCategories.length === 0 ? (
              <div className="p-10 text-center text-[13px] text-zinc-500">
                Scanning Windows Temp and GPU Shader Caches...
              </div>
            ) : (
              cleanCategories.map((cat) => {
                const checked = selectedCleanIds.includes(cat.id);
                return (
                  <label
                    key={cat.id}
                    className={`px-4 py-3.5 flex items-center justify-between gap-4 transition-colors ${
                      cat.available
                        ? "cursor-pointer hover:bg-white/[0.02]"
                        : "opacity-45 cursor-not-allowed"
                    }`}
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
                        <span className="text-[13.5px] font-medium text-zinc-100">
                          {cat.title}
                        </span>
                        <p className="text-[12px] text-zinc-400 mt-0.5">
                          {cat.description}
                        </p>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <p className="text-[13.5px] font-semibold font-mono tabular-nums text-zinc-100">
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
      {/* TAB 3: STARTUP APPS MANAGER                                         */}
      {/* =================================================================== */}
      {subTab === "startup" && (
        <div className="space-y-4 animate-view-enter">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={startupQuery}
                onChange={(e) => setStartupQuery(e.target.value)}
                placeholder={`Filter ${startupApps.length} startup app(s)...`}
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-white/[0.03] border border-white/[0.07] text-[12.5px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500/50"
              />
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

          <div className="glass-panel rounded-2xl divide-y divide-white/[0.05] overflow-hidden">
            {loadingStartup && startupApps.length === 0 ? (
              <div className="p-10 text-center text-[13px] text-zinc-500">
                Reading Windows startup entries...
              </div>
            ) : filteredStartup.length === 0 ? (
              <div className="p-10 text-center text-[13px] text-zinc-500">
                No matching startup applications found.
              </div>
            ) : (
              filteredStartup.map((app) => {
                const isBusy = busyStartupId === app.id;
                return (
                  <div
                    key={app.id}
                    className="px-4 py-3.5 flex items-center justify-between gap-4 hover:bg-white/[0.02] transition-colors"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[13.5px] font-medium text-zinc-100 truncate">
                          {app.name}
                        </span>
                        <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-white/[0.04] text-zinc-400">
                          {app.scope === "machine" ? "All Users" : "User"}
                        </span>
                        {app.isProtected && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded bg-emerald-500/12 text-emerald-300">
                            <Shield className="w-2.5 h-2.5" />
                            Protected
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] font-mono text-zinc-500 truncate mt-0.5">
                        {app.command}
                      </p>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={app.enabled}
                      disabled={app.isProtected || isBusy}
                      onClick={() => handleToggleStartup(app)}
                      className={`relative inline-flex h-5.5 w-10 shrink-0 items-center rounded-full border transition-colors ${
                        app.isProtected
                          ? "opacity-40 cursor-not-allowed bg-emerald-500/30 border-emerald-500/30"
                          : app.enabled
                          ? "bg-emerald-500 border-emerald-400 cursor-pointer"
                          : "bg-zinc-800 border-white/10 cursor-pointer"
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                          app.enabled ? "translate-x-5" : "translate-x-0.5"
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

      {/* Subtle Safety Footnote */}
      <div className="rounded-xl px-4 py-3 bg-white/[0.02] border border-white/[0.06] flex items-center gap-2.5 text-[12px] text-zinc-400">
        <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
        <span>
          100% Safe &amp; Anti-Cheat Compliant — uses standard Windows APIs and
          never touches game files or anti-cheat services.
        </span>
      </div>
    </section>
  );
}
