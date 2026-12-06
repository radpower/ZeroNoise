import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-shell";
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  ExternalLink,
  Film,
  Loader2,
  Network,
  Radio,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Usb,
} from "lucide-react";
import type {
  GameConfigFinding,
  GpuDriverStatus,
  MediaBigFileItem,
  NicTweakItem,
  RouteTraceReport,
  UsbPowerStatus,
} from "../types/system";

interface ProGamingToolsPanelProps {
  onNotify: (kind: "success" | "info" | "error", text: string) => void;
}

const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

const ROUTE_TARGETS = [
  { host: "1.1.1.1", label: "Cloudflare Edge (1.1.1.1)" },
  { host: "8.8.8.8", label: "Google DNS (8.8.8.8)" },
  { host: "162.254.197.36", label: "Valve EU (CS2 / Dota 2)" },
  { host: "104.160.141.3", label: "Riot EUW (VALORANT / LoL)" },
];

export function ProGamingToolsPanel({ onNotify }: ProGamingToolsPanelProps) {
  const [driver, setDriver] = useState<GpuDriverStatus | null>(null);
  const [usbStatus, setUsbStatus] = useState<UsbPowerStatus | null>(null);
  const [updatingUsb, setUpdatingUsb] = useState(false);

  const [nicTweaks, setNicTweaks] = useState<NicTweakItem[]>([]);
  const [loadingNic, setLoadingNic] = useState(false);
  const [togglingNicKey, setTogglingNicKey] = useState<string | null>(null);

  const [routeTargetIdx, setRouteTargetIdx] = useState(0);
  const [tracing, setTracing] = useState(false);
  const [routeReport, setRouteReport] = useState<RouteTraceReport | null>(null);

  const [findings, setFindings] = useState<GameConfigFinding[]>([]);
  const [auditingConfigs, setAuditingConfigs] = useState(false);

  const [mediaFiles, setMediaFiles] = useState<MediaBigFileItem[]>([]);
  const [scanningMedia, setScanningMedia] = useState(false);
  const [deletingPath, setDeletingPath] = useState<string | null>(null);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    invoke<GpuDriverStatus>("check_gpu_driver_status")
      .then(setDriver)
      .catch(() => {});
    invoke<UsbPowerStatus>("get_usb_power_status")
      .then(setUsbStatus)
      .catch(() => {});
    setLoadingNic(true);
    invoke<NicTweakItem[]>("list_nic_gaming_tweaks")
      .then(setNicTweaks)
      .catch(() => {})
      .finally(() => setLoadingNic(false));
    setAuditingConfigs(true);
    invoke<GameConfigFinding[]>("audit_game_configs")
      .then(setFindings)
      .catch(() => {})
      .finally(() => setAuditingConfigs(false));
  }, []);

  const handleToggleUsb = async (disableSuspend: boolean) => {
    if (!isTauriRuntime() || updatingUsb) return;
    setUpdatingUsb(true);
    try {
      const next = await invoke<UsbPowerStatus>("set_usb_selective_suspend", {
        disableSuspend,
      });
      setUsbStatus(next);
      onNotify(
        "success",
        disableSuspend
          ? "USB Selective Suspend disabled (wireless peripherals stabilized)."
          : "USB Selective Suspend restored to Windows default."
      );
    } catch (err) {
      onNotify("error", String(err));
    } finally {
      setUpdatingUsb(false);
    }
  };

  const handleToggleNic = async (item: NicTweakItem) => {
    if (!isTauriRuntime() || togglingNicKey) return;
    setTogglingNicKey(item.registryKeyword);
    try {
      const updated = await invoke<NicTweakItem[]>("set_nic_gaming_tweak", {
        adapterName: item.adapterName,
        registryKeyword: item.registryKeyword,
        optimize: !item.isOptimized,
      });
      setNicTweaks(updated);
      onNotify(
        "success",
        `${item.displayName}: ${!item.isOptimized ? "Optimized (Disabled)" : "Restored (Enabled)"}.`
      );
    } catch (err) {
      onNotify("error", String(err));
    } finally {
      setTogglingNicKey(null);
    }
  };

  const handleRunTrace = async () => {
    if (!isTauriRuntime() || tracing) return;
    const target = ROUTE_TARGETS[routeTargetIdx] ?? ROUTE_TARGETS[0];
    setTracing(true);
    try {
      const rep = await invoke<RouteTraceReport>("run_route_trace", {
        host: target.host,
        label: target.label,
      });
      setRouteReport(rep);
    } catch (err) {
      onNotify("error", String(err));
    } finally {
      setTracing(false);
    }
  };

  const handleScanMedia = async () => {
    if (!isTauriRuntime() || scanningMedia) return;
    setScanningMedia(true);
    try {
      const items = await invoke<MediaBigFileItem[]>("scan_big_files_and_clips");
      setMediaFiles(items);
      if (items.length === 0) {
        onNotify("info", "No large clips or >250MB archives found.");
      }
    } catch (err) {
      onNotify("error", String(err));
    } finally {
      setScanningMedia(false);
    }
  };

  const handleDeleteMedia = async (item: MediaBigFileItem) => {
    if (!isTauriRuntime() || deletingPath) return;
    const ok = window.confirm(
      `Permanently delete '${item.fileName}' (${item.sizeMb.toFixed(0)} MB)?`
    );
    if (!ok) return;
    setDeletingPath(item.fullPath);
    try {
      const next = await invoke<MediaBigFileItem[]>("delete_media_file", {
        fullPath: item.fullPath,
      });
      setMediaFiles(next);
      onNotify("success", `Freed ${item.sizeMb.toFixed(0)} MB (${item.fileName}).`);
    } catch (err) {
      onNotify("error", String(err));
    } finally {
      setDeletingPath(null);
    }
  };

  return (
    <div className="space-y-5 animate-view-enter">
      {/* Row 1: GPU Driver Freshness + USB Selective Suspend */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* GPU Driver Checker */}
        <div className="glass-panel rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Cpu className="w-4 h-4 text-emerald-400" />
              <h3 className="text-[14px] font-semibold text-zinc-100">
                GPU Driver Freshness
              </h3>
            </div>
            {driver && (
              <span
                className={`text-[10.5px] font-mono px-2 py-0.5 rounded-md border ${
                  driver.needsAttention
                    ? "bg-amber-500/15 border-amber-500/30 text-amber-300"
                    : "bg-emerald-500/15 border-emerald-500/30 text-emerald-300"
                }`}
              >
                {driver.vendor} {driver.ageDays !== null ? `• ${driver.ageDays}d` : ""}
              </span>
            )}
          </div>

          {driver ? (
            <div className="space-y-2.5">
              <div className="text-[12.5px] text-zinc-200 font-medium truncate">
                {driver.gpuName}
              </div>
              <div className="flex flex-wrap gap-3 text-[11.5px] font-mono text-zinc-400">
                <span>v{driver.driverVersion}</span>
                <span>Date: {driver.driverDate}</span>
              </div>
              <p className="text-[11.5px] text-zinc-400">{driver.note}</p>
              <button
                type="button"
                onClick={() => open(driver.downloadUrl).catch(() => {})}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11.5px] font-medium bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-zinc-200 cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5 text-emerald-400" />
                <span>Open Official {driver.vendor} Drivers</span>
              </button>
            </div>
          ) : (
            <p className="text-xs text-zinc-500">Reading GPU driver metadata...</p>
          )}
        </div>

        {/* USB Selective Suspend Fixer */}
        <div className="glass-panel rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Usb className="w-4 h-4 text-cyan-400" />
              <h3 className="text-[14px] font-semibold text-zinc-100">
                USB Peripheral Power Guard
              </h3>
            </div>
            {usbStatus && (
              <span
                className={`text-[10.5px] font-mono px-2 py-0.5 rounded-md border ${
                  !usbStatus.selectiveSuspendEnabledAc
                    ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-300"
                    : "bg-amber-500/15 border-amber-500/30 text-amber-300"
                }`}
              >
                {!usbStatus.selectiveSuspendEnabledAc ? "Optimal" : "Power Saving ON"}
              </span>
            )}
          </div>
          <p className="text-[12px] text-zinc-400">
            Prevents Windows from putting USB hubs to sleep, fixing random wireless
            mouse, headset, and controller micro-disconnects.
          </p>
          {usbStatus && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-[11.5px] font-mono text-zinc-300">
                {usbStatus.statusLabel}
              </span>
              <button
                type="button"
                disabled={updatingUsb}
                onClick={() =>
                  handleToggleUsb(usbStatus.selectiveSuspendEnabledAc)
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11.5px] font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 cursor-pointer disabled:opacity-50"
              >
                {updatingUsb ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                <span>
                  {usbStatus.selectiveSuspendEnabledAc
                    ? "Disable USB Suspend"
                    : "Restore Default"}
                </span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Row 2: NIC Gaming Tweaks */}
      <div className="glass-panel rounded-2xl p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Network className="w-4 h-4 text-emerald-400" />
            <div>
              <h3 className="text-[14px] font-semibold text-zinc-100">
                NIC Advanced Gaming Tweaks (Reversible)
              </h3>
              <p className="text-[11.5px] text-zinc-400">
                Disable Energy-Efficient Ethernet, Interrupt Moderation &amp; Power Saving on your active network adapter.
              </p>
            </div>
          </div>
          {loadingNic && <Loader2 className="w-4 h-4 animate-spin text-zinc-400" />}
        </div>

        {nicTweaks.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {nicTweaks.map((item) => (
              <div
                key={`${item.adapterName}-${item.registryKeyword}`}
                className="rounded-xl p-3 bg-white/[0.02] border border-white/[0.06] flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="text-[12.5px] font-medium text-zinc-100 truncate">
                    {item.displayName}
                  </div>
                  <div className="text-[11px] text-zinc-500 truncate mt-0.5">
                    {item.adapterName} • {item.currentValue}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={togglingNicKey === item.registryKeyword}
                  onClick={() => handleToggleNic(item)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer shrink-0 disabled:opacity-50 ${
                    item.isOptimized
                      ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-300"
                      : "bg-white/[0.04] hover:bg-white/[0.09] border-white/[0.08] text-zinc-200"
                  }`}
                >
                  {togglingNicKey === item.registryKeyword
                    ? "Applying..."
                    : item.isOptimized
                    ? "Optimized"
                    : "Optimize"}
                </button>
              </div>
            ))}
          </div>
        ) : (
          !loadingNic && (
            <p className="text-xs text-zinc-500">
              No configurable power/EEE properties exposed by the active network driver.
            </p>
          )
        )}
      </div>

      {/* Row 3: Hop-a-Hop Route Tracer (MTR-lite) */}
      <div className="glass-panel rounded-2xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Radio className="w-4 h-4 text-cyan-400" />
            <div>
              <h3 className="text-[14px] font-semibold text-zinc-100">
                Hop-a-Hop Route Diagnostics (MTR-lite)
              </h3>
              <p className="text-[11.5px] text-zinc-400">
                Pinpoint whether lag/packet loss is on your Router/Wi-Fi, ISP, or Game Server.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={routeTargetIdx}
              onChange={(e) => setRouteTargetIdx(Number(e.target.value))}
              className="px-2.5 py-1.5 rounded-xl bg-[#09090B] border border-white/[0.1] text-[12px] text-zinc-200 focus:outline-none cursor-pointer"
            >
              {ROUTE_TARGETS.map((rt, idx) => (
                <option key={rt.host} value={idx}>
                  {rt.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={tracing}
              onClick={handleRunTrace}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[12px] font-semibold bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/35 text-cyan-300 cursor-pointer disabled:opacity-50"
            >
              {tracing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Radio className="w-3.5 h-3.5" />
              )}
              <span>{tracing ? "Tracing..." : "Run Trace"}</span>
            </button>
          </div>
        </div>

        {routeReport && (
          <div className="space-y-2.5 pt-2 border-t border-white/[0.06]">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
              <span className="text-zinc-200">{routeReport.diagnosis}</span>
              <span
                className={`text-[10.5px] font-mono px-2 py-0.5 rounded-md border ${
                  routeReport.bottleneckZone === "Clean"
                    ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-300"
                    : "bg-amber-500/15 border-amber-500/30 text-amber-300"
                }`}
              >
                Status: {routeReport.bottleneckZone}
              </span>
            </div>
            <div className="space-y-1 max-h-48 overflow-y-auto pr-1">
              {routeReport.hops.map((h) => (
                <div
                  key={h.hop}
                  className="flex items-center justify-between text-[11.5px] font-mono px-3 py-1.5 rounded-lg bg-white/[0.02] border border-white/[0.05]"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="text-zinc-500 w-5">#{h.hop}</span>
                    <span className="text-zinc-200 truncate">{h.address}</span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/[0.05] text-zinc-400">
                      {h.zone}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-cyan-300">
                      {h.avgMs !== null ? `${h.avgMs.toFixed(1)} ms` : "timeout"}
                    </span>
                    {h.lossPercent > 0 && (
                      <span className="text-rose-400">{h.lossPercent}% loss</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Row 4: Read-Only Game Config Auditor + Clips & Big Files Cleaner */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Game Config Auditor */}
        <div className="glass-panel rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <h3 className="text-[14px] font-semibold text-zinc-100">
                Game Config FPS Auditor
              </h3>
            </div>
            {auditingConfigs && (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-zinc-400" />
            )}
          </div>
          <p className="text-[11.5px] text-zinc-400">
            100% read-only audit of CS2, VALORANT, Fortnite &amp; Apex local configs for V-Sync / Reflex issues.
          </p>
          {findings.length > 0 ? (
            <div className="space-y-2">
              {findings.map((f, idx) => (
                <div
                  key={`${f.game}-${f.setting}-${idx}`}
                  className="rounded-xl p-3 bg-white/[0.02] border border-white/[0.06] space-y-1"
                >
                  <div className="flex items-center justify-between text-[12px]">
                    <span className="font-semibold text-zinc-100">
                      {f.game} — {f.setting}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 text-[10.5px] font-mono ${
                        f.severity === "ok"
                          ? "text-emerald-300"
                          : f.severity === "warn"
                          ? "text-amber-300"
                          : "text-cyan-300"
                      }`}
                    >
                      {f.severity === "ok" ? (
                        <CheckCircle2 className="w-3 h-3" />
                      ) : (
                        <AlertTriangle className="w-3 h-3" />
                      )}
                      {f.currentValue}
                    </span>
                  </div>
                  <p className="text-[11px] text-zinc-400">{f.recommendation}</p>
                </div>
              ))}
            </div>
          ) : (
            !auditingConfigs && (
              <p className="text-xs text-zinc-500">
                No local CS2, VALORANT, Fortnite, or Apex config files detected yet.
              </p>
            )
          )}
        </div>

        {/* Clips & Big Files Cleaner */}
        <div className="glass-panel rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Film className="w-4 h-4 text-violet-400" />
              <h3 className="text-[14px] font-semibold text-zinc-100">
                Clips &amp; Big Files Cleaner
              </h3>
            </div>
            <button
              type="button"
              disabled={scanningMedia}
              onClick={handleScanMedia}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-[11.5px] font-medium bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-zinc-200 cursor-pointer disabled:opacity-50"
            >
              {scanningMedia ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <RefreshCw className="w-3 h-3" />
              )}
              <span>{scanningMedia ? "Scanning..." : "Scan Clips"}</span>
            </button>
          </div>
          <p className="text-[11.5px] text-zinc-400">
            Finds heavy ShadowPlay, Xbox Game Bar clips &amp; &gt;250 MB downloads hogging SSD space.
          </p>

          {mediaFiles.length > 0 ? (
            <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
              {mediaFiles.map((item) => (
                <div
                  key={item.fullPath}
                  className="rounded-xl px-3 py-2 bg-white/[0.02] border border-white/[0.06] flex items-center justify-between gap-2 text-[11.5px]"
                >
                  <div className="min-w-0">
                    <div className="text-zinc-200 font-medium truncate">
                      {item.fileName}
                    </div>
                    <div className="text-[10.5px] text-zinc-500">
                      {item.source} • {item.sizeMb.toFixed(0)} MB
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={deletingPath === item.fullPath}
                    onClick={() => handleDeleteMedia(item)}
                    className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-300 hover:bg-rose-500/10 cursor-pointer shrink-0"
                    title="Delete file permanently"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-zinc-500">
              Click <strong>Scan Clips</strong> to inspect Videos/Captures and large Downloads.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
