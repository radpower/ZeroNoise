import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { TitleBar } from "./components/TitleBar";
import { Sidebar } from "./components/Sidebar";
import { DashboardView } from "./components/DashboardView";
import { QuickSearchModal } from "./components/QuickSearchModal";
import { Toast } from "./components/Toast";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { OnboardingModal } from "./components/OnboardingModal";
import { StartupIntro } from "./components/StartupIntro";
import { I18nProvider } from "./i18n";
import type { OverlaysSubTab } from "./components/OverlaysView";
import type { HookShieldSection } from "./components/HookShieldPanel";
import type { ToolSubTab } from "./components/ToolsView";

const GamesView = lazy(() =>
  import("./components/GamesView").then((m) => ({ default: m.GamesView }))
);
const FocusModeView = lazy(() =>
  import("./components/FocusModeView").then((m) => ({ default: m.FocusModeView }))
);
const OverlaysView = lazy(() =>
  import("./components/OverlaysView").then((m) => ({ default: m.OverlaysView }))
);
const RgbStudioView = lazy(() =>
  import("./components/RgbStudioView").then((m) => ({
    default: m.RgbStudioView,
  }))
);
const HookShieldPanel = lazy(() =>
  import("./components/HookShieldPanel").then((m) => ({
    default: m.HookShieldPanel,
  }))
);
const DebloatView = lazy(() =>
  import("./components/DebloatView").then((m) => ({ default: m.DebloatView }))
);
const ToolsView = lazy(() =>
  import("./components/ToolsView").then((m) => ({ default: m.ToolsView }))
);
const BenchmarkView = lazy(() =>
  import("./components/BenchmarkView").then((m) => ({ default: m.BenchmarkView }))
);
const ProfilesView = lazy(() =>
  import("./components/ProfilesView").then((m) => ({ default: m.ProfilesView }))
);
import {
  BROWSER_PREVIEW_GAMES,
  BROWSER_PREVIEW_HEALTH,
  BROWSER_PREVIEW_TWEAKS,
} from "./utils/browserPreviewFixtures";
import {
  UpdateBanner,
  type AvailableUpdateInfo,
} from "./components/UpdateBanner";
import type {
  AppEnvironmentInfo,
  AutoTriggerStatus,
  FocusModeStatus,
  FocusToggleResult,
  GameEntry,
  GameSessionRecord,
  GamingBoostStatus,
  GamingHealthSummary,
  LaunchGameResult,
  MetricsDelta,
  NavTab,
  PollingStatusPayload,
  ProfilesStateSnapshot,
  RamTrimResult,
  RecoveryReport,
  SystemSnapshot,
  ToastMessage,
} from "./types/system";

const HISTORY_LIMIT = 30;

const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export default function App() {
  const isBrowserPreview = !isTauriRuntime();

  const [activeTab, setActiveTab] = useState<NavTab>("dashboard");
  const [overlaysSubTab, setOverlaysSubTab] = useState<OverlaysSubTab>("gamebar");
  const [hookShieldSection, setHookShieldSection] =
    useState<HookShieldSection>("overlays");
  const [toolsSubTab, setToolsSubTab] = useState<ToolSubTab>("network");

  const handleNavigate = useCallback((tab: NavTab, subTab?: string) => {
    setActiveTab(tab);
    if (tab === "overlays" && (subTab === "gamebar" || subTab === "crosshair")) {
      setOverlaysSubTab(subTab);
    } else if (
      tab === "hookshield" &&
      (subTab === "overlays" ||
        subTab === "inspector" ||
        subTab === "defender" ||
        subTab === "fth_gamemode" ||
        subTab === "services")
    ) {
      setHookShieldSection(subTab);
    } else if (
      tab === "tools" &&
      (subTab === "network" ||
        subTab === "display" ||
        subTab === "storage" ||
        subTab === "startup" ||
        subTab === "security")
    ) {
      setToolsSubTab(subTab);
    }
  }, []);
  const [searchOpen, setSearchOpen] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [introDone, setIntroDone] = useState<boolean>(() => {
    if (typeof document === "undefined") return true;
    return (
      document.visibilityState === "hidden" ||
      document.documentElement.dataset.reducedMotion === "true"
    );
  });
  const onboardingCheckedRef = useRef(false);
  const [recentSessionSummary, setRecentSessionSummary] =
    useState<GameSessionRecord | null>(null);
  const [cachedGames, setCachedGames] = useState<GameEntry[]>(
    isBrowserPreview ? BROWSER_PREVIEW_GAMES : []
  );
  const [envInfo, setEnvInfo] = useState<AppEnvironmentInfo>({
    version: "2.1.1",
    isElevated: isBrowserPreview ? true : false,
    pollingActive: true,
    pollingIntervalMs: 1500,
  });
  const [polling, setPolling] = useState<PollingStatusPayload>({
    active: true,
    intervalMs: 1500,
    tickCount: isBrowserPreview ? 128 : 0,
  });
  const [metrics, setMetrics] = useState<SystemSnapshot | null>(
    isBrowserPreview
      ? {
          cpuPercent: 14.2,
          ramUsedGb: 7.8,
          ramFreeGb: 24.2,
          ramTotalGb: 32.0,
          ramPercent: 24.4,
          processCount: 168,
          cpuCores: 16,
          gpu: {
            name: "NVIDIA GeForce RTX 4070 Ti",
            usagePercent: 36,
            tempCelsius: 54,
            hotspotTempCelsius: 66,
            vramUsedGb: 3.8,
            vramTotalGb: 12.0,
          },
        }
      : null
  );
  const [cpuHistory, setCpuHistory] = useState<number[]>(
    isBrowserPreview
      ? [18, 16, 22, 19, 15, 17, 14, 16, 13, 15, 14.2, 13.8, 14.2]
      : []
  );
  const [ramHistory, setRamHistory] = useState<number[]>(
    isBrowserPreview
      ? [31, 30.8, 30.5, 29.9, 25.1, 24.8, 24.6, 24.5, 24.4, 24.4]
      : []
  );
  const [gpuHistory, setGpuHistory] = useState<number[]>(
    isBrowserPreview
      ? [28, 31, 34, 30, 38, 41, 35, 37, 36, 36]
      : []
  );
  const [health, setHealth] = useState<GamingHealthSummary | null>(
    isBrowserPreview ? BROWSER_PREVIEW_HEALTH : null
  );
  const [focusStatus, setFocusStatus] = useState<FocusModeStatus | null>(
    isBrowserPreview
      ? {
          active: true,
          suspendedPidCount: 19,
          ecoPidCount: 6,
          suspendedApps: [
            { exeName: "chrome.exe", pidCount: 14, mode: "suspend" },
            { exeName: "epicgameslauncher.exe", pidCount: 5, mode: "suspend" },
            { exeName: "discord.exe", pidCount: 4, mode: "ecoQos" },
            { exeName: "spotify.exe", pidCount: 2, mode: "ecoQos" },
          ],
          targets: [
            {
              exeName: "chrome.exe",
              label: "Google Chrome",
              category: "Browser",
              enabled: true,
              mode: "suspend",
            },
            {
              exeName: "discord.exe",
              label: "Discord",
              category: "Communication",
              enabled: true,
              mode: "ecoQos",
            },
            {
              exeName: "spotify.exe",
              label: "Spotify",
              category: "Media",
              enabled: true,
              mode: "ecoQos",
            },
            {
              exeName: "epicgameslauncher.exe",
              label: "Epic Games Launcher",
              category: "Launcher",
              enabled: true,
              mode: "suspend",
            },
          ],
        }
      : null
  );
  const [boostStatus, setBoostStatus] = useState<GamingBoostStatus | null>(
    isBrowserPreview
      ? {
          config: {
            timerResolution05ms: true,
            autoPowerPlan: true,
            autoTrimRam: true,
            pauseNoisyServices: true,
          },
          timerActive: true,
          powerPlanSwitched: true,
          pausedServices: ["WSearch", "SysMain"],
          lastTrimFreedMb: 842,
        }
      : null
  );
  const [triggerStatus, setTriggerStatus] = useState<AutoTriggerStatus | null>(
    isBrowserPreview
      ? {
          enabled: true,
          watching: true,
          activeTrigger: "cs2.exe",
          triggers: [
            { exeName: "cs2.exe", label: "Counter-Strike 2", enabled: true },
            {
              exeName: "valorant-win64-shipping.exe",
              label: "VALORANT",
              enabled: true,
            },
          ],
        }
      : null
  );
  const [profilesState, setProfilesState] =
    useState<ProfilesStateSnapshot | null>(
      isBrowserPreview
        ? {
            activeProfileId: "competitive-fps",
            identity: { username: "radpower", avatarDataUrl: null },
            preferences: {
              pollingIntervalMs: 1500,
              startWithWindows: true,
              startMinimized: true,
              overlay: {
                showCpu: true,
                showRam: true,
                showGpu: true,
                showClock: false,
                compactMode: false,
                opacity: 95,
                position: "top-center",
              },
              guard: {
                autoRamTrimEnabled: false,
                autoRamTrimMinFreeGb: 2.0,
                gpuTempAlertEnabled: true,
                gpuTempThresholdC: 83,
              },
              gamingAudioDeviceId: null,
            },
            profiles: [
              {
                id: "balanced-gaming",
                name: "Balanced Gaming",
                description:
                  "Freezes browsers & launchers while keeping Discord/Spotify on EcoQoS.",
                accent: "emerald",
                targets: [],
                boostConfig: {
                  timerResolution05ms: true,
                  autoPowerPlan: true,
                  autoTrimRam: true,
                  pauseNoisyServices: false,
                },
              },
              {
                id: "competitive-fps",
                name: "Competitive FPS",
                description:
                  "Maximum 1% low consistency with 0.5ms timer, Ultimate Power & EcoQoS voice comms.",
                accent: "cyan",
                targets: [],
                boostConfig: {
                  timerResolution05ms: true,
                  autoPowerPlan: true,
                  autoTrimRam: true,
                  pauseNoisyServices: true,
                },
              },
            ],
          }
        : null
    );
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Auto-updater state (GitHub Releases — manual + automatic live detection)
  const pendingUpdateRef = useRef<Update | null>(null);
  const checkingUpdateRef = useRef(false);
  const lastUpdateCheckRef = useRef(0);
  const lastNotifiedVersionRef = useRef<string | null>(null);
  const [availableUpdate, setAvailableUpdate] =
    useState<AvailableUpdateInfo | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [downloadingUpdate, setDownloadingUpdate] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState(0);

  const showToast = useCallback(
    (kind: "success" | "info" | "error", text: string) => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      setToast({ id: Date.now(), kind, text });
      toastTimerRef.current = window.setTimeout(() => {
        setToast(null);
      }, 4200);
    },
    []
  );

  const refreshHealth = useCallback(async () => {
    if (!isTauriRuntime()) return;
    try {
      const h = await invoke<GamingHealthSummary>("get_gaming_health_summary");
      setHealth(h);
    } catch {
      // ignore
    }
  }, []);

  const checkForAppUpdates = useCallback(
    async (silent: boolean) => {
      if (!isTauriRuntime() || checkingUpdateRef.current) return;
      checkingUpdateRef.current = true;
      lastUpdateCheckRef.current = Date.now();
      setCheckingUpdate(true);
      try {
        const update = await check();
        if (update) {
          pendingUpdateRef.current = update;
          setAvailableUpdate({
            version: update.version,
            body: update.body ?? undefined,
          });
          if (!silent || lastNotifiedVersionRef.current !== update.version) {
            lastNotifiedVersionRef.current = update.version;
            showToast(
              "info",
              `New version v${update.version} available on GitHub!`
            );
          }
        } else {
          pendingUpdateRef.current = null;
          setAvailableUpdate(null);
          if (!silent) {
            showToast("success", "ZeroNoise is already up to date.");
          }
        }
      } catch {
        if (!silent) {
          showToast(
            "error",
            "Could not check GitHub for updates right now."
          );
        }
      } finally {
        checkingUpdateRef.current = false;
        setCheckingUpdate(false);
      }
    },
    [showToast]
  );

  // Automatic GitHub release detection:
  // - Checks every 5 minutes while the window is open (0 wakeups when hidden in Tray!)
  // - Checks automatically when the window regains focus / reopens from Tray (if >= 2 min since last check)
  useEffect(() => {
    if (!isTauriRuntime() || !polling.active) return;

    const AUTO_POLL_MS = 5 * 60 * 1000;
    const FOCUS_COOLDOWN_MS = 2 * 60 * 1000;

    const onFocusOrVisible = () => {
      if (Date.now() - lastUpdateCheckRef.current >= FOCUS_COOLDOWN_MS) {
        checkForAppUpdates(true);
      }
    };

    // Check immediately when reopened from System Tray (respecting 2-min cooldown)
    onFocusOrVisible();

    const timerId = window.setInterval(() => {
      checkForAppUpdates(true);
    }, AUTO_POLL_MS);

    window.addEventListener("focus", onFocusOrVisible);
    return () => {
      window.clearInterval(timerId);
      window.removeEventListener("focus", onFocusOrVisible);
    };
  }, [polling.active, checkForAppUpdates]);

  const handleInstallUpdate = useCallback(async () => {
    const update = pendingUpdateRef.current;
    if (!update || downloadingUpdate) return;

    setDownloadingUpdate(true);
    setDownloadProgress(0);
    try {
      let totalBytes = 0;
      let downloadedBytes = 0;
      await update.downloadAndInstall((event) => {
        if (event.event === "Started") {
          totalBytes = event.data.contentLength ?? 0;
        } else if (event.event === "Progress") {
          downloadedBytes += event.data.chunkLength;
          if (totalBytes > 0) {
            setDownloadProgress(
              Math.min(Math.round((downloadedBytes / totalBytes) * 100), 100)
            );
          }
        } else if (event.event === "Finished") {
          setDownloadProgress(100);
        }
      });
      await relaunch();
    } catch {
      setDownloadingUpdate(false);
      showToast("error", "Failed to download or install update. Please retry.");
    }
  }, [downloadingUpdate, showToast]);

  const handleQuickSwitchProfile = useCallback(
    async (profileId: string) => {
      if (!isTauriRuntime()) return;
      try {
        const snap = await invoke<ProfilesStateSnapshot>("switch_profile", {
          profileId,
        });
        setProfilesState(snap);
        const chosen = snap.profiles.find((p) => p.id === profileId);
        showToast("success", `Switched to '${chosen?.name ?? profileId}'.`);
      } catch (err) {
        showToast(
          "error",
          typeof err === "string" ? err : "Failed to switch profile."
        );
      }
    },
    [showToast]
  );

  const pushHistory = useCallback(
    (cpu: number, ram: number, gpuPct?: number | null) => {
      setCpuHistory((prev) => [...prev.slice(-(HISTORY_LIMIT - 1)), cpu]);
      setRamHistory((prev) => [...prev.slice(-(HISTORY_LIMIT - 1)), ram]);
      if (gpuPct !== null && gpuPct !== undefined) {
        setGpuHistory((prev) => [...prev.slice(-(HISTORY_LIMIT - 1)), gpuPct]);
      }
    },
    []
  );

  // Keyboard shortcuts: Ctrl+K (Quick Search) and Ctrl+1..6
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey || e.shiftKey) return;
      if (e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((v) => !v);
        return;
      }
      const map: Record<string, NavTab> = {
        "1": "dashboard",
        "2": "games",
        "3": "focus",
        "4": "overlays",
        "5": "rgb",
        "6": "hookshield",
        "7": "debloat",
        "8": "tools",
        "9": "benchmark",
        "0": "profiles",
      };
      if (map[e.key]) {
        e.preventDefault();
        setActiveTab(map[e.key]);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Refresh cached games when opening Quick Search
  useEffect(() => {
    if (searchOpen && isTauriRuntime()) {
      invoke<GameEntry[]>("list_games")
        .then(setCachedGames)
        .catch(() => {});
    }
  }, [searchOpen]);

  // Refresh Gaming Health Score when returning to Dashboard
  useEffect(() => {
    if (activeTab === "dashboard" && isTauriRuntime()) {
      refreshHealth();
    }
  }, [activeTab, refreshHealth]);

  useEffect(() => {
    if (!isTauriRuntime()) return;

    let mounted = true;
    const unlisteners: Array<() => void> = [];

    const bootstrap = async () => {
      const loadCoreState = async (attempt = 0) => {
        const results = await Promise.allSettled([
          invoke<AppEnvironmentInfo>("get_app_environment"),
          invoke<PollingStatusPayload>("get_polling_status"),
          invoke<SystemSnapshot>("get_system_snapshot"),
          invoke<FocusModeStatus>("get_focus_status"),
          invoke<GamingBoostStatus>("get_gaming_boost_status"),
          invoke<AutoTriggerStatus>("get_auto_trigger_status"),
          invoke<ProfilesStateSnapshot>("get_profiles_state"),
          invoke<GamingHealthSummary>("get_gaming_health_summary"),
        ]);
        if (!mounted) return;

        const [envR, statusR, snapR, focusR, boostR, triggersR, profsR, healthR] =
          results;

        if (envR.status === "fulfilled") setEnvInfo(envR.value);
        if (statusR.status === "fulfilled") setPolling(statusR.value);
        if (snapR.status === "fulfilled") {
          setMetrics(snapR.value);
          pushHistory(
            snapR.value.cpuPercent,
            snapR.value.ramPercent,
            snapR.value.gpu?.usagePercent ?? null
          );
        }
        if (focusR.status === "fulfilled") setFocusStatus(focusR.value);
        if (boostR.status === "fulfilled") setBoostStatus(boostR.value);
        if (triggersR.status === "fulfilled") setTriggerStatus(triggersR.value);
        if (profsR.status === "fulfilled") setProfilesState(profsR.value);
        if (healthR.status === "fulfilled") setHealth(healthR.value);

        // If any core state call raced startup before Rust finished managing state, retry cleanly
        const needsRetry =
          envR.status === "rejected" || profsR.status === "rejected";
        if (needsRetry && attempt < 4) {
          window.setTimeout(() => {
            if (mounted) loadCoreState(attempt + 1);
          }, 350 * (attempt + 1));
        }
      };

      await loadCoreState(0);

      checkForAppUpdates(true);

      const register = (fn: () => void) => {
        if (!mounted) {
          fn();
          return false;
        }
        unlisteners.push(fn);
        return true;
      };

      const unlistenStatus = await listen<PollingStatusPayload>(
        "polling-status",
        (event) => {
          if (mounted) setPolling(event.payload);
        }
      );
      if (!register(unlistenStatus)) return;

      const unlistenTick = await listen<PollingStatusPayload>(
        "polling-tick",
        (event) => {
          if (mounted) setPolling(event.payload);
        }
      );
      if (!register(unlistenTick)) return;

      const unlistenDelta = await listen<MetricsDelta>(
        "metrics-delta",
        (event) => {
          if (!mounted) return;
          const delta = event.payload;
          setMetrics((prev) => {
            const next: SystemSnapshot = {
              cpuPercent: delta.cpuPercent ?? prev?.cpuPercent ?? 0,
              cpuTempCelsius:
                delta.cpuTempCelsius !== undefined
                  ? delta.cpuTempCelsius
                  : prev?.cpuTempCelsius ?? null,
              ramUsedGb: delta.ramUsedGb ?? prev?.ramUsedGb ?? 0,
              ramFreeGb: delta.ramFreeGb ?? prev?.ramFreeGb ?? 0,
              ramTotalGb: delta.ramTotalGb ?? prev?.ramTotalGb ?? 0,
              ramPercent: delta.ramPercent ?? prev?.ramPercent ?? 0,
              processCount: delta.processCount ?? prev?.processCount ?? 0,
              cpuCores: delta.cpuCores ?? prev?.cpuCores ?? 0,
              gpu: delta.gpu !== undefined ? delta.gpu : prev?.gpu ?? null,
            };
            pushHistory(
              next.cpuPercent,
              next.ramPercent,
              next.gpu?.usagePercent ?? null
            );
            return next;
          });
        }
      );
      if (!register(unlistenDelta)) return;

      const unlistenFocus = await listen<FocusModeStatus>(
        "focus-status-changed",
        (event) => {
          if (mounted) setFocusStatus(event.payload);
        }
      );
      if (!register(unlistenFocus)) return;

      const unlistenBoost = await listen<GamingBoostStatus>(
        "gaming-boost-status",
        (event) => {
          if (mounted) setBoostStatus(event.payload);
        }
      );
      if (!register(unlistenBoost)) return;

      const unlistenProfiles = await listen<ProfilesStateSnapshot>(
        "profiles-changed",
        (event) => {
          if (mounted) setProfilesState(event.payload);
        }
      );
      if (!register(unlistenProfiles)) return;

      const unlistenTriggers = await listen<AutoTriggerStatus>(
        "auto-trigger-status",
        (event) => {
          if (!mounted) return;
          setTriggerStatus((prev) => {
            const next = event.payload;
            if (!prev?.activeTrigger && next.activeTrigger) {
              showToast(
                "info",
                `Auto-Trigger: Focus Mode & Gaming Boost enabled by ${next.activeTrigger}.`
              );
            } else if (prev?.activeTrigger && !next.activeTrigger) {
              showToast(
                "success",
                `Auto-Trigger: ${prev.activeTrigger} exited — processes & boosts restored.`
              );
            }
            return next;
          });
        }
      );
      if (!register(unlistenTriggers)) return;

      const unlistenSession = await listen<GameSessionRecord>(
        "game-session-ended",
        (event) => {
          if (!mounted) return;
          setRecentSessionSummary(event.payload);
        }
      );
      register(unlistenSession);
    };

    bootstrap();

    return () => {
      mounted = false;
      unlisteners.forEach((fn) => fn());
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, [pushHistory, showToast]);

  const handleRamTrimmed = useCallback(
    (result: RamTrimResult) => {
      setMetrics((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          ramUsedGb: result.ramUsedGbAfter,
          ramFreeGb: result.ramFreeGbAfter,
          ramPercent: result.ramPercentAfter,
        };
      });
      showToast(
        "success",
        `RAM trimmed: freed ${result.freedMb.toFixed(0)} MB across ${
          result.trimmedProcesses
        } processes.`
      );
    },
    [showToast]
  );

  const handleQuickToggleFocus = useCallback(async () => {
    if (!isTauriRuntime()) return;
    try {
      const res = await invoke<FocusToggleResult>("toggle_focus_mode", {
        enable: !focusStatus?.active,
      });
      setFocusStatus(res.status);
      showToast("success", res.message);
    } catch (err) {
      showToast("error", typeof err === "string" ? err : "Failed to toggle Focus Mode.");
    }
  }, [focusStatus?.active, showToast]);

  const handleQuickTrimRam = useCallback(async () => {
    if (!isTauriRuntime()) return;
    try {
      const res = await invoke<RamTrimResult>("trim_standby_ram");
      handleRamTrimmed(res);
    } catch (err) {
      showToast("error", typeof err === "string" ? err : "Failed to trim RAM.");
    }
  }, [handleRamTrimmed, showToast]);

  const handleQuickToggleOverlay = useCallback(async () => {
    if (!isTauriRuntime()) return;
    await invoke("toggle_mini_overlay");
  }, []);

  // Apply customizable OLED Accent Theme & Reduced Motion live to the root element
  useEffect(() => {
    const theme = profilesState?.preferences.accentTheme ?? "emerald";
    if (theme === "emerald") {
      delete document.documentElement.dataset.theme;
    } else {
      document.documentElement.dataset.theme = theme;
    }
    if (profilesState?.preferences.reducedMotion) {
      document.documentElement.dataset.reducedMotion = "true";
    } else {
      delete document.documentElement.dataset.reducedMotion;
    }
  }, [
    profilesState?.preferences.accentTheme,
    profilesState?.preferences.reducedMotion,
  ]);

  const handleTogglePrivacyMode = useCallback(async () => {
    if (!profilesState || !isTauriRuntime()) return;
    const nextPrivacy = !profilesState.preferences.privacyMode;
    try {
      const snap = await invoke<ProfilesStateSnapshot>("update_app_preferences", {
        preferences: {
          ...profilesState.preferences,
          privacyMode: nextPrivacy,
        },
      });
      setProfilesState(snap);
      showToast(
        "info",
        nextPrivacy
          ? "Stream / Privacy Mode enabled — sensitive IDs & IPs hidden."
          : "Stream / Privacy Mode disabled."
      );
    } catch {
      // ignore
    }
  }, [profilesState, showToast]);

  const spotlightRafRef = useRef<number | null>(null);
  const spotlightPendingRef = useRef<{
    target: HTMLElement;
    clientX: number;
    clientY: number;
  } | null>(null);

  useEffect(() => {
    return () => {
      if (spotlightRafRef.current !== null) {
        cancelAnimationFrame(spotlightRafRef.current);
      }
    };
  }, []);

  // rAF-throttled cursor spotlight tracking on .glass-panel cards (1 update/frame max, 0% CPU when idle)
  const handleSpotlightMove = useCallback(
    (e: React.MouseEvent<HTMLElement>) => {
      if (profilesState?.preferences.reducedMotion) return;
      const target = (e.target as HTMLElement | null)?.closest?.(
        ".glass-panel"
      ) as HTMLElement | null;
      if (!target) return;
      spotlightPendingRef.current = {
        target,
        clientX: e.clientX,
        clientY: e.clientY,
      };
      if (spotlightRafRef.current !== null) return;
      spotlightRafRef.current = requestAnimationFrame(() => {
        spotlightRafRef.current = null;
        const pending = spotlightPendingRef.current;
        if (!pending) return;
        const rect = pending.target.getBoundingClientRect();
        pending.target.style.setProperty(
          "--mx",
          `${pending.clientX - rect.left}px`
        );
        pending.target.style.setProperty(
          "--my",
          `${pending.clientY - rect.top}px`
        );
      });
    },
    [profilesState?.preferences.reducedMotion]
  );

  const handleQuickLaunchGame = useCallback(
    async (gameId: string) => {
      if (!isTauriRuntime()) return;
      try {
        const res = await invoke<LaunchGameResult>("launch_game_with_zeronoise", {
          gameId,
        });
        setFocusStatus(res.focusStatus);
        setBoostStatus(res.boostStatus);
        showToast("success", res.message);
      } catch (err) {
        showToast("error", typeof err === "string" ? err : "Failed to launch game.");
      }
    },
    [showToast]
  );

  const handleQuickRestartExplorer = useCallback(async () => {
    if (!isTauriRuntime()) return;
    try {
      const msg = await invoke<string>("restart_windows_explorer");
      showToast("success", msg);
    } catch (err) {
      showToast("error", typeof err === "string" ? err : "Failed to restart Explorer.");
    }
  }, [showToast]);

  // Check crash recovery report once on startup
  useEffect(() => {
    if (!isTauriRuntime()) return;
    invoke<RecoveryReport | null>("get_last_recovery_report")
      .then((report) => {
        if (report?.recovered && report.summary) {
          showToast("info", report.summary);
        }
      })
      .catch(() => {});
  }, [showToast]);

  // Auto-open quick setup onboarding on first launch in native Tauri runtime
  useEffect(() => {
    if (!isTauriRuntime() || !profilesState || onboardingCheckedRef.current) return;
    onboardingCheckedRef.current = true;
    if (profilesState.preferences.onboardingCompleted === false) {
      setOnboardingOpen(true);
    }
  }, [profilesState]);

  return (
    <I18nProvider language={profilesState?.preferences.language}>
    <div className="h-screen w-screen flex flex-col bg-[#09090B] text-zinc-100 overflow-hidden border border-white/[0.06]">
      {/* Custom Frameless Title Bar with Quick Search & User Profile */}
      <TitleBar
        version={envInfo.version}
        isElevated={envInfo.isElevated}
        focusActive={Boolean(focusStatus?.active)}
        privacyMode={Boolean(profilesState?.preferences.privacyMode)}
        identity={
          profilesState?.identity ?? { username: "Player", avatarDataUrl: null }
        }
        profiles={profilesState?.profiles ?? []}
        activeProfileId={profilesState?.activeProfileId ?? ""}
        onQuickSwitchProfile={handleQuickSwitchProfile}
        onTogglePrivacyMode={handleTogglePrivacyMode}
        onNavigate={setActiveTab}
        onOpenSearch={() => setSearchOpen(true)}
      />

      {/* Recent Game Session Summary Banner */}
      {recentSessionSummary && (
        <div className="relative z-20 px-4 py-2 bg-[#141418] border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-3 text-[12px] animate-view-enter">
          <div className="flex flex-wrap items-center gap-2.5 text-zinc-300">
            <span className="text-[10.5px] font-mono uppercase tracking-wider text-zinc-500">
              Session
            </span>
            <strong className="font-medium text-zinc-100">
              {recentSessionSummary.gameName}
            </strong>
            <span className="text-zinc-600">·</span>
            <span className="font-mono tabular-nums text-zinc-300">
              {Math.max(1, Math.round(recentSessionSummary.durationSecs / 60))}m
            </span>
            {recentSessionSummary.peakGpuTemp !== null && (
              <>
                <span className="text-zinc-600">·</span>
                <span className="font-mono tabular-nums text-zinc-300">
                  Peak GPU {recentSessionSummary.peakGpuTemp}°C
                </span>
              </>
            )}
            {recentSessionSummary.peakRamPercent !== null && (
              <>
                <span className="text-zinc-600">·</span>
                <span className="font-mono tabular-nums text-zinc-300">
                  Peak RAM {recentSessionSummary.peakRamPercent.toFixed(0)}%
                </span>
              </>
            )}
            {recentSessionSummary.restoredResolution && (
              <>
                <span className="text-zinc-600">·</span>
                <span className="font-mono text-zinc-400">
                  Restored {recentSessionSummary.restoredResolution}
                </span>
              </>
            )}
            {recentSessionSummary.healthTip && (
              <>
                <span className="text-zinc-600">·</span>
                <span className="text-amber-300/90 text-[11.5px]">
                  {recentSessionSummary.healthTip}
                </span>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={() => setRecentSessionSummary(null)}
            className="text-zinc-400 hover:text-zinc-100 text-[11px] px-2 py-0.5 rounded hover:bg-white/[0.06] transition-colors cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}
      <UpdateBanner
        update={availableUpdate}
        downloading={downloadingUpdate}
        progressPercent={downloadProgress}
        onInstall={handleInstallUpdate}
        onDismiss={() => setAvailableUpdate(null)}
      />

      {/* Main App Shell */}
      <div className="relative z-10 flex-1 flex min-h-0">
        <Sidebar
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          focusActive={Boolean(focusStatus?.active)}
          checkingUpdate={checkingUpdate}
          availableUpdateVersion={availableUpdate?.version ?? null}
          onCheckUpdates={() => checkForAppUpdates(false)}
        />

        <main
          onMouseMove={handleSpotlightMove}
          className="flex-1 overflow-y-auto px-7 py-6"
        >
          <ErrorBoundary key={activeTab} scope={activeTab}>
          <Suspense
            fallback={
              <div className="max-w-4xl mx-auto py-16 text-center text-[13px] text-zinc-500">
                Loading view...
              </div>
            }
          >
          {activeTab === "dashboard" && (
            <DashboardView
              metrics={metrics}
              cpuHistory={cpuHistory}
              ramHistory={ramHistory}
              gpuHistory={gpuHistory}
              polling={polling}
              envInfo={envInfo}
              focusStatus={focusStatus}
              triggerStatus={triggerStatus}
              health={health}
              onRefreshHealth={refreshHealth}
              onRamTrimmed={handleRamTrimmed}
              onNavigate={handleNavigate}
              onNotify={showToast}
            />
          )}

          {activeTab === "games" && (
            <GamesView
              profiles={profilesState?.profiles ?? []}
              activeTrigger={triggerStatus?.activeTrigger ?? null}
              previewGames={
                isBrowserPreview ? BROWSER_PREVIEW_GAMES : undefined
              }
              onLaunched={(focus, boost, msg) => {
                setFocusStatus(focus);
                setBoostStatus(boost);
                showToast("success", msg);
              }}
              onNotify={showToast}
            />
          )}

          {activeTab === "focus" && (
            <FocusModeView
              status={focusStatus}
              boostStatus={boostStatus}
              triggerStatus={triggerStatus}
              onStatusChange={setFocusStatus}
              onBoostStatusChange={setBoostStatus}
              onTriggerStatusChange={setTriggerStatus}
              onNotify={showToast}
            />
          )}

          {activeTab === "overlays" && (
            <OverlaysView
              profilesState={profilesState}
              initialSubTab={overlaysSubTab}
              onStateChange={setProfilesState}
              onNotify={showToast}
            />
          )}

          {activeTab === "rgb" && (
            <RgbStudioView
              accentTheme={profilesState?.preferences.accentTheme}
              onNotify={showToast}
            />
          )}

          {activeTab === "hookshield" && (
            <HookShieldPanel
              isElevated={envInfo.isElevated}
              initialSection={hookShieldSection}
              onNotify={showToast}
            />
          )}

          {activeTab === "debloat" && (
            <DebloatView
              isElevated={envInfo.isElevated}
              previewTweaks={
                isBrowserPreview ? BROWSER_PREVIEW_TWEAKS : undefined
              }
            />
          )}

          {activeTab === "tools" && (
            <ToolsView
              isElevated={envInfo.isElevated}
              preferences={profilesState?.preferences}
              initialSubTab={toolsSubTab}
              onProfilesStateChange={setProfilesState}
              previewMode={isBrowserPreview}
              onNotify={showToast}
            />
          )}

          {activeTab === "benchmark" && (
            <BenchmarkView
              metrics={metrics}
              focusActive={Boolean(focusStatus?.active)}
              onNotify={showToast}
            />
          )}

          {activeTab === "profiles" && (
            <ProfilesView
              profilesState={profilesState}
              onStateChange={setProfilesState}
              onOpenOnboarding={() => setOnboardingOpen(true)}
              onNotify={showToast}
            />
          )}
          </Suspense>
          </ErrorBoundary>
        </main>
      </div>

      <OnboardingModal
        open={onboardingOpen}
        profilesState={profilesState}
        autoTriggerEnabled={Boolean(triggerStatus?.enabled)}
        onProfilesChange={setProfilesState}
        onAutoTriggerChange={setTriggerStatus}
        onGamesScanned={(res) => setCachedGames(res.games)}
        onFinish={() => setOnboardingOpen(false)}
        onNotify={showToast}
      />

      <QuickSearchModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        games={cachedGames}
        profiles={profilesState?.profiles ?? []}
        activeProfileId={profilesState?.activeProfileId ?? ""}
        focusActive={Boolean(focusStatus?.active)}
        onNavigate={handleNavigate}
        onToggleFocus={handleQuickToggleFocus}
        onTrimRam={handleQuickTrimRam}
        onToggleOverlay={handleQuickToggleOverlay}
        onSwitchProfile={handleQuickSwitchProfile}
        onLaunchGame={handleQuickLaunchGame}
        onRestartExplorer={handleQuickRestartExplorer}
      />

      <Toast toast={toast} onDismiss={() => setToast(null)} />
      {!introDone && <StartupIntro onFinish={() => setIntroDone(true)} />}
    </div>
    </I18nProvider>
  );
}
