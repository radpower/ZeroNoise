import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Gamepad2,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Trash2,
} from "lucide-react";
import type {
  DefenderExclusionsSnapshot,
  FthStatusSnapshot,
  GameEntry,
  GameModeListSnapshot,
  HookShieldOverview,
  LiveHookScanResult,
  RunningProcessOption,
  VendorServiceItem,
} from "../types/system";

export type HookShieldSection =
  | "overlays"
  | "inspector"
  | "defender"
  | "fth_gamemode"
  | "services";

interface HookShieldPanelProps {
  isElevated: boolean;
  initialSection?: HookShieldSection;
  onNotify: (kind: "success" | "info" | "error", text: string) => void;
}

const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export function HookShieldPanel({
  isElevated,
  initialSection = "overlays",
  onNotify,
}: HookShieldPanelProps) {
  const [section, setSection] = useState<HookShieldSection>(initialSection);

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  // 1. Overlays & Vulkan
  const [overview, setOverview] = useState<HookShieldOverview | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // 2. Live DLL Inspector
  const [procs, setProcs] = useState<RunningProcessOption[]>([]);
  const [selectedPid, setSelectedPid] = useState<number | "">("");
  const [scanningProc, setScanningProc] = useState(false);
  const [scanResult, setScanResult] = useState<LiveHookScanResult | null>(null);

  // 3. Defender Exclusions
  const [defender, setDefender] = useState<DefenderExclusionsSnapshot | null>(null);
  const [loadingDefender, setLoadingDefender] = useState(false);
  const [newExclKind, setNewExclKind] = useState<"path" | "process">("path");
  const [newExclValue, setNewExclValue] = useState("");
  const [libraryGames, setLibraryGames] = useState<GameEntry[]>([]);

  // 4. FTH & Game Mode
  const [fth, setFth] = useState<FthStatusSnapshot | null>(null);
  const [gameMode, setGameMode] = useState<GameModeListSnapshot | null>(null);
  const [loadingFthGm, setLoadingFthGm] = useState(false);

  // 5. Vendor Services
  const [services, setServices] = useState<VendorServiceItem[]>([]);
  const [loadingServices, setLoadingServices] = useState(false);

  const loadOverview = useCallback(async () => {
    if (!isTauriRuntime()) return;
    setLoadingOverview(true);
    try {
      const ov = await invoke<HookShieldOverview>("get_hook_shield_overview");
      setOverview(ov);
    } catch (err) {
      onNotify("error", String(err));
    } finally {
      setLoadingOverview(false);
    }
  }, [onNotify]);

  const loadProcesses = useCallback(async () => {
    if (!isTauriRuntime()) return;
    try {
      const list = await invoke<RunningProcessOption[]>("list_inspectable_processes");
      setProcs(list);
    } catch {
      // ignore
    }
  }, []);

  const loadDefender = useCallback(async () => {
    if (!isTauriRuntime()) return;
    setLoadingDefender(true);
    try {
      const [snap, games] = await Promise.all([
        invoke<DefenderExclusionsSnapshot>("list_defender_exclusions"),
        invoke<GameEntry[]>("list_games").catch(() => [] as GameEntry[]),
      ]);
      setDefender(snap);
      setLibraryGames(games);
    } catch (err) {
      onNotify("error", String(err));
    } finally {
      setLoadingDefender(false);
    }
  }, [onNotify]);

  const loadFthAndGameMode = useCallback(async () => {
    if (!isTauriRuntime()) return;
    setLoadingFthGm(true);
    try {
      const [f, gm, games] = await Promise.all([
        invoke<FthStatusSnapshot>("get_fth_status"),
        invoke<GameModeListSnapshot>("list_game_mode_entries"),
        invoke<GameEntry[]>("list_games").catch(() => [] as GameEntry[]),
      ]);
      setFth(f);
      setGameMode(gm);
      setLibraryGames(games);
    } catch (err) {
      onNotify("error", String(err));
    } finally {
      setLoadingFthGm(false);
    }
  }, [onNotify]);

  const loadVendorServices = useCallback(async () => {
    if (!isTauriRuntime()) return;
    setLoadingServices(true);
    try {
      const list = await invoke<VendorServiceItem[]>("list_vendor_bloat_services");
      setServices(list);
    } catch (err) {
      onNotify("error", String(err));
    } finally {
      setLoadingServices(false);
    }
  }, [onNotify]);

  useEffect(() => {
    if (section === "overlays" && !overview) loadOverview();
    if (section === "inspector") loadProcesses();
    if (section === "defender" && !defender) loadDefender();
    if (section === "fth_gamemode" && !fth) loadFthAndGameMode();
    if (section === "services" && services.length === 0) loadVendorServices();
  }, [
    section,
    overview,
    defender,
    fth,
    services.length,
    loadOverview,
    loadProcesses,
    loadDefender,
    loadFthAndGameMode,
    loadVendorServices,
  ]);

  const handleApplyAllHooks = async (block: boolean) => {
    if (!isTauriRuntime() || busyKey) return;
    setBusyKey("all");
    try {
      const ov = await invoke<HookShieldOverview>("apply_all_hook_blocks", { block });
      setOverview(ov);
      onNotify(
        "success",
        block
          ? `Blocked ${ov.blockedDllCount} overlay DLL(s) & ${ov.disabledVulkanCount} Vulkan layer(s).`
          : "Restored all overlay DLLs and Vulkan layers to default."
      );
    } catch (err) {
      onNotify("error", String(err));
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleDll = async (fullPath: string, block: boolean) => {
    if (!isTauriRuntime() || busyKey) return;
    setBusyKey(fullPath);
    try {
      const ov = await invoke<HookShieldOverview>("toggle_overlay_dll_block", {
        fullPath,
        block,
      });
      setOverview(ov);
      onNotify("success", block ? "DLL blocked (NTFS Deny RX)." : "DLL restored.");
    } catch (err) {
      onNotify("error", String(err));
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleExclude = async (fullPath: string, excluded: boolean) => {
    if (!isTauriRuntime() || busyKey) return;
    setBusyKey(`excl-${fullPath}`);
    try {
      const ov = await invoke<HookShieldOverview>("toggle_overlay_dll_exclusion", {
        fullPath,
        excluded,
      });
      setOverview(ov);
    } catch (err) {
      onNotify("error", String(err));
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleVulkan = async (
    hive: string,
    manifestPath: string,
    disable: boolean
  ) => {
    if (!isTauriRuntime() || busyKey) return;
    setBusyKey(`${hive}|${manifestPath}`);
    try {
      const ov = await invoke<HookShieldOverview>("toggle_vulkan_layer", {
        hive,
        manifestPath,
        disable,
      });
      setOverview(ov);
      onNotify("success", disable ? "Vulkan layer disabled." : "Vulkan layer re-enabled.");
    } catch (err) {
      onNotify("error", String(err));
    } finally {
      setBusyKey(null);
    }
  };

  const handleScanProcess = async () => {
    if (!isTauriRuntime() || selectedPid === "" || scanningProc) return;
    const proc = procs.find((p) => p.pid === selectedPid);
    if (!proc) return;
    setScanningProc(true);
    try {
      const res = await invoke<LiveHookScanResult>("inspect_process_hooks", {
        pid: proc.pid,
        exeName: proc.exeName,
      });
      setScanResult(res);
    } catch (err) {
      onNotify("error", String(err));
    } finally {
      setScanningProc(false);
    }
  };

  const handleAddExclusion = async (kind: "path" | "process", value: string) => {
    if (!isTauriRuntime() || !value.trim() || busyKey) return;
    setBusyKey(`def-${value}`);
    try {
      const snap = await invoke<DefenderExclusionsSnapshot>("add_defender_exclusion", {
        kind,
        value: value.trim(),
      });
      setDefender(snap);
      setNewExclValue("");
      onNotify("success", `Added Windows Defender ${kind} exclusion.`);
    } catch (err) {
      onNotify("error", String(err));
    } finally {
      setBusyKey(null);
    }
  };

  const handleRemoveExclusion = async (kind: string, value: string) => {
    if (!isTauriRuntime() || busyKey) return;
    setBusyKey(`rm-${value}`);
    try {
      const snap = await invoke<DefenderExclusionsSnapshot>(
        "remove_defender_exclusion",
        { kind, value }
      );
      setDefender(snap);
      onNotify("info", "Defender exclusion removed.");
    } catch (err) {
      onNotify("error", String(err));
    } finally {
      setBusyKey(null);
    }
  };

  const handleRemoveAllZnExclusions = async () => {
    if (!isTauriRuntime() || busyKey) return;
    setBusyKey("rm-all-def");
    try {
      const snap = await invoke<DefenderExclusionsSnapshot>(
        "remove_all_zeronoise_defender_exclusions"
      );
      setDefender(snap);
      onNotify("success", "Removed all Defender exclusions added by ZeroNoise.");
    } catch (err) {
      onNotify("error", String(err));
    } finally {
      setBusyKey(null);
    }
  };

  const handleClearFth = async () => {
    if (!isTauriRuntime() || busyKey) return;
    setBusyKey("clear-fth");
    try {
      const next = await invoke<FthStatusSnapshot>("clear_fth_tracked_apps");
      setFth(next);
      onNotify("success", "Fault Tolerant Heap tracked apps cleared!");
    } catch (err) {
      onNotify("error", String(err));
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleFth = async (enabled: boolean) => {
    if (!isTauriRuntime() || busyKey) return;
    setBusyKey("toggle-fth");
    try {
      const next = await invoke<FthStatusSnapshot>("set_fth_enabled", { enabled });
      setFth(next);
      onNotify(
        "success",
        enabled
          ? "FTH restored to Windows default (restart to take full effect)."
          : "FTH disabled (restart Windows so games never get throttled by FTH)."
      );
    } catch (err) {
      onNotify("error", String(err));
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleService = async (svc: VendorServiceItem) => {
    if (!isTauriRuntime() || busyKey) return;
    setBusyKey(svc.serviceName);
    try {
      const list = await invoke<VendorServiceItem[]>("toggle_vendor_bloat_service", {
        serviceName: svc.serviceName,
        block: !svc.blocked,
      });
      setServices(list);
      onNotify(
        "success",
        !svc.blocked
          ? `${svc.serviceName} set to Manual & stopped.`
          : `${svc.serviceName} restored to original StartType.`
      );
    } catch (err) {
      onNotify("error", String(err));
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <section
      key="hookshield"
      className="animate-view-enter max-w-4xl mx-auto space-y-6 pb-8"
    >
      {/* Top Page Header */}
      <div>
        <h1 className="text-[22px] font-semibold tracking-tight text-zinc-100">
          Hook Shield
        </h1>
        <p className="text-[13px] text-zinc-400 mt-0.5">
          Keep games hook-free: block overlay DLLs &amp; Vulkan layers, inspect
          loaded DLLs safely, manage Defender exclusions, FTH &amp; vendor
          bloat.
        </p>
      </div>

      {/* Sub-navigation segmented control */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center p-1 rounded-xl bg-white/[0.03] border border-white/[0.06]">
          {(
            [
              { id: "overlays", label: "Overlays & Vulkan", icon: Layers },
              { id: "inspector", label: "Live DLL Inspector", icon: Search },
              { id: "defender", label: "Defender Exclusions", icon: Shield },
              { id: "fth_gamemode", label: "FTH & Game Mode", icon: Gamepad2 },
              { id: "services", label: "Vendor Services", icon: Cpu },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium transition-colors cursor-pointer ${
                  section === item.id
                    ? "bg-white/[0.09] text-zinc-100"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {!isElevated && (
          <span className="text-[11px] font-mono text-amber-400/90">
            Admin required for ACL/Registry/Defender writes
          </span>
        )}
      </div>

      {/* ================================================================= */}
      {/* 1. OVERLAY & HOOK DLL BLOCKER + VULKAN IMPLICIT LAYERS            */}
      {/* ================================================================= */}
      {section === "overlays" && (
        <div key="overlays" className="space-y-4 animate-view-enter">
          <div className="glass-panel rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-[15px] font-semibold text-zinc-100">
                Overlay &amp; Hook DLL Blocker (100% Reversible)
              </h2>
              <p className="text-[12px] text-zinc-400 mt-0.5">
                Uses NTFS <code>Deny Read &amp; Execute</code> permissions — zero files deleted or edited. Prevents Steam, Discord, Epic, OBS, NVIDIA &amp; Fossilize hooks from hurting 1% lows.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={loadOverview}
                disabled={loadingOverview}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[12px] bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-zinc-200 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingOverview ? "animate-spin" : ""}`} />
                <span>Rescan</span>
              </button>
              <button
                type="button"
                disabled={Boolean(busyKey) || !isElevated}
                onClick={() => handleApplyAllHooks(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-[12px] font-semibold bg-emerald-500 hover:bg-emerald-400 text-zinc-950 cursor-pointer disabled:opacity-50"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Block All Overlays</span>
              </button>
              <button
                type="button"
                disabled={Boolean(busyKey) || !isElevated}
                onClick={() => handleApplyAllHooks(false)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[12px] font-medium bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 cursor-pointer disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Restore All</span>
              </button>
            </div>
          </div>

          {/* Detected Overlay DLLs */}
          <div className="glass-panel rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-white/[0.06] flex items-center justify-between">
              <h3 className="text-[13.5px] font-semibold text-zinc-100">
                Detected Overlay &amp; Capture DLLs
              </h3>
              <span className="text-[11px] font-mono text-zinc-500">
                {overview?.blockedDllCount ?? 0} / {overview?.dlls.length ?? 0} blocked
              </span>
            </div>
            {overview && overview.dlls.length > 0 ? (
              <div className="divide-y divide-white/[0.05] max-h-[340px] overflow-y-auto">
                {overview.dlls.map((dll) => (
                  <div
                    key={dll.fullPath}
                    className="px-5 py-3 hover:bg-white/[0.02] transition-colors flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[13px] font-medium text-zinc-100">
                          {dll.app}
                        </span>
                        <span className="text-[11px] font-mono text-zinc-400">
                          {dll.fileName}
                        </span>
                        {dll.excluded && (
                          <span className="text-[10.5px] font-mono text-zinc-500">
                            · Excluded
                          </span>
                        )}
                      </div>
                      <p className="text-[10.5px] font-mono text-zinc-500 truncate mt-0.5">
                        {dll.fullPath}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={Boolean(busyKey)}
                        onClick={() => handleToggleExclude(dll.fullPath, !dll.excluded)}
                        className="px-2.5 py-1 rounded-md text-[11px] bg-white/[0.03] hover:bg-white/[0.08] border border-white/[0.08] text-zinc-400 hover:text-zinc-200 cursor-pointer"
                      >
                        {dll.excluded ? "Unexclude" : "Exclude"}
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(busyKey) || !isElevated || dll.excluded}
                        onClick={() => handleToggleDll(dll.fullPath, !dll.blocked)}
                        className={`px-3 py-1 rounded-md text-[11px] font-medium border cursor-pointer disabled:opacity-50 ${
                          dll.blocked
                            ? "bg-emerald-500/12 border-emerald-500/30 text-emerald-300"
                            : "bg-white/[0.04] hover:bg-white/[0.09] border-white/[0.08] text-zinc-200"
                        }`}
                      >
                        {busyKey === dll.fullPath
                          ? "..."
                          : dll.blocked
                          ? "Blocked"
                          : "Block"}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="px-5 py-6 text-xs text-zinc-500">
                {loadingOverview
                  ? "Scanning installed overlay DLLs..."
                  : "No known overlay DLLs found in standard folders."}
              </p>
            )}
          </div>

          {/* Vulkan Implicit Layers */}
          <div className="glass-panel rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-white/[0.06] flex items-center justify-between">
              <h3 className="text-[13.5px] font-semibold text-zinc-100">
                Vulkan Implicit Layers
              </h3>
              <span className="text-[11px] font-mono text-zinc-500">
                {overview?.disabledVulkanCount ?? 0} / {overview?.vulkanLayers.length ?? 0} disabled
              </span>
            </div>
            {overview && overview.vulkanLayers.length > 0 ? (
              <div className="divide-y divide-white/[0.05]">
                {overview.vulkanLayers.map((layer) => (
                  <div
                    key={layer.id}
                    className="px-5 py-3 hover:bg-white/[0.02] transition-colors flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[13px] font-medium text-zinc-100">
                          {layer.app}
                        </span>
                        <span className="text-[10.5px] font-mono text-zinc-500">
                          {layer.hive}
                        </span>
                      </div>
                      <p className="text-[10.5px] font-mono text-zinc-500 truncate mt-0.5">
                        {layer.manifestPath}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={Boolean(busyKey) || !isElevated}
                      onClick={() =>
                        handleToggleVulkan(layer.hive, layer.manifestPath, !layer.disabled)
                      }
                      className={`px-3 py-1 rounded-md text-[11px] font-medium border cursor-pointer shrink-0 disabled:opacity-50 ${
                        layer.disabled
                          ? "bg-emerald-500/12 border-emerald-500/30 text-emerald-300"
                          : "bg-white/[0.04] hover:bg-white/[0.09] border-white/[0.08] text-zinc-200"
                      }`}
                    >
                      {layer.disabled ? "Disabled" : "Disable"}
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="px-5 py-6 text-xs text-zinc-500">
                No third-party overlay Vulkan implicit layers registered.
              </p>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* 2. LIVE DLL HOOK INSPECTOR (ANTI-CHEAT SAFE)                      */}
      {/* ================================================================= */}
      {section === "inspector" && (
        <div key="inspector" className="glass-panel rounded-2xl p-5 space-y-4 animate-view-enter">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-semibold text-zinc-100">
                Live DLL Hook Inspector (Anti-Cheat Safe)
              </h2>
              <p className="text-[12px] text-zinc-400 mt-0.5">
                Inspects loaded overlay &amp; mod DLLs inside a running single-player game or app. Automatically skips Vanguard, EAC, BattlEye &amp; Ricochet games.
              </p>
            </div>
            <button
              type="button"
              onClick={loadProcesses}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[12px] bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-zinc-200 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Refresh List</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedPid}
              onChange={(e) =>
                setSelectedPid(e.target.value ? Number(e.target.value) : "")
              }
              className="flex-1 min-w-[240px] px-3 py-2 rounded-xl bg-[#09090B] border border-white/[0.1] text-[12.5px] text-zinc-200 cursor-pointer"
            >
              <option value="">Select a running process...</option>
              {procs.map((p) => (
                <option key={p.pid} value={p.pid}>
                  {p.displayName} ({p.exeName})
                  {p.antiCheatProtected ? " [Anti-Cheat Protected]" : ""}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={selectedPid === "" || scanningProc}
              onClick={handleScanProcess}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-[12px] font-semibold bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/35 text-cyan-300 cursor-pointer disabled:opacity-50"
            >
              {scanningProc ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Search className="w-3.5 h-3.5" />
              )}
              <span>Scan Loaded DLLs</span>
            </button>
          </div>

          {scanResult && (
            <div className="space-y-3 pt-2 border-t border-white/[0.06]">
              <div
                className={`rounded-xl px-3.5 py-2.5 border flex items-center gap-2.5 text-[12.5px] ${
                  scanResult.antiCheatSkipped
                    ? "bg-amber-500/10 border-amber-500/30 text-amber-200"
                    : scanResult.hooks.some((h) => h.kind === "overlay")
                    ? "bg-rose-500/10 border-rose-500/30 text-rose-200"
                    : "bg-emerald-500/10 border-emerald-500/30 text-emerald-200"
                }`}
              >
                {scanResult.antiCheatSkipped ? (
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                ) : scanResult.hooks.some((h) => h.kind === "overlay") ? (
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                )}
                <span>{scanResult.verdict}</span>
              </div>

              {scanResult.hooks.length > 0 && (
                <div className="divide-y divide-white/[0.05] border-t border-white/[0.06]">
                  {scanResult.hooks.map((h) => (
                    <div
                      key={h.fullPath}
                      className="py-2.5 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span
                            className={`text-[10.5px] font-mono uppercase ${
                              h.kind === "overlay"
                                ? "text-rose-400"
                                : h.kind === "mod"
                                ? "text-amber-400"
                                : "text-zinc-400"
                            }`}
                          >
                            {h.kind}
                          </span>
                          <span className="text-[13px] font-medium text-zinc-100">
                            {h.app}
                          </span>
                          <span className="text-[11px] font-mono text-zinc-400">
                            {h.fileName}
                          </span>
                        </div>
                        <p className="text-[10.5px] font-mono text-zinc-500 truncate mt-0.5">
                          {h.fullPath}
                        </p>
                      </div>
                      {h.blockable && (
                        <button
                          type="button"
                          disabled={Boolean(busyKey) || !isElevated}
                          onClick={async () => {
                            await handleToggleDll(h.fullPath, !h.blockedOnDisk);
                            await handleScanProcess();
                          }}
                          className={`px-3 py-1 rounded-md text-[11px] font-medium border cursor-pointer disabled:opacity-50 ${
                            h.blockedOnDisk
                              ? "bg-emerald-500/12 border-emerald-500/30 text-emerald-300"
                              : "bg-rose-500/12 border-rose-500/30 text-rose-300"
                          }`}
                        >
                          {h.blockedOnDisk ? "Blocked on Disk" : "Block DLL"}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* 3. WINDOWS DEFENDER EXCLUSIONS MANAGER                            */}
      {/* ================================================================= */}
      {section === "defender" && (
        <div key="defender" className="space-y-4 animate-view-enter">
          <div className="glass-panel rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-[15px] font-semibold text-zinc-100">
                  Windows Defender Game Exclusions
                </h2>
                <p className="text-[12px] text-zinc-400 mt-0.5">
                  Prevents Defender from scanning game files &amp; shader caches mid-game. Broad system folders and whole drives are strictly blocked for safety.
                </p>
              </div>
              <div className="flex items-center gap-2">
                {defender && defender.zeronoiseCount > 0 && (
                  <button
                    type="button"
                    disabled={Boolean(busyKey) || !isElevated}
                    onClick={handleRemoveAllZnExclusions}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11.5px] font-medium bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 cursor-pointer disabled:opacity-50"
                  >
                    <ShieldOff className="w-3.5 h-3.5" />
                    <span>Remove ZeroNoise ({defender.zeronoiseCount})</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={loadDefender}
                  disabled={loadingDefender}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[12px] bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-zinc-200 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingDefender ? "animate-spin" : ""}`} />
                  <span>Refresh</span>
                </button>
              </div>
            </div>

            {/* Quick-add from detected Game Library */}
            {libraryGames.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-white/[0.06]">
                <div className="text-[11px] uppercase tracking-wider text-zinc-500 font-semibold">
                  Quick Exclude Detected Game Processes
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {libraryGames
                    .filter((g) => g.processName)
                    .slice(0, 12)
                    .map((g) => {
                      const already = defender?.exclusions.some(
                        (e) =>
                          e.kind === "process" &&
                          e.value.toLowerCase() === g.processName.toLowerCase()
                      );
                      return (
                        <button
                          key={g.id}
                          type="button"
                          disabled={already || Boolean(busyKey) || !isElevated}
                          onClick={() => handleAddExclusion("process", g.processName)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] border transition-colors ${
                            already
                              ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-300 cursor-default"
                              : "bg-white/[0.03] hover:bg-white/[0.08] border-white/[0.08] text-zinc-200 cursor-pointer"
                          }`}
                        >
                          {already ? (
                            <CheckCircle2 className="w-3 h-3" />
                          ) : (
                            <Plus className="w-3 h-3" />
                          )}
                          <span>{g.name}</span>
                        </button>
                      );
                    })}
                </div>
              </div>
            )}

            {/* Custom Path / Process Input */}
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/[0.06]">
              <select
                value={newExclKind}
                onChange={(e) => setNewExclKind(e.target.value as "path" | "process")}
                className="px-2.5 py-2 rounded-xl bg-[#09090B] border border-white/[0.1] text-[12px] text-zinc-200 cursor-pointer"
              >
                <option value="path">Game Folder Path</option>
                <option value="process">Process (.exe)</option>
              </select>
              <input
                type="text"
                value={newExclValue}
                onChange={(e) => setNewExclValue(e.target.value)}
                placeholder={
                  newExclKind === "path"
                    ? "e.g. D:\\SteamLibrary\\steamapps\\common"
                    : "e.g. Cyberpunk2077.exe"
                }
                className="flex-1 min-w-[220px] px-3 py-2 rounded-xl bg-black/40 border border-white/[0.1] text-[12px] font-mono text-zinc-200 focus:outline-none focus:border-emerald-500/50"
              />
              <button
                type="button"
                disabled={!newExclValue.trim() || Boolean(busyKey) || !isElevated}
                onClick={() => handleAddExclusion(newExclKind, newExclValue)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-[12px] font-semibold bg-emerald-500 hover:bg-emerald-400 text-zinc-950 cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Exclusion</span>
              </button>
            </div>

            {/* Active Exclusions List */}
            {defender && defender.exclusions.length > 0 ? (
              <div className="divide-y divide-white/[0.05] max-h-[280px] overflow-y-auto border-t border-white/[0.06]">
                {defender.exclusions.map((ex) => (
                  <div
                    key={`${ex.kind}-${ex.value}`}
                    className="py-2.5 flex items-center justify-between gap-3 text-[12px]"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="text-[10.5px] font-mono uppercase text-zinc-500 w-14 shrink-0">
                        {ex.kind}
                      </span>
                      <span className="font-mono text-zinc-200 truncate">
                        {ex.value}
                      </span>
                      {ex.addedByZeronoise && (
                        <span className="text-[10.5px] font-mono text-emerald-400/90 shrink-0">
                          · ZeroNoise
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={Boolean(busyKey) || !isElevated}
                      onClick={() => handleRemoveExclusion(ex.kind, ex.value)}
                      className="p-1.5 rounded-md text-zinc-500 hover:text-rose-300 hover:bg-rose-500/10 cursor-pointer shrink-0 disabled:opacity-40"
                      title="Remove exclusion"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-zinc-500">
                {defender && !defender.available
                  ? "Windows Defender preferences unavailable (third-party AV active or insufficient permissions)."
                  : "No active Windows Defender exclusions found."}
              </p>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* 4. FAULT TOLERANT HEAP (FTH) & WINDOWS GAME MODE LIST             */}
      {/* ================================================================= */}
      {section === "fth_gamemode" && (
        <div key="fth_gamemode" className="space-y-4 animate-view-enter">
          {/* FTH Card */}
          <div className="glass-panel rounded-2xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-[15px] font-semibold text-zinc-100">
                  Fault Tolerant Heap (FTH) Inspector
                </h2>
                <p className="text-[12px] text-zinc-400 mt-0.5">
                  Windows silently enables FTH on games that crashed 4+ times, permanently throttling FPS &amp; 1% lows until cleared.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={Boolean(busyKey) || !isElevated}
                  onClick={handleClearFth}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[12px] font-semibold bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-300 cursor-pointer disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Clear FTH List</span>
                </button>
                {fth && (
                  <button
                    type="button"
                    disabled={Boolean(busyKey) || !isElevated}
                    onClick={() => handleToggleFth(!fth.enabled)}
                    className={`px-3 py-1.5 rounded-xl text-[12px] font-semibold border cursor-pointer disabled:opacity-50 ${
                      !fth.enabled
                        ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-300"
                        : "bg-white/[0.05] hover:bg-white/[0.1] border-white/[0.1] text-zinc-200"
                    }`}
                  >
                    {fth.enabled ? "Disable FTH" : "FTH Disabled (Restore)"}
                  </button>
                )}
              </div>
            </div>

            {fth && fth.trackedApps.length > 0 ? (
              <div className="rounded-xl p-3 bg-amber-500/10 border border-amber-500/25 space-y-1.5">
                <div className="text-[12px] font-semibold text-amber-300 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>{fth.trackedApps.length} app(s) currently penalized by Windows FTH:</span>
                </div>
                <div className="space-y-1 max-h-36 overflow-y-auto font-mono text-[11px] text-zinc-300">
                  {fth.trackedApps.map((app) => (
                    <div key={app} className="truncate">
                      • {app}
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="text-[12px] text-emerald-300 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Clean — zero apps or games currently throttled by FTH.</span>
              </div>
            )}
          </div>

          {/* Windows Game Mode List */}
          <div className="glass-panel rounded-2xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-[15px] font-semibold text-zinc-100">
                  Windows Game Mode List ({gameMode?.entries.length ?? 0})
                </h2>
                <p className="text-[12px] text-zinc-400 mt-0.5">
                  Windows only activates Game Mode (and Ryzen X3D CCD parking) for executables registered in GameConfigStore.
                </p>
              </div>
              <div className="flex items-center gap-2">
                {gameMode && gameMode.missingCount > 0 && (
                  <button
                    type="button"
                    disabled={Boolean(busyKey)}
                    onClick={async () => {
                      setBusyKey("clean-gm");
                      try {
                        const next = await invoke<GameModeListSnapshot>(
                          "cleanup_uninstalled_game_mode_entries"
                        );
                        setGameMode(next);
                        onNotify("success", "Removed uninstalled games from Game Mode list.");
                      } catch (err) {
                        onNotify("error", String(err));
                      } finally {
                        setBusyKey(null);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11.5px] font-medium bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Clean Uninstalled ({gameMode.missingCount})</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={loadFthAndGameMode}
                  disabled={loadingFthGm}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[12px] bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-zinc-200 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingFthGm ? "animate-spin" : ""}`} />
                  <span>Refresh</span>
                </button>
              </div>
            </div>

            {gameMode && gameMode.entries.length > 0 ? (
              <div className="divide-y divide-white/[0.05] max-h-[260px] overflow-y-auto border-t border-white/[0.06]">
                {gameMode.entries.map((entry) => (
                  <div
                    key={entry.subkey}
                    className="py-2.5 flex items-center justify-between gap-2 text-[12px]"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-zinc-100 truncate">
                          {entry.title}
                        </span>
                        {!entry.installed && (
                          <span className="text-[10.5px] font-mono text-amber-400/90">
                            · Missing
                          </span>
                        )}
                        {entry.addedByZeronoise && (
                          <span className="text-[10.5px] font-mono text-emerald-400/90">
                            · ZeroNoise
                          </span>
                        )}
                      </div>
                      <p className="text-[10.5px] font-mono text-zinc-500 truncate mt-0.5">
                        {entry.exePath}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={Boolean(busyKey)}
                      onClick={async () => {
                        setBusyKey(entry.subkey);
                        try {
                          const next = await invoke<GameModeListSnapshot>(
                            "remove_game_mode_entry",
                            { subkey: entry.subkey }
                          );
                          setGameMode(next);
                        } catch (err) {
                          onNotify("error", String(err));
                        } finally {
                          setBusyKey(null);
                        }
                      }}
                      className="p-1.5 rounded-md text-zinc-500 hover:text-rose-300 hover:bg-rose-500/10 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-zinc-500">
                No entries found in Windows GameConfigStore.
              </p>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* 5. VENDOR BLOATWARE SERVICES BLOCKER                              */}
      {/* ================================================================= */}
      {section === "services" && (
        <div key="services" className="glass-panel rounded-2xl p-5 space-y-4 animate-view-enter">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-semibold text-zinc-100">
                Vendor Background Services Blocker (Reversible)
              </h2>
              <p className="text-[12px] text-zinc-400 mt-0.5">
                Sets MSI, ASUS, Corsair, Razer, Logitech, Gigabyte, HP &amp; Adobe background services to Manual and stops them. MSI OLED Care &amp; NZXT CAM are always protected.
              </p>
            </div>
            <button
              type="button"
              onClick={loadVendorServices}
              disabled={loadingServices}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[12px] bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-zinc-200 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingServices ? "animate-spin" : ""}`} />
              <span>Rescan</span>
            </button>
          </div>

          {services.length > 0 ? (
            <div className="divide-y divide-white/[0.05] max-h-[360px] overflow-y-auto border-t border-white/[0.06]">
              {services.map((svc) => (
                <div
                  key={svc.serviceName}
                  className="py-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[10.5px] font-mono uppercase text-zinc-500">
                        {svc.vendor}
                      </span>
                      <span className="text-[13px] font-medium text-zinc-100 truncate">
                        {svc.displayName}
                      </span>
                    </div>
                    <p className="text-[10.5px] font-mono text-zinc-500 mt-0.5">
                      {svc.serviceName} · {svc.status} · {svc.startType}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={Boolean(busyKey) || !isElevated}
                    onClick={() => handleToggleService(svc)}
                    className={`px-3 py-1 rounded-md text-[11px] font-medium border cursor-pointer shrink-0 disabled:opacity-50 ${
                      svc.blocked
                        ? "bg-emerald-500/12 border-emerald-500/30 text-emerald-300"
                        : "bg-white/[0.04] hover:bg-white/[0.09] border-white/[0.08] text-zinc-200"
                    }`}
                  >
                    {busyKey === svc.serviceName
                      ? "..."
                      : svc.blocked
                      ? "Stopped (Restore)"
                      : "Manual + Stop"}
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-zinc-500">
              {loadingServices
                ? "Scanning vendor background services..."
                : "No known vendor bloatware services detected on this PC."}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
