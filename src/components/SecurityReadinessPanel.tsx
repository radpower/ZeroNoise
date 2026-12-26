import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  AlertTriangle,
  Bug,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  Fingerprint,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import type {
  CrashEventEntry,
  SecurityReadinessReport,
} from "../types/system";

interface SecurityReadinessPanelProps {
  previewMode?: boolean;
  privacyMode?: boolean;
  onNotify: (kind: "success" | "info" | "error", text: string) => void;
}

function detectExceptionBadge(detail: string): string | null {
  const low = detail.toLowerCase();
  if (low.includes("0xc0000005")) return "0xc0000005 · Access Violation";
  if (low.includes("0xc0000409")) return "0xc0000409 · Stack Overrun";
  if (low.includes("0xc00000fd")) return "0xc00000fd · Stack Overflow";
  if (low.includes("0x80000003")) return "0x80000003 · Breakpoint";
  if (low.includes("0xc000001d")) return "0xc000001d · Illegal Instruction";
  if (low.includes("0xe06d7363")) return "0xe06d7363 · C++ Exception";
  return null;
}

const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

const PREVIEW_REPORT: SecurityReadinessReport = {
  isWindows11: true,
  uefiMode: true,
  checks: [
    {
      id: "tpm",
      name: "TPM 2.0 (fTPM / PTT)",
      status: "enabled",
      value: "TPM 2.0 Ready",
      detail: "Hardware device detected: Trusted Platform Module 2.0.",
      guidance: null,
    },
    {
      id: "secure_boot",
      name: "UEFI Secure Boot",
      status: "enabled",
      value: "Enabled (UEFI)",
      detail: "Bootloader cryptographic verification is active.",
      guidance: null,
    },
    {
      id: "hvci",
      name: "HVCI (Memory Integrity)",
      status: "disabled",
      value: "Off (Max FPS Mode)",
      detail:
        "Memory Integrity is disabled. Slightly higher FPS in some games, but Vanguard/FACEIT may ask for it on certain accounts.",
      guidance:
        "To enable: Windows Security -> Device Security -> Core Isolation -> Memory Integrity.",
    },
    {
      id: "vbs",
      name: "VBS (Virtualization Security)",
      status: "disabled",
      value: "Off (Low Overhead)",
      detail: "VBS is off — lowest CPU/memory overhead for pure gaming performance.",
      guidance: null,
    },
    {
      id: "dma",
      name: "DMA Protection / IOMMU",
      status: "supported",
      value: "Hardware Ready",
      detail:
        "Motherboard & CPU report DMA Protection capability to Windows Device Guard.",
      guidance: null,
    },
  ],
  antiCheats: [
    {
      id: "vanguard",
      name: "Riot Vanguard",
      games: "VALORANT · League of Legends",
      status: "warning",
      summary:
        "TPM 2.0 & Secure Boot OK. Enable HVCI (Memory Integrity) if VAN9005/HVCI warning appears.",
    },
    {
      id: "faceit",
      name: "FACEIT Anti-Cheat",
      games: "Counter-Strike 2 Competitive",
      status: "ready",
      summary: "TPM 2.0, Secure Boot & DMA Protection hardware ready.",
    },
    {
      id: "ricochet",
      name: "RICOCHET Anti-Cheat",
      games: "Call of Duty · Warzone Ranked",
      status: "ready",
      summary: "TPM 2.0 and Secure Boot verified for Ranked Play.",
    },
    {
      id: "eac_be",
      name: "EAC & BattlEye",
      games: "Fortnite · Apex · R6 Siege · Rust",
      status: "ready",
      summary: "Compatible (VBS off — optimal lowest latency & maximum FPS).",
    },
  ],
  hardwareIds: [
    {
      label: "System UUID",
      category: "System",
      value: "DFAE53EC-CF97-B730-8CC5-244BFE790AA2",
    },
    {
      label: "CPU Processor ID",
      category: "System",
      value: "178BFBFF00870F10",
    },
    {
      label: "Motherboard Serial",
      category: "Board & BIOS",
      value: "200670621400447",
    },
    {
      label: "NIC MAC (Realtek PCIe GbE)",
      category: "Network",
      value: "A8:5E:45:12:9C:04",
    },
  ],
};

function maskHardwareValue(value: string): string {
  const clean = value.trim();
  if (clean.length <= 6) return "••••••";
  const tail = clean.slice(-4);
  return `••••-••••-${tail}`;
}

export function SecurityReadinessPanel({
  previewMode,
  privacyMode,
  onNotify,
}: SecurityReadinessPanelProps) {
  const [report, setReport] = useState<SecurityReadinessReport | null>(
    previewMode ? PREVIEW_REPORT : null
  );
  const [loading, setLoading] = useState(false);
  const [revealIds, setRevealIds] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [crashEvents, setCrashEvents] = useState<CrashEventEntry[]>([]);
  const [loadingCrashes, setLoadingCrashes] = useState(false);
  const [crashFilter, setCrashFilter] = useState<
    "all" | "gpu_tdr" | "app_crash" | "bsod_power"
  >("all");

  const loadCrashes = useCallback(async () => {
    if (!isTauriRuntime()) {
      setCrashEvents([]);
      return;
    }
    setLoadingCrashes(true);
    try {
      const list = await invoke<CrashEventEntry[]>("list_recent_crash_events");
      setCrashEvents(list);
    } catch {
      // ignore read errors on restricted logs
    } finally {
      setLoadingCrashes(false);
    }
  }, []);

  const loadReport = useCallback(async () => {
    if (!isTauriRuntime()) {
      setReport(PREVIEW_REPORT);
      return;
    }
    setLoading(true);
    try {
      const [data] = await Promise.all([
        invoke<SecurityReadinessReport>("get_security_readiness"),
        loadCrashes(),
      ]);
      setReport(data);
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string"
          ? err
          : "Could not inspect platform security status."
      );
    } finally {
      setLoading(false);
    }
  }, [onNotify, loadCrashes]);

  const hasLoadedRef = useRef(false);

  useEffect(() => {
    if (!hasLoadedRef.current) {
      hasLoadedRef.current = true;
      loadReport();
    }
  }, [loadReport]);

  const handleCopySingle = async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(label);
      onNotify("success", `Copied ${label} to clipboard.`);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      onNotify("error", "Clipboard write failed.");
    }
  };

  const handleCopyFullReport = async () => {
    if (!report) return;
    const lines = [
      "**ZeroNoise — Anti-Cheat Readiness & Hardware IDs (Read-Only)**",
      "",
      "Platform Security:",
      ...report.checks.map((c) => `• ${c.name}: ${c.value}`),
      "",
      "Anti-Cheat Compatibility:",
      ...report.antiCheats.map(
        (a) => `• ${a.name}: ${a.status.toUpperCase()} — ${a.summary}`
      ),
    ];
    if (revealIds && report.hardwareIds.length > 0) {
      lines.push(
        "",
        "Hardware IDs (Support / Warranty):",
        ...report.hardwareIds.map((h) => `• ${h.label}: ${h.value}`)
      );
    }
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopiedKey("__full__");
      onNotify(
        "success",
        revealIds
          ? "Copied security readiness & hardware IDs report."
          : "Copied security readiness report (IDs kept private)."
      );
      window.setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      onNotify("error", "Clipboard write failed.");
    }
  };

  if (loading && !report) {
    return (
      <div className="glass-panel rounded-2xl p-10 flex flex-col items-center justify-center gap-3 text-center">
        <Loader2 className="w-6 h-6 text-emerald-400 animate-spin" />
        <div className="text-[13.5px] font-medium text-zinc-200">
          Inspecting TPM 2.0, Secure Boot, HVCI &amp; Hardware Identifiers...
        </div>
        <div className="text-[11.5px] text-zinc-500">
          100% read-only Windows CIM &amp; PnP check — zero system modifications.
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5 animate-view-enter">
      {/* Anti-Cheat Compatibility Matrix */}
      <div className="glass-panel rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-4.5 h-4.5 text-emerald-400" />
            <div>
              <h2 className="text-[14.5px] font-semibold text-zinc-100">
                Anti-Cheat &amp; Security Readiness
              </h2>
              <p className="text-[12px] text-zinc-400">
                Read-only verification for TPM 2.0, Secure Boot, HVCI, VBS, and
                DMA protection.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {report && (
              <span className="text-[11px] font-mono px-2.5 py-1 rounded-lg bg-white/[0.04] border border-white/[0.07] text-zinc-300">
                {report.isWindows11 ? "Windows 11" : "Windows 10"} ·{" "}
                {report.uefiMode ? "UEFI" : "Legacy BIOS"}
              </span>
            )}
            <button
              type="button"
              onClick={loadReport}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.07] text-zinc-200 transition-colors cursor-pointer disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`}
              />
              <span>Rescan</span>
            </button>
          </div>
        </div>

        {/* 4 Anti-Cheat Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {report?.antiCheats.map((ac) => {
            const isReady = ac.status === "ready";
            const isWarn = ac.status === "warning";
            return (
              <div
                key={ac.id}
                className={`rounded-xl p-3.5 border transition-colors ${
                  isReady
                    ? "bg-emerald-500/[0.04] border-emerald-500/20"
                    : isWarn
                    ? "bg-amber-500/[0.05] border-amber-500/25"
                    : "bg-rose-500/[0.05] border-rose-500/25"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[13px] font-semibold text-zinc-100">
                      {ac.name}
                    </div>
                    <div className="text-[11px] text-zinc-500">{ac.games}</div>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-semibold uppercase tracking-wide shrink-0 ${
                      isReady
                        ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/25"
                        : isWarn
                        ? "bg-amber-500/15 text-amber-300 border border-amber-500/25"
                        : "bg-rose-500/15 text-rose-300 border border-rose-500/25"
                    }`}
                  >
                    {isReady ? (
                      <CheckCircle2 className="w-3 h-3" />
                    ) : isWarn ? (
                      <AlertTriangle className="w-3 h-3" />
                    ) : (
                      <XCircle className="w-3 h-3" />
                    )}
                    <span>
                      {isReady ? "Ready" : isWarn ? "Optional" : "Action Needed"}
                    </span>
                  </span>
                </div>
                <p className="text-[11.5px] text-zinc-300 mt-2 leading-relaxed">
                  {ac.summary}
                </p>
              </div>
            );
          })}
        </div>

        {/* Core Platform Security Checks */}
        <div className="rounded-xl bg-white/[0.02] border border-white/[0.06] divide-y divide-white/[0.05]">
          {report?.checks.map((chk) => {
            const ok = chk.status === "enabled" || chk.status === "supported";
            const isNeutralFps =
              (chk.id === "hvci" || chk.id === "vbs") &&
              chk.status === "disabled";
            return (
              <div key={chk.id} className="px-4 py-3 space-y-1">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    {ok ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    ) : isNeutralFps ? (
                      <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
                    ) : (
                      <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
                    )}
                    <span className="text-[13px] font-medium text-zinc-100 truncate">
                      {chk.name}
                    </span>
                  </div>
                  <span
                    className={`text-[11.5px] font-mono px-2 py-0.5 rounded-md border shrink-0 ${
                      ok
                        ? "bg-emerald-500/10 text-emerald-300 border-emerald-500/20"
                        : isNeutralFps
                        ? "bg-amber-500/10 text-amber-300 border-amber-500/20"
                        : "bg-rose-500/10 text-rose-300 border-rose-500/20"
                    }`}
                  >
                    {chk.value}
                  </span>
                </div>
                <p className="text-[11.5px] text-zinc-400 pl-6">{chk.detail}</p>
                {chk.guidance && (
                  <p className="text-[11.5px] text-cyan-300/90 pl-6">
                    Tip: {chk.guidance}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Hardware ID Viewer (Read-Only, Privacy Masked) */}
      <div className="glass-panel rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Fingerprint className="w-4.5 h-4.5 text-cyan-400" />
            <div>
              <h2 className="text-[14.5px] font-semibold text-zinc-100">
                Hardware ID Viewer (Read-Only)
              </h2>
              <p className="text-[12px] text-zinc-400">
                Inspect motherboard, BIOS, disk, and NIC identifiers for
                warranty &amp; RMA support. Masked by default for stream safety.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={async () => {
                await loadReport();
                onNotify("success", "Hardware IDs & platform serials rescanned.");
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-zinc-200 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 text-cyan-400 ${loading ? "animate-spin" : ""}`}
              />
              <span>{loading ? "Scanning..." : "Scan Again"}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (privacyMode) {
                  onNotify("info", "Disable Stream / Privacy Mode to reveal hardware IDs.");
                  return;
                }
                setRevealIds((v) => !v);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium border transition-colors cursor-pointer ${
                revealIds && !privacyMode
                  ? "bg-amber-500/15 border-amber-500/30 text-amber-200 hover:bg-amber-500/20"
                  : "bg-white/[0.04] border-white/[0.08] text-zinc-200 hover:bg-white/[0.08]"
              }`}
            >
              {revealIds && !privacyMode ? (
                <EyeOff className="w-3.5 h-3.5" />
              ) : (
                <Eye className="w-3.5 h-3.5" />
              )}
              <span>
                {privacyMode
                  ? "Privacy Locked"
                  : revealIds
                  ? "Hide IDs"
                  : "Reveal IDs"}
              </span>
            </button>

            <button
              type="button"
              onClick={handleCopyFullReport}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 transition-colors cursor-pointer"
            >
              {copiedKey === "__full__" ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>
                {copiedKey === "__full__" ? "Copied" : "Copy Report"}
              </span>
            </button>
          </div>
        </div>

        <div className="rounded-xl bg-white/[0.02] border border-white/[0.06] divide-y divide-white/[0.05]">
          {report && report.hardwareIds.length > 0 ? (
            report.hardwareIds.map((item) => {
              const displayVal =
                revealIds && !privacyMode
                  ? item.value
                  : maskHardwareValue(item.value);
              const isCopied = copiedKey === item.label;
              return (
                <div
                  key={`${item.category}-${item.label}`}
                  className="px-4 py-2.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-[12.5px] text-zinc-200 truncate">
                      {item.label}
                    </div>
                    <div className="text-[10.5px] uppercase tracking-wider text-zinc-500">
                      {item.category}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono text-[12px] text-zinc-300 bg-black/40 border border-white/[0.06] px-2.5 py-1 rounded-md select-all">
                      {displayVal}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopySingle(item.label, item.value)}
                      title={`Copy ${item.label}`}
                      className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.07] transition-colors cursor-pointer"
                    >
                      {isCopied ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>
              );
            })
          ) : (
            <div className="px-4 py-6 text-center text-[12.5px] text-zinc-500">
              No hardware identifiers reported by Windows SMBIOS.
            </div>
          )}
        </div>
      </div>

      {/* Recent Game & GPU Crash Log (Windows Event Viewer Simplified) */}
      <div className="glass-panel rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Bug className="w-4.5 h-4.5 text-rose-400" />
            <div>
              <h2 className="text-[14.5px] font-semibold text-zinc-100">
                Recent Game &amp; GPU Crash Log (Last 14 Days)
              </h2>
              <p className="text-[12px] text-zinc-400">
                Simplified read-only view of GPU driver resets (TDR 4101), app
                crashes, and unexpected reboots.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: "all" as const, label: "All" },
                { id: "gpu_tdr" as const, label: "GPU TDR" },
                { id: "app_crash" as const, label: "App Crashes" },
                { id: "bsod_power" as const, label: "BSOD / Power" },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setCrashFilter(f.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors cursor-pointer ${
                  crashFilter === f.id
                    ? "bg-white/[0.1] text-zinc-100"
                    : "text-zinc-400 hover:text-zinc-200 bg-white/[0.02]"
                }`}
              >
                {f.label}
              </button>
            ))}
            {crashEvents.length > 0 && (
              <button
                type="button"
                onClick={async () => {
                  const text = crashEvents
                    .map(
                      (ev) =>
                        `[${ev.timestamp}] [ID ${ev.eventId}] ${ev.summary}\n${ev.detail}`
                    )
                    .join("\n\n");
                  await handleCopySingle("all crash logs", text);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-zinc-200 cursor-pointer"
              >
                {copiedKey === "all crash logs" ? (
                  <Check className="w-3 h-3 text-emerald-400" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
                <span>{copiedKey === "all crash logs" ? "Copied" : "Copy All"}</span>
              </button>
            )}
            <button
              type="button"
              onClick={loadCrashes}
              disabled={loadingCrashes}
              className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.07] text-zinc-300 cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loadingCrashes ? "animate-spin" : ""}`}
              />
            </button>
          </div>
        </div>

        {(() => {
          const filtered =
            crashFilter === "all"
              ? crashEvents
              : crashEvents.filter((e) => e.category === crashFilter);
          if (loadingCrashes && crashEvents.length === 0) {
            return (
              <div className="rounded-xl px-4 py-6 text-center text-[12.5px] text-zinc-500 bg-white/[0.02] border border-white/[0.05]">
                Reading Windows Event Logs...
              </div>
            );
          }
          if (filtered.length === 0) {
            return (
              <div className="rounded-xl px-4 py-5 flex items-center justify-center gap-2 text-[12.5px] text-emerald-300/90 bg-emerald-500/[0.04] border border-emerald-500/20">
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                <span>
                  No matching crashes or GPU driver resets recorded in the last
                  14 days!
                </span>
              </div>
            );
          }
          return (
            <div className="rounded-xl bg-white/[0.02] border border-white/[0.06] divide-y divide-white/[0.05] max-h-[320px] overflow-y-auto">
              {filtered.map((ev, idx) => {
                const excBadge = detectExceptionBadge(ev.detail);
                const rowKey = `crash-${idx}-${ev.timestamp}`;
                const rowText = `[${ev.timestamp}] [Event ID ${ev.eventId}] ${ev.summary}\n${ev.detail}`;
                return (
                  <div
                    key={`${ev.timestamp}-${ev.eventId}-${idx}`}
                    className="px-4 py-3 space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-mono uppercase font-semibold border ${
                            ev.category === "gpu_tdr"
                              ? "bg-amber-500/15 text-amber-300 border-amber-500/30"
                              : ev.category === "bsod_power"
                              ? "bg-rose-500/20 text-rose-300 border-rose-500/35"
                              : "bg-red-500/12 text-red-300 border-red-500/25"
                          }`}
                        >
                          {ev.category === "gpu_tdr"
                            ? "GPU TDR"
                            : ev.category === "bsod_power"
                            ? "BSOD / Power"
                            : `ID ${ev.eventId}`}
                        </span>
                        <span className="text-[12.5px] font-medium text-zinc-100 truncate">
                          {ev.summary}
                        </span>
                        {excBadge && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-amber-500/10 text-amber-300 border border-amber-500/25">
                            {excBadge}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[11px] font-mono text-zinc-500">
                          {ev.timestamp}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopySingle(rowKey, rowText)}
                          title="Copy crash details"
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] bg-white/[0.04] hover:bg-white/[0.1] border border-white/[0.07] text-zinc-300 cursor-pointer"
                        >
                          {copiedKey === rowKey ? (
                            <Check className="w-3 h-3 text-emerald-400" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          <span>{copiedKey === rowKey ? "Copied" : "Copy"}</span>
                        </button>
                      </div>
                    </div>
                    {ev.detail && (
                      <p className="text-[11px] text-zinc-400 leading-relaxed line-clamp-2">
                        {ev.detail}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })()}
      </div>
    </div>
  );
}
