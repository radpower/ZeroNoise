import { useState } from "react";
import { createPortal } from "react-dom";
import { invoke } from "@tauri-apps/api/core";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Gamepad2,
  Globe,
  Loader2,
  Palette,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { useI18n } from "../i18n";
import type {
  AppLanguage,
  AutoTriggerStatus,
  ProfilesStateSnapshot,
  RestorePointResult,
  ScanGamesResult,
} from "../types/system";

interface OnboardingModalProps {
  open: boolean;
  profilesState: ProfilesStateSnapshot | null;
  autoTriggerEnabled: boolean;
  onProfilesChange: (snap: ProfilesStateSnapshot) => void;
  onAutoTriggerChange: (status: AutoTriggerStatus) => void;
  onGamesScanned: (res: ScanGamesResult) => void;
  onFinish: () => void;
  onNotify: (kind: "success" | "info" | "error", text: string) => void;
}

const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

const ACCENTS = [
  { id: "emerald", label: "Emerald", swatch: "bg-emerald-500" },
  { id: "cyan", label: "Cyan", swatch: "bg-cyan-500" },
  { id: "crimson", label: "Crimson", swatch: "bg-rose-500" },
  { id: "amber", label: "Amber", swatch: "bg-amber-500" },
  { id: "violet", label: "Violet", swatch: "bg-violet-500" },
];

export function OnboardingModal({
  open,
  profilesState,
  autoTriggerEnabled,
  onProfilesChange,
  onAutoTriggerChange,
  onGamesScanned,
  onFinish,
  onNotify,
}: OnboardingModalProps) {
  const { t, fmt, lang } = useI18n();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [username, setUsername] = useState(
    profilesState?.identity.username ?? "Player"
  );
  const [scanning, setScanning] = useState(false);
  const [scannedTotal, setScannedTotal] = useState<number | null>(null);
  const [creatingRestore, setCreatingRestore] = useState(false);
  const [restoreCreated, setRestoreCreated] = useState(false);

  if (!open || !profilesState) return null;

  const updatePrefs = async (
    patch: Partial<ProfilesStateSnapshot["preferences"]>
  ) => {
    const nextPrefs = { ...profilesState.preferences, ...patch };
    if (!isTauriRuntime()) {
      onProfilesChange({ ...profilesState, preferences: nextPrefs });
      return;
    }
    try {
      const snap = await invoke<ProfilesStateSnapshot>("update_app_preferences", {
        preferences: nextPrefs,
      });
      onProfilesChange(snap);
    } catch (err) {
      onNotify("error", String(err));
    }
  };

  const handleLanguageChange = (nextLang: AppLanguage) => {
    updatePrefs({ language: nextLang });
  };

  const handleAccentChange = (accentTheme: string) => {
    updatePrefs({ accentTheme });
  };

  const handleSaveUsername = async () => {
    const trimmed = username.trim();
    if (!trimmed || trimmed === profilesState.identity.username) return;
    if (!isTauriRuntime()) {
      onProfilesChange({
        ...profilesState,
        identity: { ...profilesState.identity, username: trimmed },
      });
      return;
    }
    try {
      const snap = await invoke<ProfilesStateSnapshot>("update_user_identity", {
        username: trimmed,
        avatarDataUrl: profilesState.identity.avatarDataUrl,
      });
      onProfilesChange(snap);
    } catch (err) {
      onNotify("error", String(err));
    }
  };

  const handleScanGames = async () => {
    if (!isTauriRuntime()) {
      setScannedTotal(4);
      return;
    }
    setScanning(true);
    try {
      const res = await invoke<ScanGamesResult>("scan_installed_games");
      setScannedTotal(res.totalGames);
      onGamesScanned(res);
      onNotify("success", `Detected ${res.totalGames} installed game(s).`);
    } catch (err) {
      onNotify("error", String(err));
    } finally {
      setScanning(false);
    }
  };

  const handleToggleAutoTrigger = async () => {
    if (!isTauriRuntime()) return;
    try {
      const next = await invoke<AutoTriggerStatus>("set_auto_trigger_enabled", {
        enabled: !autoTriggerEnabled,
      });
      onAutoTriggerChange(next);
    } catch (err) {
      onNotify("error", String(err));
    }
  };

  const handleCreateRestorePoint = async () => {
    if (!isTauriRuntime()) {
      setRestoreCreated(true);
      return;
    }
    setCreatingRestore(true);
    try {
      const res = await invoke<RestorePointResult>("create_restore_point", {
        description: "ZeroNoise Initial Setup Backup",
      });
      if (res.success) {
        setRestoreCreated(true);
        onNotify("success", res.message);
      } else {
        onNotify("error", res.message);
      }
    } catch (err) {
      onNotify("error", String(err));
    } finally {
      setCreatingRestore(false);
    }
  };

  const handleSwitchProfile = async (profileId: string) => {
    if (!isTauriRuntime()) {
      onProfilesChange({ ...profilesState, activeProfileId: profileId });
      return;
    }
    try {
      const snap = await invoke<ProfilesStateSnapshot>("switch_profile", {
        profileId,
      });
      onProfilesChange(snap);
    } catch (err) {
      onNotify("error", String(err));
    }
  };

  const handleComplete = async () => {
    await handleSaveUsername();
    await updatePrefs({ onboardingCompleted: true });
    onFinish();
  };

  return createPortal(
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/75 backdrop-blur-md p-4 transition-opacity duration-150">
      <div className="relative w-full max-w-xl rounded-2xl border border-white/[0.1] bg-[#0B0B0F] shadow-2xl overflow-hidden animate-pop-in">
        {/* Top bar */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/[0.06] bg-white/[0.02]">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-[11px] font-semibold text-emerald-300">
              <Sparkles className="w-3 h-3" />
              {t.onboarding.badge}
            </span>
            <span className="text-[11.5px] font-mono text-zinc-400">
              {fmt(t.onboarding.stepOf, { step })}
            </span>
          </div>
          <button
            type="button"
            onClick={handleComplete}
            className="text-[11.5px] text-zinc-500 hover:text-zinc-200 inline-flex items-center gap-1 cursor-pointer transition-colors"
          >
            <span>{t.onboarding.skip}</span>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Progress strip */}
        <div className="h-1 bg-white/[0.04] overflow-hidden">
          <div
            className="h-full w-full origin-left bg-emerald-400 transition-transform duration-300"
            style={{ transform: `scaleX(${step / 3})` }}
          />
        </div>

        {/* Body */}
        <div className="p-6 space-y-5 min-h-[290px]">
          {step === 1 && (
            <div className="space-y-5">
              <div>
                <h2 className="text-lg font-semibold text-zinc-100">
                  {t.onboarding.step1Title}
                </h2>
                <p className="text-xs text-zinc-400 mt-1">
                  {t.onboarding.step1Desc}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-[11px] font-medium text-zinc-400 flex items-center gap-1.5">
                    <Globe className="w-3.5 h-3.5 text-emerald-400" />
                    {t.onboarding.languageLabel}
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {(["en", "pt"] as const).map((code) => (
                      <button
                        key={code}
                        type="button"
                        onClick={() => handleLanguageChange(code)}
                        className={`px-3 py-2 rounded-xl text-xs font-medium border transition-all cursor-pointer ${
                          lang === code
                            ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-200"
                            : "bg-white/[0.03] border-white/[0.07] text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        {code === "en" ? "English" : "Português"}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[11px] font-medium text-zinc-400">
                    {t.onboarding.usernameLabel}
                  </label>
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    onBlur={handleSaveUsername}
                    maxLength={24}
                    className="w-full px-3 py-2 rounded-xl bg-white/[0.04] border border-white/[0.08] text-xs text-zinc-100 focus:outline-none focus:border-emerald-500/50"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-[11px] font-medium text-zinc-400 flex items-center gap-1.5">
                  <Palette className="w-3.5 h-3.5 text-emerald-400" />
                  {t.onboarding.themeLabel}
                </label>
                <div className="flex flex-wrap gap-2">
                  {ACCENTS.map((item) => {
                    const active =
                      (profilesState.preferences.accentTheme ?? "emerald") ===
                      item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleAccentChange(item.id)}
                        className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-medium transition-all cursor-pointer ${
                          active
                            ? "bg-white/[0.09] border-white/25 text-zinc-100"
                            : "bg-white/[0.02] border-white/[0.06] text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        <span className={`w-2.5 h-2.5 rounded-full ${item.swatch}`} />
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-5">
              <div>
                <h2 className="text-lg font-semibold text-zinc-100">
                  {t.onboarding.step2Title}
                </h2>
                <p className="text-xs text-zinc-400 mt-1">
                  {t.onboarding.step2Desc}
                </p>
              </div>

              <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-4 flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/25 flex items-center justify-center text-emerald-400">
                    <Gamepad2 className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-zinc-100">
                      Steam • Epic • Riot • Xbox • Battle.net • EA • GOG
                    </p>
                    <p className="text-[11px] text-zinc-400 mt-0.5">
                      {scannedTotal !== null
                        ? fmt(t.onboarding.scannedCount, { count: scannedTotal })
                        : "100% read-only local scan"}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleScanGames}
                  disabled={scanning}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60 shrink-0"
                >
                  {scanning ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  {scanning ? t.onboarding.scanning : t.onboarding.scanNow}
                </button>
              </div>

              <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-4 flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold text-zinc-100">
                    {t.onboarding.autoTriggerLabel}
                  </p>
                  <p className="text-[11px] text-zinc-400 mt-0.5">
                    {t.onboarding.autoTriggerDesc}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleToggleAutoTrigger}
                  className={`w-11 h-6 rounded-full transition-colors relative shrink-0 cursor-pointer ${
                    autoTriggerEnabled ? "bg-emerald-500" : "bg-zinc-700"
                  }`}
                >
                  <span
                    className={`toggle-spring absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white ${
                      autoTriggerEnabled ? "translate-x-5" : "translate-x-0"
                    }`}
                  />
                </button>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-5">
              <div>
                <h2 className="text-lg font-semibold text-zinc-100">
                  {t.onboarding.step3Title}
                </h2>
                <p className="text-xs text-zinc-400 mt-1">
                  {t.onboarding.step3Desc}
                </p>
              </div>

              <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/[0.05] p-4 flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0" />
                  <p className="text-xs text-zinc-200">
                    {restoreCreated
                      ? t.onboarding.restorePointDone
                      : "Windows System Restore Point (recommended)"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleCreateRestorePoint}
                  disabled={creatingRestore || restoreCreated}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/35 text-emerald-200 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60 shrink-0"
                >
                  {creatingRestore ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : restoreCreated ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <ShieldCheck className="w-3.5 h-3.5" />
                  )}
                  {creatingRestore
                    ? t.onboarding.creatingRestore
                    : restoreCreated
                    ? "OK"
                    : t.onboarding.restorePointBtn}
                </button>
              </div>

              <div className="space-y-2">
                <label className="text-[11px] font-medium text-zinc-400">
                  {t.onboarding.profileLabel}
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {profilesState.profiles.slice(0, 3).map((p) => {
                    const active = p.id === profilesState.activeProfileId;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => handleSwitchProfile(p.id)}
                        className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                          active
                            ? "bg-emerald-500/15 border-emerald-500/40 text-zinc-100"
                            : "bg-white/[0.02] border-white/[0.06] text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        <p className="text-xs font-semibold truncate">{p.name}</p>
                        <p className="text-[10.5px] text-zinc-400 line-clamp-2 mt-1">
                          {p.description}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-6 py-4 border-t border-white/[0.06] bg-white/[0.02]">
          <button
            type="button"
            onClick={() => setStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3) : s))}
            disabled={step === 1}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-medium text-zinc-400 hover:text-zinc-100 disabled:opacity-30 cursor-pointer transition-colors"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            {t.onboarding.back}
          </button>

          {step < 3 ? (
            <button
              type="button"
              onClick={async () => {
                if (step === 1) await handleSaveUsername();
                setStep((s) => (s < 3 ? ((s + 1) as 1 | 2 | 3) : s));
              }}
              className="btn-motion inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-semibold cursor-pointer"
            >
              {t.onboarding.next}
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleComplete}
              className="btn-motion inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-semibold cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              {t.onboarding.finish}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
