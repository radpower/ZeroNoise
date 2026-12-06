import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  AlertTriangle,
  Camera,
  Check,
  Copy,
  Download,
  Globe,
  Keyboard,
  Monitor,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
  User,
} from "lucide-react";
import { resizeImageFileToDataUrl } from "../utils/imageResize";
import { useI18n } from "../i18n";
import type {
  AppPreferences,
  HotkeySettings,
  HotkeyStatusSnapshot,
  MonitorTargetInfo,
  ProfilesStateSnapshot,
} from "../types/system";

type SettingsSubTab = "general" | "overlay" | "profiles";

interface ProfilesViewProps {
  profilesState: ProfilesStateSnapshot | null;
  onStateChange: (snapshot: ProfilesStateSnapshot) => void;
  onOpenOnboarding?: () => void;
  onNotify: (kind: "success" | "info" | "error", text: string) => void;
}

const DEFAULT_HOTKEYS: HotkeySettings = {
  toggleOverlay: "Ctrl+Alt+G",
  toggleFocus: "Ctrl+Alt+F",
  toggleCrosshair: "Ctrl+Alt+C",
};

function formatRecordedKey(e: KeyboardEvent): string | null {
  if (["Control", "Alt", "Shift", "Meta"].includes(e.key)) return null;
  const parts: string[] = [];
  if (e.ctrlKey) parts.push("Ctrl");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");

  let main = "";
  if (/^F([1-9]|1[0-2])$/i.test(e.key)) {
    main = e.key.toUpperCase();
  } else if (/^[a-z0-9]$/i.test(e.key)) {
    main = e.key.toUpperCase();
  } else if (e.code.startsWith("Numpad") && e.code.length === 7) {
    main = `Num${e.code.slice(6)}`;
  } else if (["Insert", "Delete", "Home", "End", "PageUp", "PageDown"].includes(e.key)) {
    main = e.key;
  } else {
    return null;
  }

  if (parts.length === 0 && !main.startsWith("F")) return null;
  parts.push(main);
  return parts.join("+");
}

const ACCENTS: { id: string; dot: string; ring: string }[] = [
  { id: "emerald", dot: "bg-emerald-400", ring: "border-emerald-500/35" },
  { id: "cyan", dot: "bg-cyan-400", ring: "border-cyan-500/35" },
  { id: "amber", dot: "bg-amber-400", ring: "border-amber-500/35" },
  { id: "violet", dot: "bg-violet-400", ring: "border-violet-500/35" },
  { id: "rose", dot: "bg-rose-400", ring: "border-rose-500/35" },
];

const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export function ProfilesView({
  profilesState,
  onStateChange,
  onOpenOnboarding,
  onNotify,
}: ProfilesViewProps) {
  const { t } = useI18n();
  const [subTab, setSubTab] = useState<SettingsSubTab>("general");
  const identity = profilesState?.identity;
  const [usernameInput, setUsernameInput] = useState(
    identity?.username ?? "Player"
  );
  const [savingIdentity, setSavingIdentity] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const [monitors, setMonitors] = useState<MonitorTargetInfo[]>([]);
  const [hotkeyStatus, setHotkeyStatus] = useState<HotkeyStatusSnapshot | null>(null);
  const [recordingHotkey, setRecordingHotkey] = useState<keyof HotkeySettings | null>(null);

  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newAccent, setNewAccent] = useState("emerald");
  const [showCreate, setShowCreate] = useState(false);
  const [importText, setImportText] = useState("");
  const [showImport, setShowImport] = useState(false);

  const profiles = profilesState?.profiles ?? [];
  const activeId = profilesState?.activeProfileId ?? "";
  const prefs = profilesState?.preferences;

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let active = true;
    invoke<MonitorTargetInfo[]>("list_monitor_targets")
      .then((list) => {
        if (active) setMonitors(list);
      })
      .catch(() => {});
    invoke<HotkeyStatusSnapshot>("get_hotkey_status")
      .then((st) => {
        if (active) setHotkeyStatus(st);
      })
      .catch(() => {});

    let unlisten: (() => void) | null = null;
    listen<HotkeyStatusSnapshot>("hotkey-status-changed", (ev) => {
      if (active) setHotkeyStatus(ev.payload);
    }).then((fn) => {
      if (active) unlisten = fn;
      else fn();
    });

    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    if (!recordingHotkey || !prefs) return;
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") {
        setRecordingHotkey(null);
        return;
      }
      const combo = formatRecordedKey(e);
      if (!combo) return;
      const currentHotkeys: HotkeySettings = {
        ...DEFAULT_HOTKEYS,
        ...(prefs.hotkeys ?? {}),
        [recordingHotkey]: combo,
      };
      setRecordingHotkey(null);
      handleUpdatePrefs({ hotkeys: currentHotkeys });
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [recordingHotkey, prefs]);

  const saveIdentity = async (
    nextUsername: string,
    nextAvatar: string | null
  ) => {
    if (!isTauriRuntime()) return;
    setSavingIdentity(true);
    try {
      const snap = await invoke<ProfilesStateSnapshot>("update_user_identity", {
        username: nextUsername,
        avatarDataUrl: nextAvatar,
      });
      onStateChange(snap);
      setUsernameInput(snap.identity.username);
      onNotify("success", "User profile updated.");
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Failed to update user profile."
      );
    } finally {
      setSavingIdentity(false);
    }
  };

  const handleAvatarSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const dataUrl = await resizeImageFileToDataUrl(file, 160, 160, 0.88);
      await saveIdentity(
        usernameInput.trim() || identity?.username || "Player",
        dataUrl
      );
    } catch {
      onNotify("error", "Could not process selected photo.");
    }
  };

  const handleSwitch = async (profileId: string) => {
    if (!isTauriRuntime() || profileId === activeId) return;
    try {
      const snap = await invoke<ProfilesStateSnapshot>("switch_profile", {
        profileId,
      });
      onStateChange(snap);
      const chosen = snap.profiles.find((p) => p.id === profileId);
      onNotify(
        "success",
        `Profile '${chosen?.name ?? profileId}' activated.`
      );
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Failed to switch profile."
      );
    }
  };

  const handleCreateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isTauriRuntime() || !newName.trim()) return;
    try {
      const snap = await invoke<ProfilesStateSnapshot>("create_profile", {
        name: newName.trim(),
        description: newDesc.trim() || null,
        accent: newAccent,
      });
      onStateChange(snap);
      setNewName("");
      setNewDesc("");
      setShowCreate(false);
      onNotify("success", "New local profile created from current settings!");
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Failed to create local profile."
      );
    }
  };

  const handleDelete = async (profileId: string, name: string) => {
    if (!isTauriRuntime()) return;
    try {
      const snap = await invoke<ProfilesStateSnapshot>("delete_profile", {
        profileId,
      });
      onStateChange(snap);
      onNotify("info", `Profile '${name}' deleted.`);
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Could not delete profile."
      );
    }
  };

  const handleExportCopy = async (profileId: string, name: string) => {
    if (!isTauriRuntime()) return;
    try {
      const json = await invoke<string>("export_profile_json", { profileId });
      await navigator.clipboard.writeText(json);
      onNotify("success", `Copied '${name}' JSON to clipboard!`);
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Failed to export profile."
      );
    }
  };

  const handleImport = async () => {
    if (!isTauriRuntime() || !importText.trim()) return;
    try {
      const snap = await invoke<ProfilesStateSnapshot>("import_profile_json", {
        jsonStr: importText,
      });
      onStateChange(snap);
      setImportText("");
      setShowImport(false);
      onNotify("success", "Profile imported and activated!");
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Invalid profile JSON."
      );
    }
  };

  const handleUpdatePrefs = async (patch: Partial<AppPreferences>) => {
    if (!isTauriRuntime() || !prefs) return;
    try {
      const snap = await invoke<ProfilesStateSnapshot>(
        "update_app_preferences",
        { preferences: { ...prefs, ...patch } }
      );
      onStateChange(snap);
      onNotify("success", "Preferences saved.");
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Failed to save preferences."
      );
    }
  };

  return (
    <section
      key="profiles"
      className="animate-view-enter max-w-4xl mx-auto space-y-6 pb-8"
    >
      <input
        ref={avatarInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={handleAvatarSelected}
        className="hidden"
      />

      {/* Clean Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight text-zinc-100">
            Settings
          </h1>
          <p className="text-[13px] text-zinc-400 mt-0.5">
            Local user identity, startup behavior, and reusable boost profiles.
          </p>
        </div>

        <div className="inline-flex p-1 rounded-xl bg-white/[0.03] border border-white/[0.06]">
          <button
            type="button"
            onClick={() => setSubTab("general")}
            className={`px-3.5 py-1.5 rounded-lg text-[12px] font-medium transition-colors cursor-pointer ${
              subTab === "general"
                ? "bg-white/[0.09] text-zinc-100"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Profile &amp; App
          </button>
          <button
            type="button"
            onClick={() => setSubTab("overlay")}
            className={`px-3.5 py-1.5 rounded-lg text-[12px] font-medium transition-colors cursor-pointer ${
              subTab === "overlay"
                ? "bg-white/[0.09] text-zinc-100"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Game Bar &amp; Guards
          </button>
          <button
            type="button"
            onClick={() => setSubTab("profiles")}
            className={`px-3.5 py-1.5 rounded-lg text-[12px] font-medium transition-colors cursor-pointer ${
              subTab === "profiles"
                ? "bg-white/[0.09] text-zinc-100"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Boost Profiles ({profiles.length})
          </button>
        </div>
      </div>

      {/* TAB 1: User Identity + App Preferences */}
      {subTab === "general" && (
        <div className="space-y-5 animate-view-enter">
          <div className="glass-panel rounded-2xl p-5 flex flex-wrap items-center justify-between gap-5">
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={() => avatarInputRef.current?.click()}
                title="Upload custom avatar photo"
                className="group relative w-14 h-14 rounded-full overflow-hidden bg-gradient-to-br from-emerald-500/25 to-cyan-500/25 border-2 border-emerald-400/35 flex items-center justify-center shrink-0 cursor-pointer"
              >
                {identity?.avatarDataUrl ? (
                  <img
                    src={identity.avatarDataUrl}
                    alt={identity.username}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <User className="w-6 h-6 text-emerald-300" />
                )}
                <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                  <Camera className="w-4 h-4 text-white" />
                </div>
              </button>

              <div>
                <h2 className="text-[14.5px] font-semibold text-zinc-100">
                  Local Identity
                </h2>
                <p className="text-[12px] text-zinc-400 mt-0.5">
                  Shown in the title bar. Stored 100% locally.
                </p>
                <div className="flex items-center gap-2 mt-1">
                  <button
                    type="button"
                    onClick={() => avatarInputRef.current?.click()}
                    className="text-[11.5px] font-medium text-emerald-400 hover:text-emerald-300 cursor-pointer"
                  >
                    Change photo
                  </button>
                  {identity?.avatarDataUrl && (
                    <>
                      <span className="text-zinc-600">•</span>
                      <button
                        type="button"
                        onClick={() =>
                          saveIdentity(
                            usernameInput.trim() || identity.username,
                            null
                          )
                        }
                        className="text-[11.5px] text-zinc-400 hover:text-rose-300 cursor-pointer"
                      >
                        Remove
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveIdentity(usernameInput, identity?.avatarDataUrl ?? null);
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                maxLength={28}
                value={usernameInput}
                onChange={(e) => setUsernameInput(e.target.value)}
                placeholder="Username"
                className="w-44 px-3 py-2 rounded-xl bg-white/[0.04] border border-white/[0.09] text-[12.5px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500/50"
              />
              <button
                type="submit"
                disabled={savingIdentity || !usernameInput.trim()}
                className="px-4 py-2 rounded-xl text-[12.5px] font-semibold bg-emerald-500 hover:bg-emerald-400 text-zinc-950 transition-colors cursor-pointer disabled:opacity-40"
              >
                Save
              </button>
            </form>
          </div>

          {prefs && (
            <div className="glass-panel rounded-2xl divide-y divide-white/[0.05] overflow-hidden">
              <div className="flex items-center justify-between gap-4 px-5 py-4">
                <div>
                  <div className="text-[13.5px] font-medium text-zinc-100">
                    Launch on Windows Startup
                  </div>
                  <p className="text-[12px] text-zinc-400 mt-0.5">
                    {t.settings.autostartDesc}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={prefs.startWithWindows}
                  onClick={() =>
                    handleUpdatePrefs({
                      startWithWindows: !prefs.startWithWindows,
                    })
                  }
                  className={`w-10 h-5.5 rounded-full transition-colors relative shrink-0 cursor-pointer ${
                    prefs.startWithWindows
                      ? "bg-emerald-500"
                      : "bg-zinc-800 border border-white/[0.1]"
                  }`}
                >
                  <span
                    className={`block w-4 h-4 rounded-full bg-white shadow transition-transform absolute top-0.75 ${
                      prefs.startWithWindows
                        ? "translate-x-5"
                        : "translate-x-0.75"
                    }`}
                  />
                </button>
              </div>

              <div className="flex items-center justify-between gap-4 px-5 py-4">
                <div>
                  <div className="text-[13.5px] font-medium text-zinc-100">
                    Start Minimized to System Tray
                  </div>
                  <p className="text-[12px] text-zinc-400 mt-0.5">
                    When launched on Windows startup, starts silently in the
                    tray (~0% CPU). Manual opens &amp; updates always open the
                    window.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={prefs.startMinimized}
                  onClick={() =>
                    handleUpdatePrefs({
                      startMinimized: !prefs.startMinimized,
                    })
                  }
                  className={`w-10 h-5.5 rounded-full transition-colors relative shrink-0 cursor-pointer ${
                    prefs.startMinimized
                      ? "bg-emerald-500"
                      : "bg-zinc-800 border border-white/[0.1]"
                  }`}
                >
                  <span
                    className={`block w-4 h-4 rounded-full bg-white shadow transition-transform absolute top-0.75 ${
                      prefs.startMinimized
                        ? "translate-x-5"
                        : "translate-x-0.75"
                    }`}
                  />
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
                <div>
                  <div className="text-[13.5px] font-medium text-zinc-100">
                    Telemetry Refresh Interval
                  </div>
                  <p className="text-[12px] text-zinc-400 mt-0.5">
                    Active only while the main window or Mini Game Bar is open.
                  </p>
                </div>
                <div className="inline-flex rounded-lg bg-white/[0.03] border border-white/[0.08] p-0.5">
                  {[1500, 2000, 3000].map((ms) => (
                    <button
                      key={ms}
                      type="button"
                      onClick={() =>
                        handleUpdatePrefs({ pollingIntervalMs: ms })
                      }
                      className={`px-3 py-1 rounded-md text-[11.5px] font-mono transition-colors cursor-pointer ${
                        prefs.pollingIntervalMs === ms
                          ? "bg-emerald-500/20 text-emerald-300"
                          : "text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      {(ms / 1000).toFixed(1)}s
                    </button>
                  ))}
                </div>
              </div>

              {/* OLED Accent Theme Switcher */}
              <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
                <div>
                  <div className="text-[13.5px] font-medium text-zinc-100">
                    OLED Accent Theme
                  </div>
                  <p className="text-[12px] text-zinc-400 mt-0.5">
                    Instantly themes all controls, active tabs, and the Mini Game Bar.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {(
                    [
                      { id: "emerald", label: "Emerald", dot: "#10b981" },
                      { id: "cyan", label: "Cyan", dot: "#06b6d4" },
                      { id: "crimson", label: "Crimson", dot: "#f43f5e" },
                      { id: "amber", label: "Amber", dot: "#f59e0b" },
                      { id: "violet", label: "Violet", dot: "#8b5cf6" },
                    ] as const
                  ).map((th) => {
                    const active = (prefs.accentTheme ?? "emerald") === th.id;
                    return (
                      <button
                        key={th.id}
                        type="button"
                        onClick={() =>
                          handleUpdatePrefs({ accentTheme: th.id })
                        }
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11.5px] font-medium border transition-colors cursor-pointer ${
                          active
                            ? "bg-white/[0.1] border-white/[0.25] text-zinc-100"
                            : "bg-white/[0.02] border-white/[0.07] text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full"
                          style={{ backgroundColor: th.dot }}
                        />
                        <span>{th.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Native Discord Rich Presence (RPC) */}
              <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
                <div>
                  <div className="text-[13.5px] font-medium text-zinc-100">
                    Discord Rich Presence (Local IPC)
                  </div>
                  <p className="text-[12px] text-zinc-400 mt-0.5">
                    Shows ZeroNoise optimization status on your Discord profile (0% CPU when disabled, no login required).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    handleUpdatePrefs({
                      discordRpcEnabled: !prefs.discordRpcEnabled,
                    })
                  }
                  className={`w-10.5 h-5.5 rounded-full transition-colors relative cursor-pointer ${
                    prefs.discordRpcEnabled ? "bg-emerald-500" : "bg-zinc-700"
                  }`}
                >
                  <span
                    className={`toggle-spring block w-4 h-4 rounded-full bg-white shadow absolute top-0.75 ${
                      prefs.discordRpcEnabled
                        ? "translate-x-5"
                        : "translate-x-0.75"
                    }`}
                  />
                </button>
              </div>

              {/* Stream / Privacy Safe Mode */}
              <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
                <div>
                  <div className="text-[13.5px] font-medium text-zinc-100">
                    Stream / Privacy Safe Mode
                  </div>
                  <p className="text-[12px] text-zinc-400 mt-0.5">
                    Masks your username, local IPv4/Gateway, and locks Hardware IDs hidden across the entire app.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    handleUpdatePrefs({
                      privacyMode: !prefs.privacyMode,
                    })
                  }
                  className={`w-10.5 h-5.5 rounded-full transition-colors relative cursor-pointer ${
                    prefs.privacyMode ? "bg-emerald-500" : "bg-zinc-700"
                  }`}
                >
                  <span
                    className={`toggle-spring block w-4 h-4 rounded-full bg-white shadow absolute top-0.75 ${
                      prefs.privacyMode
                        ? "translate-x-5"
                        : "translate-x-0.75"
                    }`}
                  />
                </button>
              </div>

              {/* Reduced Motion Accessibility / Purist Toggle */}
              <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
                <div>
                  <div className="text-[13.5px] font-medium text-zinc-100">
                    Reduced Motion Mode
                  </div>
                  <p className="text-[12px] text-zinc-400 mt-0.5">
                    Disables spring animations, staggered reveals, rolling counters, and spotlight effects instantly.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    handleUpdatePrefs({
                      reducedMotion: !prefs.reducedMotion,
                    })
                  }
                  className={`w-10.5 h-5.5 rounded-full transition-colors relative cursor-pointer ${
                    prefs.reducedMotion ? "bg-emerald-500" : "bg-zinc-700"
                  }`}
                >
                  <span
                    className={`toggle-spring block w-4 h-4 rounded-full bg-white shadow absolute top-0.75 ${
                      prefs.reducedMotion
                        ? "translate-x-5"
                        : "translate-x-0.75"
                    }`}
                  />
                </button>
              </div>

              {/* Interface Language (EN / PT-PT) */}
              <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
                <div>
                  <div className="text-[13.5px] font-medium text-zinc-100 flex items-center gap-2">
                    <Globe className="w-3.5 h-3.5 text-emerald-400" />
                    <span>{t.settings.languageTitle}</span>
                  </div>
                  <p className="text-[12px] text-zinc-400 mt-0.5">
                    {t.settings.languageDesc}
                  </p>
                </div>
                <div className="inline-flex rounded-lg bg-white/[0.03] border border-white/[0.08] p-0.5">
                  {(
                    [
                      { id: "en", label: "English" },
                      { id: "pt", label: "Português" },
                    ] as const
                  ).map((l) => (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => handleUpdatePrefs({ language: l.id })}
                      className={`px-3 py-1 rounded-md text-[11.5px] font-medium transition-colors cursor-pointer ${
                        (prefs.language ?? "en") === l.id
                          ? "bg-emerald-500/20 text-emerald-300"
                          : "text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      {l.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Customizable Global Hotkeys + Conflict Detection */}
              <div className="px-5 py-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-[13.5px] font-medium text-zinc-100 flex items-center gap-2">
                      <Keyboard className="w-3.5 h-3.5 text-emerald-400" />
                      <span>{t.settings.hotkeysTitle}</span>
                    </div>
                    <p className="text-[12px] text-zinc-400 mt-0.5">
                      {t.settings.hotkeysDesc}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      handleUpdatePrefs({ hotkeys: { ...DEFAULT_HOTKEYS } })
                    }
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-zinc-300 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>{t.settings.hotkeyReset}</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-2">
                  {(
                    [
                      { key: "toggleOverlay" as const, label: t.settings.hotkeyOverlay },
                      { key: "toggleFocus" as const, label: t.settings.hotkeyFocus },
                      { key: "toggleCrosshair" as const, label: t.settings.hotkeyCrosshair },
                    ] as const
                  ).map((item) => {
                    const currentHotkeys = {
                      ...DEFAULT_HOTKEYS,
                      ...(prefs.hotkeys ?? {}),
                    };
                    const binding = hotkeyStatus?.bindings.find(
                      (b) => b.action === item.key
                    );
                    const isRecording = recordingHotkey === item.key;
                    const hasConflict = binding && !binding.registered;

                    return (
                      <div
                        key={item.key}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 bg-white/[0.02] border border-white/[0.06]"
                      >
                        <div className="min-w-0">
                          <div className="text-[12.5px] text-zinc-200 font-medium">
                            {item.label}
                          </div>
                          {hasConflict && binding.error && (
                            <p className="text-[11px] text-rose-400 flex items-center gap-1 mt-0.5">
                              <AlertTriangle className="w-3 h-3 shrink-0" />
                              <span>{binding.error}</span>
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {binding && (
                            <span
                              className={`text-[10px] font-mono px-2 py-0.5 rounded-md border ${
                                binding.registered
                                  ? "bg-emerald-500/12 border-emerald-500/25 text-emerald-300"
                                  : "bg-rose-500/15 border-rose-500/30 text-rose-300"
                              }`}
                            >
                              {binding.registered
                                ? t.settings.hotkeyRegistered
                                : t.settings.hotkeyConflict}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setRecordingHotkey(isRecording ? null : item.key)
                            }
                            className={`min-w-[118px] px-3 py-1.5 rounded-lg text-[11.5px] font-mono border transition-colors cursor-pointer ${
                              isRecording
                                ? "bg-emerald-500/20 border-emerald-400 text-emerald-200 animate-pulse"
                                : "bg-[#09090B] border-white/[0.1] text-zinc-200 hover:border-emerald-500/40"
                            }`}
                          >
                            {isRecording
                              ? t.settings.hotkeyRecording
                              : currentHotkeys[item.key]}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Smart Automation: DND, Auto-Volume Ducking, Stream Guard, Laptop Battery */}
              <div className="px-5 py-4 space-y-3.5">
                <div>
                  <div className="text-[13.5px] font-medium text-zinc-100">
                    Smart Gaming Automation
                  </div>
                  <p className="text-[12px] text-zinc-400 mt-0.5">
                    Zero-CPU background guards that activate automatically when gaming, streaming, or unplugging a laptop.
                  </p>
                </div>

                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 bg-white/[0.02] border border-white/[0.06]">
                    <div>
                      <div className="text-[12.5px] font-medium text-zinc-200">
                        Windows Do Not Disturb (Focus Assist)
                      </div>
                      <p className="text-[11px] text-zinc-500">
                        Silences Windows toast popups while Focus Mode is active and restores them on exit.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        handleUpdatePrefs({
                          autoDndOnFocus: !(prefs.autoDndOnFocus ?? true),
                        })
                      }
                      className={`w-10 h-5.5 rounded-full transition-colors relative shrink-0 cursor-pointer ${
                        (prefs.autoDndOnFocus ?? true) ? "bg-emerald-500" : "bg-zinc-700"
                      }`}
                    >
                      <span
                        className={`block w-4 h-4 rounded-full bg-white absolute top-0.75 transition-transform ${
                          (prefs.autoDndOnFocus ?? true) ? "translate-x-5" : "translate-x-0.75"
                        }`}
                      />
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 bg-white/[0.02] border border-white/[0.06]">
                    <div>
                      <div className="text-[12.5px] font-medium text-zinc-200">
                        Auto-Volume Ducking for Background Media
                      </div>
                      <p className="text-[11px] text-zinc-500">
                        Lowers Spotify &amp; browsers automatically during Focus Mode and restores exact volume on exit.
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <select
                        value={prefs.autoVolumeDuckPercent ?? 15}
                        onChange={(e) =>
                          handleUpdatePrefs({
                            autoVolumeDuckPercent: Number(e.target.value),
                          })
                        }
                        className="px-2 py-1 rounded-lg bg-[#09090B] border border-white/[0.1] text-[11px] font-mono text-zinc-200 cursor-pointer"
                      >
                        <option value={0}>Mute (0%)</option>
                        <option value={10}>10%</option>
                        <option value={15}>15%</option>
                        <option value={25}>25%</option>
                        <option value={40}>40%</option>
                      </select>
                      <button
                        type="button"
                        onClick={() =>
                          handleUpdatePrefs({
                            autoVolumeDuckEnabled: !prefs.autoVolumeDuckEnabled,
                          })
                        }
                        className={`w-10 h-5.5 rounded-full transition-colors relative cursor-pointer ${
                          prefs.autoVolumeDuckEnabled ? "bg-emerald-500" : "bg-zinc-700"
                        }`}
                      >
                        <span
                          className={`block w-4 h-4 rounded-full bg-white absolute top-0.75 transition-transform ${
                            prefs.autoVolumeDuckEnabled ? "translate-x-5" : "translate-x-0.75"
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 bg-white/[0.02] border border-white/[0.06]">
                    <div>
                      <div className="text-[12.5px] font-medium text-zinc-200">
                        Stream-Safe Auto-Guard (OBS Detection)
                      </div>
                      <p className="text-[11px] text-zinc-500">
                        Automatically enables Privacy Mode (hides IP, HWID &amp; username) when OBS Studio starts.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        handleUpdatePrefs({
                          streamSafeAutoGuard: !prefs.streamSafeAutoGuard,
                        })
                      }
                      className={`w-10 h-5.5 rounded-full transition-colors relative shrink-0 cursor-pointer ${
                        prefs.streamSafeAutoGuard ? "bg-emerald-500" : "bg-zinc-700"
                      }`}
                    >
                      <span
                        className={`block w-4 h-4 rounded-full bg-white absolute top-0.75 transition-transform ${
                          prefs.streamSafeAutoGuard ? "translate-x-5" : "translate-x-0.75"
                        }`}
                      />
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 bg-white/[0.02] border border-white/[0.06]">
                    <div>
                      <div className="text-[12.5px] font-medium text-zinc-200">
                        Laptop AC / Battery Auto Refresh Rate
                      </div>
                      <p className="text-[11px] text-zinc-500">
                        Switches laptop display to 60Hz on battery and restores max Hz when plugged into AC power.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        handleUpdatePrefs({
                          laptopAutoBatteryMode: !prefs.laptopAutoBatteryMode,
                        })
                      }
                      className={`w-10 h-5.5 rounded-full transition-colors relative shrink-0 cursor-pointer ${
                        prefs.laptopAutoBatteryMode ? "bg-emerald-500" : "bg-zinc-700"
                      }`}
                    >
                      <span
                        className={`block w-4 h-4 rounded-full bg-white absolute top-0.75 transition-transform ${
                          prefs.laptopAutoBatteryMode ? "translate-x-5" : "translate-x-0.75"
                        }`}
                      />
                    </button>
                  </div>
                </div>
              </div>

              {/* Full .zeronoise Config Export / Import */}
              <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
                <div>
                  <div className="text-[13.5px] font-medium text-zinc-100">
                    Full ZeroNoise Backup (.zeronoise JSON)
                  </div>
                  <p className="text-[12px] text-zinc-400 mt-0.5">
                    Export or restore all profiles, hotkeys, crosshair &amp; preferences in a single file.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      if (!isTauriRuntime()) return;
                      try {
                        const raw = await invoke<string>("export_full_config_json");
                        const blob = new Blob([raw], { type: "application/json" });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement("a");
                        a.href = url;
                        a.download = `zeronoise-backup-${new Date().toISOString().slice(0, 10)}.zeronoise.json`;
                        a.click();
                        URL.revokeObjectURL(url);
                        onNotify("success", "Exported full ZeroNoise backup file.");
                      } catch (err) {
                        onNotify("error", String(err));
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-xs font-medium text-zinc-200 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Export All</span>
                  </button>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-xs font-medium text-zinc-200 cursor-pointer">
                    <Upload className="w-3.5 h-3.5 text-cyan-400" />
                    <span>Import All</span>
                    <input
                      type="file"
                      accept=".json,.zeronoise"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = "";
                        if (!file || !isTauriRuntime()) return;
                        try {
                          const text = await file.text();
                          const snap = await invoke<ProfilesStateSnapshot>(
                            "import_full_config_json",
                            { rawJson: text }
                          );
                          onStateChange(snap);
                          onNotify("success", "Imported full ZeroNoise configuration!");
                        } catch (err) {
                          onNotify("error", String(err));
                        }
                      }}
                    />
                  </label>
                </div>
              </div>

              {/* Quick Setup Wizard launcher */}
              {onOpenOnboarding && (
                <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
                  <div>
                    <div className="text-[13.5px] font-medium text-zinc-100">
                      {t.settings.reopenOnboarding}
                    </div>
                    <p className="text-[12px] text-zinc-400 mt-0.5">
                      Re-run the 3-step setup guide for language, game scan, and system restore point.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenOnboarding}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-xs font-medium text-zinc-200 transition-colors cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
                    <span>{t.settings.reopenOnboarding}</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Mini Game Bar Customization + Auto-RAM & Thermal Guards */}
      {subTab === "overlay" && prefs && (
        <div className="space-y-5 animate-view-enter">
          {/* Mini Game Bar Customization */}
          <div className="glass-panel rounded-2xl p-5 space-y-4">
            <div>
              <h2 className="text-[14.5px] font-semibold text-zinc-100">
                Mini Game Bar Customization (Ctrl+Alt+G)
              </h2>
              <p className="text-[12px] text-zinc-400 mt-0.5">
                Choose visible metrics, snap position, opacity, and compact pill
                mode.
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {(
                [
                  { key: "showCpu" as const, label: "Show CPU %" },
                  { key: "showCpuTemp" as const, label: t.settings.overlayShowCpuTemp },
                  { key: "showRam" as const, label: "Show RAM GB" },
                  { key: "showGpu" as const, label: "Show GPU % & °C" },
                  { key: "showPing" as const, label: t.settings.overlayShowPing },
                  { key: "showClock" as const, label: "Show Live Clock" },
                  { key: "compactMode" as const, label: "Compact Pill Mode" },
                ] as const
              ).map((item) => {
                const active = Boolean(prefs.overlay[item.key]);
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() =>
                      handleUpdatePrefs({
                        overlay: { ...prefs.overlay, [item.key]: !active },
                      })
                    }
                    className={`px-3.5 py-2.5 rounded-xl border text-[12px] font-medium flex items-center justify-between transition-colors cursor-pointer ${
                      active
                        ? "bg-emerald-500/12 border-emerald-500/30 text-emerald-200"
                        : "bg-white/[0.02] border-white/[0.06] text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    <span>{item.label}</span>
                    <span
                      className={`w-2 h-2 rounded-full ${
                        active ? "bg-emerald-400" : "bg-zinc-600"
                      }`}
                    />
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-white/[0.06]">
              <div className="space-y-1.5">
                <span className="text-[12px] text-zinc-300 font-medium block">
                  Snap Position
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      { id: "top-center", label: "Top Center" },
                      { id: "top-left", label: "Top Left" },
                      { id: "top-right", label: "Top Right" },
                      { id: "bottom-center", label: "Bottom Center" },
                    ] as const
                  ).map((pos) => (
                    <button
                      key={pos.id}
                      type="button"
                      onClick={() =>
                        handleUpdatePrefs({
                          overlay: { ...prefs.overlay, position: pos.id },
                        })
                      }
                      className={`px-2.5 py-1.5 rounded-lg text-[11.5px] font-medium border transition-colors cursor-pointer ${
                        prefs.overlay.position === pos.id
                          ? "bg-white/[0.1] border-emerald-500/40 text-zinc-100"
                          : "bg-white/[0.02] border-white/[0.06] text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      {pos.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="text-zinc-300 font-medium">
                    Background Opacity
                  </span>
                  <span className="font-mono text-zinc-400">
                    {prefs.overlay.opacity}%
                  </span>
                </div>
                <input
                  type="range"
                  min={65}
                  max={100}
                  step={5}
                  value={prefs.overlay.opacity}
                  onChange={(e) =>
                    handleUpdatePrefs({
                      overlay: {
                        ...prefs.overlay,
                        opacity: Number(e.target.value),
                      },
                    })
                  }
                  className="w-full accent-emerald-500 cursor-pointer"
                />
              </div>
            </div>

            {monitors.length > 0 && (
              <div className="pt-2 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-[12px] text-zinc-300 font-medium">
                  <Monitor className="w-3.5 h-3.5 text-cyan-400" />
                  <span>{t.settings.overlayMonitor}</span>
                </div>
                <select
                  value={
                    prefs.overlay.monitorIndex !== null &&
                    prefs.overlay.monitorIndex !== undefined
                      ? String(prefs.overlay.monitorIndex)
                      : ""
                  }
                  onChange={(e) =>
                    handleUpdatePrefs({
                      overlay: {
                        ...prefs.overlay,
                        monitorIndex:
                          e.target.value === "" ? null : Number(e.target.value),
                      },
                    })
                  }
                  className="px-3 py-1.5 rounded-lg bg-[#09090B] border border-white/[0.1] text-[12px] text-zinc-200 focus:outline-none focus:border-emerald-500/50 cursor-pointer"
                >
                  <option value="">{t.crosshair.primaryAuto}</option>
                  {monitors.map((m) => (
                    <option key={m.index} value={String(m.index)}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* Auto-RAM Guard & GPU Thermal Alert */}
          <div className="glass-panel rounded-2xl divide-y divide-white/[0.05] overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
              <div>
                <div className="text-[13.5px] font-medium text-zinc-100">
                  Auto-RAM Guard (Automatic Standby Trim)
                </div>
                <p className="text-[12px] text-zinc-400 mt-0.5">
                  Automatically trims standby RAM when free memory drops below
                  your threshold (60s cooldown).
                </p>
              </div>
              <div className="flex items-center gap-3">
                <select
                  value={prefs.guard.autoRamTrimMinFreeGb}
                  onChange={(e) =>
                    handleUpdatePrefs({
                      guard: {
                        ...prefs.guard,
                        autoRamTrimMinFreeGb: Number(e.target.value),
                      },
                    })
                  }
                  className="px-2.5 py-1 rounded-lg bg-zinc-950 border border-white/[0.09] text-[12px] font-mono text-zinc-200 cursor-pointer"
                >
                  {[1.5, 2.0, 3.0, 4.0].map((gb) => (
                    <option key={gb} value={gb}>
                      &lt; {gb.toFixed(1)} GB
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  role="switch"
                  aria-checked={prefs.guard.autoRamTrimEnabled}
                  onClick={() =>
                    handleUpdatePrefs({
                      guard: {
                        ...prefs.guard,
                        autoRamTrimEnabled: !prefs.guard.autoRamTrimEnabled,
                      },
                    })
                  }
                  className={`w-10 h-5.5 rounded-full transition-colors relative shrink-0 cursor-pointer ${
                    prefs.guard.autoRamTrimEnabled
                      ? "bg-emerald-500"
                      : "bg-zinc-800 border border-white/[0.1]"
                  }`}
                >
                  <span
                    className={`block w-4 h-4 rounded-full bg-white shadow transition-transform absolute top-0.75 ${
                      prefs.guard.autoRamTrimEnabled
                        ? "translate-x-5"
                        : "translate-x-0.75"
                    }`}
                  />
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
              <div>
                <div className="text-[13.5px] font-medium text-zinc-100">
                  GPU Thermal Warning Alert
                </div>
                <p className="text-[12px] text-zinc-400 mt-0.5">
                  Highlights GPU temperature in rose on the Mini Game Bar when
                  it reaches your limit.
                </p>
              </div>
              <div className="flex items-center gap-3">
                <select
                  value={prefs.guard.gpuTempThresholdC}
                  onChange={(e) =>
                    handleUpdatePrefs({
                      guard: {
                        ...prefs.guard,
                        gpuTempThresholdC: Number(e.target.value),
                      },
                    })
                  }
                  className="px-2.5 py-1 rounded-lg bg-zinc-950 border border-white/[0.09] text-[12px] font-mono text-zinc-200 cursor-pointer"
                >
                  {[75, 80, 83, 85, 90].map((c) => (
                    <option key={c} value={c}>
                      ≥ {c}°C
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  role="switch"
                  aria-checked={prefs.guard.gpuTempAlertEnabled}
                  onClick={() =>
                    handleUpdatePrefs({
                      guard: {
                        ...prefs.guard,
                        gpuTempAlertEnabled: !prefs.guard.gpuTempAlertEnabled,
                      },
                    })
                  }
                  className={`w-10 h-5.5 rounded-full transition-colors relative shrink-0 cursor-pointer ${
                    prefs.guard.gpuTempAlertEnabled
                      ? "bg-emerald-500"
                      : "bg-zinc-800 border border-white/[0.1]"
                  }`}
                >
                  <span
                    className={`block w-4 h-4 rounded-full bg-white shadow transition-transform absolute top-0.75 ${
                      prefs.guard.gpuTempAlertEnabled
                        ? "translate-x-5"
                        : "translate-x-0.75"
                    }`}
                  />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Boost Profiles */}
      {subTab === "profiles" && (
        <div className="space-y-4 animate-view-enter">
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setShowImport((v) => !v);
                setShowCreate(false);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[12px] font-medium bg-white/[0.04] hover:bg-white/[0.09] text-zinc-200 border border-white/[0.08] transition-colors cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Import JSON</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setShowCreate((v) => !v);
                setShowImport(false);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-[12px] font-semibold bg-emerald-500 hover:bg-emerald-400 text-zinc-950 transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Profile</span>
            </button>
          </div>

          {showImport && (
            <div className="glass-panel rounded-2xl p-4 space-y-3 border-cyan-500/25 animate-view-enter">
              <textarea
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                rows={4}
                placeholder='Paste exported profile JSON here...'
                className="w-full p-3 rounded-xl bg-zinc-950 border border-white/[0.08] text-[12px] font-mono text-zinc-200 focus:outline-none focus:border-cyan-500/50"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowImport(false)}
                  className="px-3 py-1.5 rounded-lg text-[12px] text-zinc-400 hover:text-zinc-200 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleImport}
                  disabled={!importText.trim()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[12px] font-semibold bg-cyan-500 hover:bg-cyan-400 text-zinc-950 cursor-pointer disabled:opacity-40"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Import</span>
                </button>
              </div>
            </div>
          )}

          {showCreate && (
            <form
              onSubmit={handleCreateProfile}
              className="glass-panel rounded-2xl p-5 space-y-4 border-emerald-500/25 animate-view-enter"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Profile name (e.g. Valorant Ranked)"
                  className="px-3 py-2 rounded-xl bg-white/[0.04] border border-white/[0.08] text-[12.5px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500/50"
                />
                <input
                  type="text"
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="Short description (optional)"
                  className="px-3 py-2 rounded-xl bg-white/[0.04] border border-white/[0.08] text-[12.5px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500/50"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  {ACCENTS.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => setNewAccent(a.id)}
                      className={`w-6 h-6 rounded-full flex items-center justify-center border transition-transform cursor-pointer ${
                        newAccent === a.id
                          ? "border-white scale-110"
                          : "border-white/10 opacity-60 hover:opacity-100"
                      }`}
                    >
                      <span className={`w-3.5 h-3.5 rounded-full ${a.dot}`} />
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowCreate(false)}
                    className="px-3 py-1.5 rounded-lg text-[12px] text-zinc-400 hover:text-zinc-200 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={!newName.trim()}
                    className="px-4 py-1.5 rounded-xl text-[12px] font-semibold bg-emerald-500 hover:bg-emerald-400 text-zinc-950 transition-colors cursor-pointer disabled:opacity-40"
                  >
                    Save Current Settings
                  </button>
                </div>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {profiles.map((prof) => {
              const isActive = prof.id === activeId;
              const accentMeta =
                ACCENTS.find((a) => a.id === prof.accent) ?? ACCENTS[0];
              const suspendCount = prof.targets.filter(
                (t) => t.enabled && t.mode === "suspend"
              ).length;
              const ecoCount = prof.targets.filter(
                (t) => t.enabled && t.mode === "ecoQos"
              ).length;

              return (
                <div
                  key={prof.id}
                  className={`glass-panel glass-panel-hover rounded-2xl p-4 flex flex-col justify-between gap-3.5 ${
                    isActive ? `${accentMeta.ring} bg-white/[0.03]` : ""
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-2.5 h-2.5 rounded-full shrink-0 ${accentMeta.dot}`}
                        />
                        <h3 className="text-[14px] font-semibold text-zinc-100 truncate">
                          {prof.name}
                        </h3>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleExportCopy(prof.id, prof.name)}
                          title="Copy profile JSON"
                          className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.06] transition-colors cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        {profiles.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleDelete(prof.id, prof.name)}
                            title="Delete profile"
                            className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-300 hover:bg-rose-500/10 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <p className="text-[12px] text-zinc-400 leading-relaxed">
                      {prof.description}
                    </p>

                    <p className="text-[11px] font-mono text-zinc-500 pt-1">
                      {suspendCount} Freeze · {ecoCount} EcoQoS
                      {prof.boostConfig.timerResolution05ms ? " · 0.5ms" : ""}
                      {prof.boostConfig.autoPowerPlan ? " · Auto Power" : ""}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleSwitch(prof.id)}
                    disabled={isActive}
                    className={`w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-xl text-[12px] font-medium transition-colors ${
                      isActive
                        ? "bg-emerald-500/12 text-emerald-300 border border-emerald-500/20 cursor-default"
                        : "bg-white/[0.05] hover:bg-white/[0.1] text-zinc-100 border border-white/[0.08] cursor-pointer"
                    }`}
                  >
                    {isActive ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>Active Profile</span>
                      </>
                    ) : (
                      <span>Use Profile</span>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
