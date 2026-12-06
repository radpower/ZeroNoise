import { useCallback, useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import type {
  AppxPackageInfo,
  AppxRemovalResult,
  DebloatTweakStatus,
  RestorePointResult,
} from "../types/system";

type TweakSubTab = "gaming" | "privacy" | "appx";

interface DebloatViewProps {
  isElevated: boolean;
  previewTweaks?: DebloatTweakStatus[];
}

const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export function DebloatView({ isElevated, previewTweaks }: DebloatViewProps) {
  const [subTab, setSubTab] = useState<TweakSubTab>("gaming");
  const [tweaks, setTweaks] = useState<DebloatTweakStatus[]>(
    previewTweaks ?? []
  );
  const [tweakQuery, setTweakQuery] = useState("");
  const [loadingTweaks, setLoadingTweaks] = useState(false);
  const [busyTweakId, setBusyTweakId] = useState<string | null>(null);
  const [applyingPreset, setApplyingPreset] = useState(false);
  const [restartingExplorer, setRestartingExplorer] = useState(false);

  const [creatingRestore, setCreatingRestore] = useState(false);
  const [restoreDone, setRestoreDone] = useState(false);

  const [appxList, setAppxList] = useState<AppxPackageInfo[]>([]);
  const [loadingAppx, setLoadingAppx] = useState(false);
  const [selectedAppx, setSelectedAppx] = useState<string[]>([]);
  const [confirmRemoveAppx, setConfirmRemoveAppx] = useState(false);
  const [removingAppx, setRemovingAppx] = useState(false);

  const [feedback, setFeedback] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);

  const loadTweaks = useCallback(async () => {
    if (!isTauriRuntime()) return;
    setLoadingTweaks(true);
    try {
      const list = await invoke<DebloatTweakStatus[]>("get_debloat_tweaks");
      setTweaks(list);
    } catch (err) {
      setFeedback({
        kind: "error",
        text:
          typeof err === "string"
            ? err
            : "Failed to read live Windows Registry state.",
      });
    } finally {
      setLoadingTweaks(false);
    }
  }, []);

  const loadAppx = useCallback(async () => {
    if (!isTauriRuntime()) return;
    setLoadingAppx(true);
    try {
      const list = await invoke<AppxPackageInfo[]>("list_safe_appx_packages");
      setAppxList(list);
      setSelectedAppx((prev) =>
        prev.filter((name) =>
          list.some((item) => item.packageName === name && item.installed)
        )
      );
    } catch (err) {
      setFeedback({
        kind: "error",
        text:
          typeof err === "string"
            ? err
            : "Failed to inspect installed Appx packages.",
      });
    } finally {
      setLoadingAppx(false);
    }
  }, []);

  useEffect(() => {
    loadTweaks();
    loadAppx();
  }, [loadTweaks, loadAppx]);

  const handleCreateRestorePoint = async () => {
    if (!isTauriRuntime() || creatingRestore) return;
    setCreatingRestore(true);
    setFeedback(null);
    try {
      const res = await invoke<RestorePointResult>("create_restore_point", {
        description: "ZeroNoise Backup",
      });
      setRestoreDone(true);
      setFeedback({ kind: "success", text: res.message });
    } catch (err) {
      setFeedback({
        kind: "error",
        text:
          typeof err === "string"
            ? err
            : "Could not create a Windows Restore Point.",
      });
    } finally {
      setCreatingRestore(false);
    }
  };

  const handleToggleTweak = async (tweak: DebloatTweakStatus) => {
    if (!isTauriRuntime() || busyTweakId) return;
    setBusyTweakId(tweak.id);
    setFeedback(null);
    try {
      const nextEnable = !tweak.enabled;
      const updated = await invoke<DebloatTweakStatus[]>("set_debloat_tweak", {
        tweakId: tweak.id,
        enable: nextEnable,
      });
      setTweaks(updated);

      const timingHint =
        tweak.applyMode === "instant"
          ? "Active immediately."
          : tweak.applyMode === "explorer"
          ? "Click 'Restart Explorer' to apply to taskbar immediately."
          : tweak.applyMode === "reboot"
          ? "Takes effect after Windows reboot."
          : "Takes effect on next game launch.";

      setFeedback({
        kind: "success",
        text: nextEnable
          ? `'${tweak.title}' enabled — ${timingHint}`
          : `'${tweak.title}' reverted to Windows default.`,
      });
    } catch (err) {
      setFeedback({
        kind: "error",
        text:
          typeof err === "string" ? err : `Failed to update '${tweak.title}'.`,
      });
    } finally {
      setBusyTweakId(null);
    }
  };

  const handleApplyAllGaming = async () => {
    if (!isTauriRuntime() || applyingPreset) return;
    setApplyingPreset(true);
    setFeedback(null);
    try {
      const updated = await invoke<DebloatTweakStatus[]>(
        "apply_all_gaming_tweaks"
      );
      setTweaks(updated);
      setFeedback({
        kind: "success",
        text: "All 9 safe Gaming Tweaks enabled! Instant tweaks are live now; HAGS/MMCSS/Nagle finish applying on reboot.",
      });
    } catch (err) {
      setFeedback({
        kind: "error",
        text:
          typeof err === "string" ? err : "Failed to apply gaming preset.",
      });
    } finally {
      setApplyingPreset(false);
    }
  };

  const handleRestartExplorer = async () => {
    if (!isTauriRuntime() || restartingExplorer) return;
    setRestartingExplorer(true);
    try {
      const msg = await invoke<string>("restart_windows_explorer");
      setFeedback({ kind: "success", text: msg });
    } catch (err) {
      setFeedback({
        kind: "error",
        text:
          typeof err === "string"
            ? err
            : "Could not restart Windows Explorer.",
      });
    } finally {
      setRestartingExplorer(false);
    }
  };

  const toggleAppxSelection = (pkgName: string) => {
    setConfirmRemoveAppx(false);
    setSelectedAppx((prev) =>
      prev.includes(pkgName)
        ? prev.filter((item) => item !== pkgName)
        : [...prev, pkgName]
    );
  };

  const installedAppx = appxList.filter((item) => item.installed);
  const q = tweakQuery.trim().toLowerCase();

  const gamingTweaks = useMemo(
    () =>
      tweaks
        .filter((t) => t.category === "gaming")
        .filter(
          (t) =>
            !q ||
            t.title.toLowerCase().includes(q) ||
            t.description.toLowerCase().includes(q)
        ),
    [tweaks, q]
  );

  const privacyTweaks = useMemo(
    () =>
      tweaks
        .filter((t) => t.category !== "gaming")
        .filter(
          (t) =>
            !q ||
            t.title.toLowerCase().includes(q) ||
            t.description.toLowerCase().includes(q)
        ),
    [tweaks, q]
  );

  const handleSelectAllInstalled = () => {
    setConfirmRemoveAppx(false);
    if (selectedAppx.length === installedAppx.length) {
      setSelectedAppx([]);
    } else {
      setSelectedAppx(installedAppx.map((item) => item.packageName));
    }
  };

  const handleRemoveSelectedAppx = async () => {
    if (!isTauriRuntime() || removingAppx || selectedAppx.length === 0) return;
    if (!confirmRemoveAppx) {
      setConfirmRemoveAppx(true);
      return;
    }

    setRemovingAppx(true);
    setConfirmRemoveAppx(false);
    setFeedback(null);
    try {
      const res = await invoke<AppxRemovalResult>("remove_safe_appx_packages", {
        packageNames: selectedAppx,
      });
      setFeedback({
        kind:
          res.failed.length > 0 && res.removed.length === 0
            ? "error"
            : "success",
        text: res.message,
      });
      await loadAppx();
    } catch (err) {
      setFeedback({
        kind: "error",
        text:
          typeof err === "string" ? err : "Failed to remove selected apps.",
      });
    } finally {
      setRemovingAppx(false);
    }
  };

  const applyModeLabel = (mode: string) => {
    if (mode === "instant") {
      return (
        <span className="text-[10.5px] font-mono text-zinc-500 shrink-0">
          Instant
        </span>
      );
    }
    if (mode === "explorer") {
      return (
        <span className="text-[10.5px] font-mono text-zinc-500 shrink-0">
          Explorer
        </span>
      );
    }
    if (mode === "reboot") {
      return (
        <span className="text-[10.5px] font-mono text-amber-400/90 shrink-0">
          Reboot
        </span>
      );
    }
    return (
      <span className="text-[10.5px] font-mono text-zinc-500 shrink-0">
        Next game
      </span>
    );
  };

  const renderTweakRow = (tweak: DebloatTweakStatus) => {
    const isBusy = busyTweakId === tweak.id;
    const adminWarn = tweak.requiresAdmin && !isElevated;

    return (
      <div
        key={tweak.id}
        title={tweak.registryHint}
        className="flex items-center justify-between gap-4 px-4 py-3.5 hover:bg-white/[0.02] transition-colors"
      >
        <div className="min-w-0 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[13.5px] font-medium text-zinc-100">
              {tweak.title}
            </span>
            {adminWarn && (
              <span className="text-[10.5px] font-mono text-amber-400/90">
                Admin required
              </span>
            )}
          </div>
          <p className="text-[12px] text-zinc-400 leading-relaxed">
            {tweak.description}
          </p>
        </div>

        <div className="flex items-center gap-3.5 shrink-0">
          {applyModeLabel(tweak.applyMode)}

          <button
            type="button"
            role="switch"
            aria-checked={tweak.enabled}
            disabled={Boolean(busyTweakId) || applyingPreset}
            onClick={() => handleToggleTweak(tweak)}
            className={`w-9 h-5 rounded-full transition-colors relative shrink-0 cursor-pointer disabled:opacity-50 ${
              tweak.enabled
                ? "bg-emerald-500"
                : "bg-zinc-800 border border-white/[0.1]"
            }`}
          >
            {isBusy ? (
              <Loader2 className="w-3 h-3 animate-spin text-white absolute top-1 left-3" />
            ) : (
              <span
                className={`toggle-spring block w-3.5 h-3.5 rounded-full bg-white shadow absolute top-0.75 ${
                  tweak.enabled ? "translate-x-4.5" : "translate-x-0.75"
                }`}
              />
            )}
          </button>
        </div>
      </div>
    );
  };

  return (
    <section
      key="debloat"
      className="animate-view-enter max-w-4xl mx-auto space-y-6 pb-8"
    >
      {/* Clean Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight text-zinc-100">
            Tweaks
          </h1>
          <p className="text-[13px] text-zinc-400 mt-0.5">
            Live Win32 &amp; Registry optimizations — 100% reversible and
            anti-cheat safe.
          </p>
        </div>

        <button
          type="button"
          onClick={handleCreateRestorePoint}
          disabled={creatingRestore}
          title="Creates a Windows Restore Point via Checkpoint-Computer before tweaking"
          className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-[12.5px] font-medium border transition-all cursor-pointer disabled:opacity-60 ${
            restoreDone
              ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-300"
              : "bg-white/[0.05] hover:bg-white/[0.1] border-white/[0.09] text-zinc-100"
          }`}
        >
          {creatingRestore ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : restoreDone ? (
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
          ) : (
            <RotateCcw className="w-3.5 h-3.5 text-emerald-400" />
          )}
          <span>
            {creatingRestore
              ? "Creating Backup..."
              : restoreDone
              ? "Restore Point Saved"
              : "Create Restore Point"}
          </span>
        </button>
      </div>

      {/* Slim Feedback Bar */}
      {feedback && (
        <div
          className={`glass-panel rounded-xl px-4 py-2.5 flex items-center justify-between gap-3 text-[12.5px] animate-view-enter ${
            feedback.kind === "success"
              ? "border-emerald-500/25 text-emerald-200"
              : "border-rose-500/30 text-rose-200"
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.kind === "success" ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-[11px] text-zinc-400 hover:text-zinc-200 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Segmented Tabs + Contextual Action */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex p-1 rounded-xl bg-white/[0.03] border border-white/[0.06]">
          <button
            type="button"
            onClick={() => setSubTab("gaming")}
            className={`px-3.5 py-1.5 rounded-lg text-[12px] font-medium transition-colors cursor-pointer ${
              subTab === "gaming"
                ? "bg-white/[0.09] text-zinc-100"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Gaming ({tweaks.filter((t) => t.category === "gaming").length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab("privacy")}
            className={`px-3.5 py-1.5 rounded-lg text-[12px] font-medium transition-colors cursor-pointer ${
              subTab === "privacy"
                ? "bg-white/[0.09] text-zinc-100"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Privacy &amp; UI (
            {tweaks.filter((t) => t.category !== "gaming").length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab("appx")}
            className={`px-3.5 py-1.5 rounded-lg text-[12px] font-medium transition-colors cursor-pointer ${
              subTab === "appx"
                ? "bg-white/[0.09] text-zinc-100"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Bloatware ({installedAppx.length})
          </button>
        </div>

        <div className="flex items-center gap-2">
          {subTab !== "appx" && (
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={tweakQuery}
                onChange={(e) => setTweakQuery(e.target.value)}
                placeholder="Filter tweaks..."
                className="w-40 pl-8 pr-2.5 py-1.5 rounded-xl bg-white/[0.03] border border-white/[0.07] text-[12px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500/50"
              />
            </div>
          )}

          {subTab === "gaming" && (
            <button
              type="button"
              onClick={handleApplyAllGaming}
              disabled={applyingPreset}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[12px] font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/25 transition-colors cursor-pointer disabled:opacity-50"
            >
              {applyingPreset ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              <span>Apply All</span>
            </button>
          )}

          {subTab === "privacy" && (
            <button
              type="button"
              onClick={handleRestartExplorer}
              disabled={restartingExplorer}
              title="Gracefully restarts explorer.exe so Taskbar, Widgets, and Search changes apply immediately"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[12px] font-medium bg-cyan-500/12 hover:bg-cyan-500/22 text-cyan-300 border border-cyan-500/25 transition-colors cursor-pointer disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${
                  restartingExplorer ? "animate-spin" : ""
                }`}
              />
              <span>Restart Explorer</span>
            </button>
          )}

          {subTab === "appx" && (
            <>
              {installedAppx.length > 0 && (
                <button
                  type="button"
                  onClick={handleSelectAllInstalled}
                  className="px-3 py-1.5 rounded-xl text-[12px] text-zinc-400 hover:text-zinc-100 bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.06] transition-colors cursor-pointer"
                >
                  {selectedAppx.length === installedAppx.length
                    ? "Clear"
                    : "Select All"}
                </button>
              )}
              <button
                type="button"
                onClick={handleRemoveSelectedAppx}
                disabled={selectedAppx.length === 0 || removingAppx}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-[12px] font-medium border transition-all cursor-pointer disabled:opacity-40 ${
                  confirmRemoveAppx
                    ? "bg-rose-500/25 hover:bg-rose-500/35 text-rose-200 border-rose-500/40"
                    : "bg-white/[0.06] hover:bg-rose-500/15 hover:text-rose-200 text-zinc-200 border-white/[0.08]"
                }`}
              >
                {removingAppx ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                <span>
                  {removingAppx
                    ? "Removing..."
                    : confirmRemoveAppx
                    ? `Confirm (${selectedAppx.length})`
                    : `Remove (${selectedAppx.length})`}
                </span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* TAB 1: Gaming Tweaks */}
      {subTab === "gaming" && (
        <div key="gaming" className="glass-panel rounded-2xl divide-y divide-white/[0.05] overflow-hidden animate-view-enter">
          {loadingTweaks && gamingTweaks.length === 0 ? (
            <div className="p-8 text-center text-[12.5px] text-zinc-500">
              Reading Windows Registry...
            </div>
          ) : gamingTweaks.length === 0 ? (
            <div className="p-8 text-center text-[12.5px] text-zinc-500">
              No tweaks match &ldquo;{tweakQuery}&rdquo;.
            </div>
          ) : (
            gamingTweaks.map(renderTweakRow)
          )}
        </div>
      )}

      {/* TAB 2: Privacy & UI Tweaks */}
      {subTab === "privacy" && (
        <div key="privacy" className="glass-panel rounded-2xl divide-y divide-white/[0.05] overflow-hidden animate-view-enter">
          {loadingTweaks && privacyTweaks.length === 0 ? (
            <div className="p-8 text-center text-[12.5px] text-zinc-500">
              Reading Windows Registry...
            </div>
          ) : privacyTweaks.length === 0 ? (
            <div className="p-8 text-center text-[12.5px] text-zinc-500">
              No tweaks match &ldquo;{tweakQuery}&rdquo;.
            </div>
          ) : (
            privacyTweaks.map(renderTweakRow)
          )}
        </div>
      )}

      {/* TAB 3: Safe Allowlisted Appx Bloatware */}
      {subTab === "appx" && (
        <div key="appx" className="glass-panel rounded-2xl divide-y divide-white/[0.05] overflow-hidden animate-view-enter">
          {loadingAppx && appxList.length === 0 ? (
            <div className="p-8 text-center text-[12.5px] text-zinc-500">
              Scanning allowlisted Windows packages...
            </div>
          ) : (
            appxList.map((pkg) => {
              const checked = selectedAppx.includes(pkg.packageName);
              return (
                <label
                  key={pkg.packageName}
                  className={`flex items-center justify-between gap-4 px-4 py-3.5 transition-colors ${
                    pkg.installed
                      ? "hover:bg-white/[0.02] cursor-pointer"
                      : "opacity-50 cursor-default"
                  }`}
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={!pkg.installed || removingAppx}
                      onChange={() => toggleAppxSelection(pkg.packageName)}
                      className="sr-only"
                    />
                    <div
                      className={`w-4.5 h-4.5 rounded-md flex items-center justify-center border transition-colors shrink-0 ${
                        !pkg.installed
                          ? "bg-zinc-900 border-white/[0.06]"
                          : checked
                          ? "bg-emerald-500 border-emerald-400 text-zinc-950"
                          : "bg-white/[0.03] border-white/[0.15]"
                      }`}
                    >
                      {checked && <Check className="w-3 h-3 stroke-[3]" />}
                    </div>

                    <div className="min-w-0">
                      <div className="text-[13.5px] font-medium text-zinc-100">
                        {pkg.displayName}
                      </div>
                      <p className="text-[12px] text-zinc-400">
                        {pkg.description}
                      </p>
                    </div>
                  </div>

                  <span
                    className={`text-[10.5px] font-medium px-2 py-0.5 rounded-full shrink-0 ${
                      pkg.installed
                        ? "bg-white/[0.05] text-zinc-300"
                        : "bg-emerald-500/10 text-emerald-400"
                    }`}
                  >
                    {pkg.installed ? "Installed" : "Clean"}
                  </span>
                </label>
              );
            })
          )}
        </div>
      )}

      {/* Subtle Core Protection Footnote */}
      <div className="rounded-xl px-4 py-3 bg-white/[0.02] border border-white/[0.06] flex items-center gap-2.5 text-[12px] text-zinc-400">
        <Shield className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
        <span>
          Never touches Windows Defender, Windows Update, Edge WebView2, Store /
          Xbox core services, or <code>bcdedit</code>.
        </span>
      </div>
    </section>
  );
}
