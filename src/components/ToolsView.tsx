import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  Activity,
  AlertTriangle,
  Archive,
  Check,
  CheckCircle2,
  Clock,
  FolderOpen,
  FolderPlus,
  Globe,
  HardDrive,
  Headphones,
  HeartPulse,
  Loader2,
  Monitor,
  Play,
  Power,
  Radio,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  ShieldCheck,
  Sliders,
  Sparkles,
  Square,
  Thermometer,
  Trash2,
  Volume2,
  VolumeX,
  Wifi,
} from "lucide-react";
import { OoklaSpeedtestCard } from "./OoklaSpeedtestCard";
import { AimReflexPanel } from "./AimReflexPanel";
import { BandwidthHogsCard } from "./BandwidthHogsCard";
import { BufferbloatCard } from "./BufferbloatCard";
import { ConnectedDevicesCard } from "./ConnectedDevicesCard";
import { WirelessBatteryCard } from "./WirelessBatteryCard";
import { InputTestersPanel } from "./InputTestersPanel";
import { MonitorTestModal } from "./MonitorTestModal";
import { MousePollingTester } from "./MousePollingTester";
import { PowerPlanCard } from "./PowerPlanCard";
import {
  ClipsAndBigFilesCard,
  GpuDriverAndConfigAuditorSection,
  NicAndRouteToolsSection,
  UsbPowerGuardCard,
} from "./ProGamingToolsPanel";
import { SecurityReadinessPanel } from "./SecurityReadinessPanel";
import { Sparkline } from "./Sparkline";
import { WingetUpdaterCard } from "./WingetUpdaterCard";
import type {
  AppPreferences,
  AudioDeviceInfo,
  AudioSessionInfo,
  CleanCategoryInfo,
  CleanExecutionResult,
  ConfigBackupsOverview,
  RestoreBackupResult,
  DiskDriveInfo,
  DisplayMonitorInfo,
  DnsBenchmarkItem,
  GameServerPingItem,
  PhysicalDiskHealth,
  PingMonitorTick,
  ProfilesStateSnapshot,
  StartupAppEntry,
} from "../types/system";

export type ToolSubTab = "network" | "display" | "storage" | "startup" | "security";

interface ToolsViewProps {
  isElevated: boolean;
  preferences?: AppPreferences;
  initialSubTab?: ToolSubTab;
  onProfilesStateChange?: (snap: ProfilesStateSnapshot) => void;
  previewMode?: boolean;
  onNotify: (kind: "success" | "info" | "error", text: string) => void;
}

const TOOL_DIRECTORY: {
  id: string;
  label: string;
  keywords: string;
  tab: ToolSubTab;
  group?: string;
}[] = [
  { id: "speedtest", label: "Internet Speedtest", keywords: "speedtest ookla download upload", tab: "network", group: "speed" },
  { id: "bufferbloat", label: "Bufferbloat Grade", keywords: "bufferbloat latency load jitter", tab: "network", group: "speed" },
  { id: "packetloss", label: "Packet Loss & Ping Monitor", keywords: "packet loss ping live monitor", tab: "network", group: "speed" },
  { id: "dns", label: "Gaming DNS Switcher", keywords: "dns cloudflare google flush dhcp", tab: "network", group: "dns_nic" },
  { id: "nic", label: "NIC Gaming Tweaks & Route Tracer", keywords: "nic eee interrupt route tracer mtr", tab: "network", group: "dns_nic" },
  { id: "hogs", label: "Disk & Network Bandwidth Hogs", keywords: "bandwidth hogs disk network process", tab: "network", group: "dns_nic" },
  { id: "hz", label: "Display Refresh Rate (Hz) & Monitor Test", keywords: "hz refresh rate monitor dead pixel ufo", tab: "display", group: "av" },
  { id: "wireless_battery", label: "Wireless Device Battery Taskbar Indicator", keywords: "battery wireless bluetooth headset mouse keyboard controller xbox dualsense logitech tray taskbar bateria", tab: "display", group: "av" },
  { id: "audio", label: "Audio Switcher & Per-App Volume Mixer", keywords: "audio headset speaker volume mixer mute", tab: "display", group: "av" },
  { id: "input", label: "Mouse Polling Hz, Double-Click & Keyboard NKRO", keywords: "mouse polling hz keyboard nkro double click chatter", tab: "display", group: "peripherals" },
  { id: "aim", label: "Sensitivity Converter & Reflex Test", keywords: "sensitivity edpi cm360 reflex reaction aim", tab: "display", group: "peripherals" },
  { id: "gpu", label: "GPU Driver Freshness & Config FPS Auditor", keywords: "gpu driver nvidia amd config auditor vsync", tab: "display", group: "gpu_cfg" },
  { id: "smart", label: "S.M.A.R.T. Disk Health & SSD TRIM", keywords: "smart ssd nvme lifespan trim disk health", tab: "storage" },
  { id: "cleaner", label: "Temp, Shader & Clips Cleaner", keywords: "clean temp shader cache clips shadowplay big files", tab: "storage" },
  { id: "power", label: "Windows Power Plans & USB Power Guard", keywords: "power plan ultimate usb selective suspend wireless", tab: "startup", group: "power" },
  { id: "winget", label: "Apps & Gaming Runtimes Updater (Winget)", keywords: "winget update apps runtimes", tab: "startup", group: "power" },
  { id: "backups", label: "Game Config ZIP Backups & Startup Apps", keywords: "backup config zip startup apps boot", tab: "startup", group: "startup" },
  { id: "security", label: "Anti-Cheat Readiness, HWID & Crash Logs", keywords: "tpm secure boot hvci vanguard faceit hwid bsod crash tdr", tab: "security" },
];

const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

const MONITOR_TARGETS = [
  { id: "cloudflare", label: "Cloudflare (1.1.1.1)" },
  { id: "steam", label: "Steam / CS2" },
  { id: "riot", label: "Riot / VALORANT" },
  { id: "epic", label: "Epic / Fortnite" },
  { id: "discord", label: "Discord Voice" },
];

export function ToolsView({
  isElevated,
  preferences,
  initialSubTab = "network",
  onProfilesStateChange,
  previewMode,
  onNotify,
}: ToolsViewProps) {
  const [subTab, setSubTab] = useState<ToolSubTab>(initialSubTab);
  const [toolSearch, setToolSearch] = useState("");
  const [netGroup, setNetGroup] = useState<"speed" | "dns_nic">("speed");
  const [displayGroup, setDisplayGroup] = useState<"av" | "peripherals" | "gpu_cfg">("av");
  const [startupGroup, setStartupGroup] = useState<"power" | "startup">("power");

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  // Network state
  const [dnsList, setDnsList] = useState<DnsBenchmarkItem[]>([]);
  const [benchmarkingDns, setBenchmarkingDns] = useState(false);
  const [applyingDnsId, setApplyingDnsId] = useState<string | null>(null);
  const [flushingDns, setFlushingDns] = useState(false);
  const [gamePings, setGamePings] = useState<GameServerPingItem[]>([]);
  const [pingingServers, setPingingServers] = useState(false);

  // Continuous Packet Loss & Ping Monitor state
  const [monitorTarget, setMonitorTarget] = useState("cloudflare");
  const [monitorRunning, setMonitorRunning] = useState(false);
  const [monitorTick, setMonitorTick] = useState<PingMonitorTick | null>(null);
  const [monitorHistory, setMonitorHistory] = useState<number[]>([]);

  // Display, Audio Switcher & Per-App Volume Mixer state
  const [displays, setDisplays] = useState<DisplayMonitorInfo[]>([]);
  const [monitorTestOpen, setMonitorTestOpen] = useState(false);
  const [loadingDisplays, setLoadingDisplays] = useState(false);
  const [busyDisplay, setBusyDisplay] = useState<string | null>(null);
  const [audioDevices, setAudioDevices] = useState<AudioDeviceInfo[]>([]);
  const [audioSessions, setAudioSessions] = useState<AudioSessionInfo[]>([]);
  const [loadingAudio, setLoadingAudio] = useState(false);
  const [busyAudioId, setBusyAudioId] = useState<string | null>(null);

  // Storage, S.M.A.R.T. Lifespan & Cleaner state
  const [physicalDisks, setPhysicalDisks] = useState<PhysicalDiskHealth[]>([]);
  const [drives, setDrives] = useState<DiskDriveInfo[]>([]);
  const [trimmingDrive, setTrimmingDrive] = useState<string | null>(null);
  const [cleanCategories, setCleanCategories] = useState<CleanCategoryInfo[]>([]);
  const [selectedCleanIds, setSelectedCleanIds] = useState<string[]>([
    "user_temp",
    "windows_temp",
    "dx_shader_cache",
    "nvidia_cache",
    "amd_cache",
    "discord_cache",
    "steam_html_cache",
    "epic_webcache",
    "crash_dumps",
    "delivery_opt_cache",
  ]);
  const [scanningJunk, setScanningJunk] = useState(false);
  const [cleaningJunk, setCleaningJunk] = useState(false);
  const [lastCleanResult, setLastCleanResult] =
    useState<CleanExecutionResult | null>(null);

  // Startup & Game Config Backups state
  const [startupApps, setStartupApps] = useState<StartupAppEntry[]>([]);
  const [startupQuery, setStartupQuery] = useState("");
  const [loadingStartup, setLoadingStartup] = useState(false);
  const [busyStartupId, setBusyStartupId] = useState<string | null>(null);
  const [backups, setBackups] = useState<ConfigBackupsOverview | null>(null);
  const [backingUpId, setBackingUpId] = useState<string | null>(null);

  // Live Packet Loss listener
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let active = true;
    let unlisten: (() => void) | null = null;

    listen<PingMonitorTick>("ping-monitor-tick", (event) => {
      if (!active) return;
      const t = event.payload;
      setMonitorTick(t);
      setMonitorRunning(t.active);
      setMonitorHistory((prev) => [
        ...prev.slice(-49),
        t.pingMs !== null ? t.pingMs : 0,
      ]);
    }).then((fn) => {
      if (active) unlisten = fn;
      else fn();
    });

    return () => {
      active = false;
      if (unlisten) unlisten();
      invoke("stop_ping_monitor").catch(() => {});
    };
  }, []);

  const handleTogglePingMonitor = async () => {
    if (!isTauriRuntime()) return;
    if (monitorRunning) {
      await invoke("stop_ping_monitor");
      setMonitorRunning(false);
    } else {
      setMonitorHistory([]);
      setMonitorTick(null);
      setMonitorRunning(true);
      await invoke("start_ping_monitor", {
        targetId: monitorTarget,
        durationSecs: 30,
      });
    }
  };

  // Network handlers
  const handleBenchmarkDns = useCallback(async () => {
    if (!isTauriRuntime() || benchmarkingDns) return;
    setBenchmarkingDns(true);
    try {
      const items = await invoke<DnsBenchmarkItem[]>("benchmark_dns_servers");
      setDnsList(items);
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Could not benchmark DNS servers."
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
        typeof err === "string" ? err : "Could not ping game servers."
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
      onNotify("error", typeof err === "string" ? err : "Failed to apply DNS.");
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
      onNotify("error", typeof err === "string" ? err : "Failed to flush DNS.");
    } finally {
      setFlushingDns(false);
    }
  };

  // Display, Audio Switcher & App Volume Mixer handlers
  const handleLoadDisplayAudio = useCallback(async () => {
    if (!isTauriRuntime()) return;
    setLoadingDisplays(true);
    setLoadingAudio(true);
    try {
      const [mons, devs, sessions] = await Promise.all([
        invoke<DisplayMonitorInfo[]>("list_displays"),
        invoke<AudioDeviceInfo[]>("list_audio_devices"),
        invoke<AudioSessionInfo[]>("list_audio_sessions"),
      ]);
      setDisplays(mons);
      setAudioDevices(devs);
      setAudioSessions(sessions);
    } catch {
      // ignore
    } finally {
      setLoadingDisplays(false);
      setLoadingAudio(false);
    }
  }, []);

  const handleSetHz = async (deviceName: string, targetHz: number) => {
    if (!isTauriRuntime() || busyDisplay) return;
    setBusyDisplay(deviceName);
    try {
      const updated = await invoke<DisplayMonitorInfo[]>(
        "set_display_refresh_rate",
        { deviceName, targetHz }
      );
      setDisplays(updated);
      onNotify("success", `Monitor refresh rate set to ${targetHz} Hz.`);
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Could not change refresh rate."
      );
    } finally {
      setBusyDisplay(null);
    }
  };

  const handleSelectAudio = async (device: AudioDeviceInfo) => {
    if (!isTauriRuntime() || busyAudioId || device.isDefault) return;
    setBusyAudioId(device.id);
    try {
      const updated = await invoke<AudioDeviceInfo[]>(
        "set_default_audio_device",
        { deviceId: device.id }
      );
      setAudioDevices(updated);
      const sessions = await invoke<AudioSessionInfo[]>("list_audio_sessions");
      setAudioSessions(sessions);
      onNotify("success", `Audio switched to ${device.name}.`);
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Failed to switch audio output."
      );
    } finally {
      setBusyAudioId(null);
    }
  };

  const handleSetFocusAudioDevice = async (deviceId: string) => {
    if (!isTauriRuntime() || !preferences || !onProfilesStateChange) return;
    try {
      const snap = await invoke<ProfilesStateSnapshot>(
        "update_app_preferences",
        {
          preferences: {
            ...preferences,
            gamingAudioDeviceId: deviceId === "" ? null : deviceId,
          },
        }
      );
      onProfilesStateChange(snap);
      onNotify(
        "success",
        deviceId
          ? "Focus Mode will auto-switch to this audio device."
          : "Auto audio switching disabled."
      );
    } catch (err) {
      onNotify("error", typeof err === "string" ? err : "Failed to save rule.");
    }
  };

  const handleSessionVolume = async (pid: number, volumePercent: number) => {
    setAudioSessions((prev) =>
      prev.map((s) => (s.pid === pid ? { ...s, volumePercent } : s))
    );
    if (!isTauriRuntime()) return;
    try {
      await invoke("update_audio_session", {
        pid,
        volumePercent,
        muted: null,
      });
    } catch {
      // ignore
    }
  };

  const handleSessionMute = async (pid: number, nextMuted: boolean) => {
    setAudioSessions((prev) =>
      prev.map((s) => (s.pid === pid ? { ...s, muted: nextMuted } : s))
    );
    if (!isTauriRuntime()) return;
    try {
      const updated = await invoke<AudioSessionInfo[]>("update_audio_session", {
        pid,
        volumePercent: null,
        muted: nextMuted,
      });
      setAudioSessions(updated);
    } catch {
      // ignore
    }
  };

  // Storage, S.M.A.R.T. Lifespan & Cleaner handlers
  const handleScanStorageAndJunk = useCallback(async () => {
    if (!isTauriRuntime() || scanningJunk) return;
    setScanningJunk(true);
    try {
      const [physList, diskList, cats] = await Promise.all([
        invoke<PhysicalDiskHealth[]>("list_physical_disk_health"),
        invoke<DiskDriveInfo[]>("list_storage_drives"),
        invoke<CleanCategoryInfo[]>("scan_cleanable_junk"),
      ]);
      setPhysicalDisks(physList);
      setDrives(diskList);
      setCleanCategories(cats);
      setSelectedCleanIds(
        cats.filter((c) => c.available && c.sizeMb > 0).map((c) => c.id)
      );
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Could not scan storage and junk folders."
      );
    } finally {
      setScanningJunk(false);
    }
  }, [scanningJunk, onNotify]);

  const handleTrimSsd = async (mountPoint: string) => {
    if (!isTauriRuntime() || trimmingDrive) return;
    setTrimmingDrive(mountPoint);
    try {
      const msg = await invoke<string>("run_ssd_retrim", {
        driveLetter: mountPoint,
      });
      onNotify("success", msg);
    } catch (err) {
      onNotify("error", typeof err === "string" ? err : "SSD TRIM failed.");
    } finally {
      setTrimmingDrive(null);
    }
  };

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
      const diskList = await invoke<DiskDriveInfo[]>("list_storage_drives");
      setDrives(diskList);
      onNotify("success", res.message);
    } catch (err) {
      onNotify("error", typeof err === "string" ? err : "Safe cleanup failed.");
    } finally {
      setCleaningJunk(false);
    }
  };

  const toggleCleanCategory = (id: string) => {
    setSelectedCleanIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  // Startup & Config Backups handlers
  const handleLoadStartupAndBackups = useCallback(async () => {
    if (!isTauriRuntime()) return;
    setLoadingStartup(true);
    try {
      const [list, bkp] = await Promise.all([
        invoke<StartupAppEntry[]>("list_startup_apps"),
        invoke<ConfigBackupsOverview>("list_config_backups"),
      ]);
      setStartupApps(list);
      setBackups(bkp);
    } finally {
      setLoadingStartup(false);
    }
  }, []);

  const handleToggleStartup = async (app: StartupAppEntry) => {
    if (!isTauriRuntime() || busyStartupId || app.isProtected) return;
    setBusyStartupId(app.id);
    try {
      const updated = await invoke<StartupAppEntry[]>(
        "set_startup_app_enabled",
        { scope: app.scope, name: app.name, enable: !app.enabled }
      );
      setStartupApps(updated);
      onNotify(
        "success",
        `${app.name} ${!app.enabled ? "enabled" : "disabled"} at startup.`
      );
    } catch (err) {
      onNotify("error", typeof err === "string" ? err : "Failed to update startup item.");
    } finally {
      setBusyStartupId(null);
    }
  };

  const handleCreateConfigBackup = async (targetId: string, name: string) => {
    if (!isTauriRuntime() || backingUpId) return;
    setBackingUpId(targetId);
    try {
      const updated = await invoke<ConfigBackupsOverview>(
        "create_config_backup",
        { targetId }
      );
      setBackups(updated);
      onNotify("success", `Backup ZIP created for ${name}!`);
    } catch (err) {
      onNotify("error", typeof err === "string" ? err : "Backup failed.");
    } finally {
      setBackingUpId(null);
    }
  };

  const handleAddBackupFolder = async () => {
    if (!isTauriRuntime()) return;
    try {
      const updated = await invoke<ConfigBackupsOverview | null>(
        "add_custom_backup_folder"
      );
      if (updated) {
        setBackups(updated);
        onNotify("success", "Custom config folder added.");
      }
    } catch (err) {
      onNotify("error", typeof err === "string" ? err : "Could not add folder.");
    }
  };

  const [restoringArchive, setRestoringArchive] = useState<string | null>(null);

  const handleRestoreArchive = async (fileName: string) => {
    if (!isTauriRuntime() || restoringArchive) return;
    const confirmed = window.confirm(
      `Restore '${fileName}'?\n\nZeroNoise will automatically create a pre-restore safety snapshot of your current config folder first.`
    );
    if (!confirmed) return;
    setRestoringArchive(fileName);
    try {
      const res = await invoke<RestoreBackupResult>("restore_config_backup", {
        fileName,
      });
      setBackups(res.overview);
      onNotify(
        "success",
        res.safetyBackupFile
          ? `Restored to ${res.restoredTo} (safety snapshot: ${res.safetyBackupFile}).`
          : `Restored backup to ${res.restoredTo}.`
      );
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Failed to restore backup archive."
      );
    } finally {
      setRestoringArchive(null);
    }
  };

  const handleDeleteArchive = async (fileName: string) => {
    if (!isTauriRuntime()) return;
    try {
      const updated = await invoke<ConfigBackupsOverview>(
        "delete_backup_archive",
        { fileName }
      );
      setBackups(updated);
      onNotify("info", `Deleted ${fileName}.`);
    } catch {
      // ignore
    }
  };

  const loadedTabsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!isTauriRuntime()) return;
    if (loadedTabsRef.current.has(subTab)) return;
    loadedTabsRef.current.add(subTab);

    if (subTab === "network") {
      handleBenchmarkDns();
      handlePingGameServers();
    } else if (subTab === "display") {
      handleLoadDisplayAudio();
    } else if (subTab === "storage") {
      handleScanStorageAndJunk();
    } else if (subTab === "startup") {
      handleLoadStartupAndBackups();
    }
  }, [
    subTab,
    handleBenchmarkDns,
    handlePingGameServers,
    handleLoadDisplayAudio,
    handleScanStorageAndJunk,
    handleLoadStartupAndBackups,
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
            Speedtest, packet loss, Display Hz, Audio mixer, Mouse Hz, S.M.A.R.T.
            SSD health &amp; backups.
          </p>
        </div>

        <div className="inline-flex flex-wrap items-center p-1 rounded-xl bg-white/[0.03] border border-white/[0.06]">
          {(
            [
              { id: "network", label: "Network", icon: Wifi },
              { id: "display", label: "Audio & Display", icon: Monitor },
              { id: "storage", label: "Storage", icon: HardDrive },
              { id: "startup", label: "Power & Apps", icon: Power },
              { id: "security", label: "Security & HWID", icon: ShieldCheck },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium transition-colors cursor-pointer ${
                  subTab === tab.id
                    ? "bg-white/[0.09] text-zinc-100"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Quick Tool Finder Bar */}
      <div className="relative">
        <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={toolSearch}
          onChange={(e) => setToolSearch(e.target.value)}
          placeholder="Quick jump to any tool (e.g. DNS, Mixer, NKRO, S.M.A.R.T., Winget, BSOD, USB)..."
          className="w-full pl-9 pr-3 py-2 rounded-xl bg-white/[0.025] border border-white/[0.07] text-[12.5px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500/45"
        />
        {toolSearch.trim().length > 0 && (
          <div className="mt-1.5 rounded-xl bg-[#0D0D11] border border-white/[0.1] p-1.5 flex flex-wrap gap-1.5">
            {TOOL_DIRECTORY.filter((item) => {
              const q = toolSearch.trim().toLowerCase();
              return (
                item.label.toLowerCase().includes(q) ||
                item.keywords.includes(q)
              );
            }).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setSubTab(item.tab);
                  if (item.tab === "network" && item.group) {
                    setNetGroup(item.group as "speed" | "dns_nic");
                  } else if (item.tab === "display" && item.group) {
                    setDisplayGroup(item.group as "av" | "peripherals" | "gpu_cfg");
                  } else if (item.tab === "startup" && item.group) {
                    setStartupGroup(item.group as "power" | "startup");
                  }
                  setToolSearch("");
                }}
                className="px-2.5 py-1 rounded-lg text-[11.5px] font-medium bg-emerald-500/12 hover:bg-emerald-500/22 border border-emerald-500/25 text-emerald-200 cursor-pointer"
              >
                {item.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* =================================================================== */}
      {/* TAB 1: NETWORK (SUB-GROUPED TO AVOID INFINITE SCROLL)               */}
      {/* =================================================================== */}
      {subTab === "network" && (
        <div className="space-y-5 animate-view-enter">
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-white/[0.025] border border-white/[0.06]">
            <button
              type="button"
              onClick={() => setNetGroup("speed")}
              className={`px-3 py-1 rounded-lg text-[11.5px] font-medium cursor-pointer ${
                netGroup === "speed"
                  ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                  : "text-zinc-400 hover:text-zinc-200 border border-transparent"
              }`}
            >
              Speedtest, Bufferbloat &amp; Ping
            </button>
            <button
              type="button"
              onClick={() => setNetGroup("dns_nic")}
              className={`px-3 py-1 rounded-lg text-[11.5px] font-medium cursor-pointer ${
                netGroup === "dns_nic"
                  ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                  : "text-zinc-400 hover:text-zinc-200 border border-transparent"
              }`}
            >
              DNS, NIC Tweaks &amp; Route Trace
            </button>
          </div>

          {netGroup === "speed" && (
            <div className="space-y-5">
              <OoklaSpeedtestCard previewMode={previewMode} onNotify={onNotify} />

              {/* Active Network Adapter Link & Bufferbloat Latency-Under-Load Grade */}
              <BufferbloatCard
                previewMode={previewMode}
                privacyMode={Boolean(preferences?.privacyMode)}
                onNotify={onNotify}
              />

              {/* Continuous Packet Loss & Live Ping Monitor */}
              <div className="glass-panel rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Activity className="w-4 h-4 text-cyan-400" />
                <div>
                  <h2 className="text-[14.5px] font-semibold text-zinc-100">
                    Packet Loss &amp; Continuous Ping Monitor
                  </h2>
                  <p className="text-[12px] text-zinc-400">
                    30-second live stability graph to catch Wi-Fi/ISP micro-spikes
                    and packet loss.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <select
                  value={monitorTarget}
                  disabled={monitorRunning}
                  onChange={(e) => setMonitorTarget(e.target.value)}
                  className="px-2.5 py-1.5 rounded-xl bg-zinc-950 border border-white/[0.08] text-[12px] text-zinc-200 focus:outline-none focus:border-emerald-500/50 cursor-pointer disabled:opacity-50"
                >
                  {MONITOR_TARGETS.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={handleTogglePingMonitor}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-[12px] font-semibold transition-colors cursor-pointer ${
                    monitorRunning
                      ? "bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 border border-rose-500/35"
                      : "bg-emerald-500 hover:bg-emerald-400 text-zinc-950"
                  }`}
                >
                  {monitorRunning ? (
                    <>
                      <Square className="w-3 h-3 fill-current" />
                      <span>Stop</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-3 h-3 fill-current" />
                      <span>Start 30s Test</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {monitorTick && (
              <div className="space-y-3 pt-1">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center">
                  <div className="rounded-xl bg-white/[0.025] border border-white/[0.06] py-2">
                    <span className="text-[10px] uppercase text-zinc-500 block">
                      Live Ping
                    </span>
                    <span className="text-[15px] font-mono font-semibold text-zinc-100 tabular-nums">
                      {monitorTick.pingMs !== null
                        ? `${monitorTick.pingMs.toFixed(1)} ms`
                        : "LOST"}
                    </span>
                  </div>
                  <div className="rounded-xl bg-white/[0.025] border border-white/[0.06] py-2">
                    <span className="text-[10px] uppercase text-zinc-500 block">
                      Avg / Max
                    </span>
                    <span className="text-[15px] font-mono font-semibold text-cyan-300 tabular-nums">
                      {monitorTick.avgMs.toFixed(0)} /{" "}
                      {monitorTick.maxMs.toFixed(0)} ms
                    </span>
                  </div>
                  <div className="rounded-xl bg-white/[0.025] border border-white/[0.06] py-2">
                    <span className="text-[10px] uppercase text-zinc-500 block">
                      Jitter
                    </span>
                    <span className="text-[15px] font-mono font-semibold text-amber-300 tabular-nums">
                      ±{monitorTick.jitterMs.toFixed(1)} ms
                    </span>
                  </div>
                  <div className="rounded-xl bg-white/[0.025] border border-white/[0.06] py-2">
                    <span className="text-[10px] uppercase text-zinc-500 block">
                      Packet Loss
                    </span>
                    <span
                      className={`text-[15px] font-mono font-semibold tabular-nums ${
                        monitorTick.packetLossPercent === 0
                          ? "text-emerald-300"
                          : "text-rose-400"
                      }`}
                    >
                      {monitorTick.packetLossPercent.toFixed(1)}%
                    </span>
                  </div>
                </div>

                <div className="h-14 rounded-xl bg-white/[0.015] border border-white/[0.05] px-2 flex items-center">
                  <Sparkline
                    data={monitorHistory.length > 1 ? monitorHistory : [0, 0]}
                    strokeColor={
                      monitorTick.packetLossPercent > 0 ? "#fb7185" : "#10b981"
                    }
                    fillColor={
                      monitorTick.packetLossPercent > 0
                        ? "rgba(251, 113, 133, 0.14)"
                        : "rgba(16, 185, 129, 0.12)"
                    }
                  />
                </div>
              </div>
            )}
          </div>

          {/* Game Network Ping Snapshot */}
          <div className="glass-panel rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Radio className="w-4 h-4 text-emerald-400" />
                <h2 className="text-[14.5px] font-semibold text-zinc-100">
                  Game Platform Pings
                </h2>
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
              {gamePings.map((srv) => (
                <div
                  key={srv.id}
                  className="rounded-xl px-3.5 py-2.5 bg-white/[0.02] border border-white/[0.06] flex items-center justify-between gap-2"
                >
                  <div className="min-w-0 flex items-center gap-2">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        srv.status === "excellent"
                          ? "bg-emerald-400"
                          : srv.status === "good"
                          ? "bg-amber-400"
                          : "bg-rose-400"
                      }`}
                    />
                    <span className="text-[12.5px] font-medium text-zinc-200 truncate">
                      {srv.name}
                    </span>
                  </div>
                  <span className="text-[12.5px] font-mono font-semibold tabular-nums text-emerald-300 shrink-0">
                    {srv.pingMs !== null ? `${srv.pingMs.toFixed(0)}ms` : "—"}
                  </span>
                </div>
              ))}
            </div>
          </div>
            </div>
          )}

          {netGroup === "dns_nic" && (
            <div className="space-y-5">
          {/* Gaming DNS Switcher */}
          <div className="glass-panel rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Globe className="w-4 h-4 text-cyan-400" />
                <h2 className="text-[14.5px] font-semibold text-zinc-100">
                  Gaming DNS Switcher
                </h2>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleFlushDns}
                  disabled={flushingDns}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11.5px] font-medium bg-white/[0.04] hover:bg-white/[0.08] text-zinc-200 border border-white/[0.08] transition-colors cursor-pointer"
                >
                  <RefreshCw
                    className={`w-3 h-3 text-emerald-400 ${
                      flushingDns ? "animate-spin" : ""
                    }`}
                  />
                  <span>Flush DNS</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleApplyDns("dhcp")}
                  disabled={Boolean(applyingDnsId)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11.5px] font-medium bg-white/[0.04] hover:bg-white/[0.08] text-zinc-300 border border-white/[0.08] transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>DHCP</span>
                </button>
                <button
                  type="button"
                  onClick={handleBenchmarkDns}
                  disabled={benchmarkingDns}
                  className="px-3 py-1.5 rounded-xl text-[11.5px] font-medium bg-cyan-500/12 hover:bg-cyan-500/20 text-cyan-300 border border-cyan-500/25 transition-colors cursor-pointer"
                >
                  {benchmarkingDns ? "..." : "Re-Ping"}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {dnsList.map((dns) => {
                const isFastest = dns.id === fastestDnsId;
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
                          <span className="text-[9.5px] font-semibold uppercase px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
                            Fastest
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] font-mono text-zinc-500 mt-0.5">
                        {dns.primary} · {dns.secondary}
                      </p>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                      <span className="text-[13px] font-mono font-semibold tabular-nums text-zinc-200">
                        {dns.avgMs !== null
                          ? `${dns.avgMs.toFixed(1)} ms`
                          : "—"}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleApplyDns(dns.id)}
                        disabled={Boolean(applyingDnsId) || !isElevated}
                        className="px-3 py-1.5 rounded-lg text-[11.5px] font-medium bg-white/[0.05] hover:bg-emerald-500/20 hover:text-emerald-300 text-zinc-200 border border-white/[0.08] transition-colors cursor-pointer disabled:opacity-50"
                      >
                        Apply
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Background Disk & Network Bandwidth Hogs */}
          <BandwidthHogsCard previewMode={previewMode} onNotify={onNotify} />

          {/* NIC Advanced Gaming Tweaks + Hop-by-Hop Route Diagnostics */}
          <NicAndRouteToolsSection onNotify={onNotify} />
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 2: AUDIO, PER-APP MIXER, DISPLAY HZ & INPUT TESTERS             */}
      {/* =================================================================== */}
      {subTab === "display" && (
        <div className="space-y-5 animate-view-enter">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-white/[0.025] border border-white/[0.06]">
            <button
              type="button"
              onClick={() => setDisplayGroup("av")}
              className={`px-3 py-1 rounded-lg text-[11.5px] font-medium cursor-pointer ${
                displayGroup === "av"
                  ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                  : "text-zinc-400 hover:text-zinc-200 border border-transparent"
              }`}
            >
              Display Hz &amp; Audio Mixer
            </button>
            <button
              type="button"
              onClick={() => setDisplayGroup("peripherals")}
              className={`px-3 py-1 rounded-lg text-[11.5px] font-medium cursor-pointer ${
                displayGroup === "peripherals"
                  ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                  : "text-zinc-400 hover:text-zinc-200 border border-transparent"
              }`}
            >
              Mouse, Keyboard &amp; Aim
            </button>
            <button
              type="button"
              onClick={() => setDisplayGroup("gpu_cfg")}
              className={`px-3 py-1 rounded-lg text-[11.5px] font-medium cursor-pointer ${
                displayGroup === "gpu_cfg"
                  ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                  : "text-zinc-400 hover:text-zinc-200 border border-transparent"
              }`}
            >
              GPU Driver &amp; Game Configs
            </button>
          </div>

          {displayGroup === "av" && (
            <div className="space-y-5">
          {/* Wireless Device Battery Taskbar Indicator */}
          <WirelessBatteryCard previewMode={previewMode} onNotify={onNotify} />

          {/* Connected Monitors & Gaming Peripherals (Real EDID + USB Names) */}
          <ConnectedDevicesCard previewMode={previewMode} />

          {/* Monitors & Refresh Rate Guard */}
          <div className="glass-panel rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Monitor className="w-4.5 h-4.5 text-emerald-400" />
                <div>
                  <h2 className="text-[15px] font-semibold text-zinc-100">
                    Display Refresh Rate (Hz) Guard
                  </h2>
                  <p className="text-[12px] text-zinc-400">
                    Ensures your monitors run at max Hz (never stuck at 60 Hz).
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMonitorTestOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[12px] font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 transition-colors cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Monitor Test Suite</span>
                </button>
                <button
                  type="button"
                  onClick={handleLoadDisplayAudio}
                  disabled={loadingDisplays}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[12px] font-medium bg-white/[0.04] hover:bg-white/[0.09] text-zinc-200 border border-white/[0.08] transition-colors cursor-pointer"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${
                      loadingDisplays ? "animate-spin" : ""
                    }`}
                  />
                  <span>Refresh</span>
                </button>
              </div>
            </div>

            <div className="space-y-3">
              {displays.map((mon) => (
                <div
                  key={mon.deviceName}
                  className={`rounded-xl p-4 border space-y-3 ${
                    mon.suboptimalHz
                      ? "bg-amber-500/[0.06] border-amber-500/35"
                      : "bg-white/[0.02] border-white/[0.06]"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[14px] font-semibold text-zinc-100">
                          {mon.friendlyName}
                        </span>
                        {mon.isPrimary && (
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
                            Primary
                          </span>
                        )}
                        {mon.suboptimalHz && (
                          <span className="inline-flex items-center gap-1 text-[10.5px] font-medium px-2 py-0.5 rounded bg-amber-500/20 text-amber-300">
                            <AlertTriangle className="w-3 h-3" />
                            Below {mon.maxHz} Hz!
                          </span>
                        )}
                      </div>
                      <p className="text-[12px] font-mono text-zinc-400 mt-0.5">
                        {mon.width} × {mon.height} ·{" "}
                        <strong className="text-zinc-100">
                          {mon.currentHz} Hz
                        </strong>{" "}
                        (Max: {mon.maxHz} Hz)
                      </p>
                    </div>

                    {mon.suboptimalHz && (
                      <button
                        type="button"
                        disabled={busyDisplay === mon.deviceName}
                        onClick={() => handleSetHz(mon.deviceName, mon.maxHz)}
                        className="px-3.5 py-1.5 rounded-xl text-[12px] font-semibold bg-emerald-500 hover:bg-emerald-400 text-zinc-950 transition-colors cursor-pointer"
                      >
                        Switch to {mon.maxHz} Hz
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {mon.availableHz.map((hz) => {
                      const isCur = hz === mon.currentHz;
                      return (
                        <button
                          key={hz}
                          type="button"
                          disabled={isCur || busyDisplay === mon.deviceName}
                          onClick={() => handleSetHz(mon.deviceName, hz)}
                          className={`px-2.5 py-1 rounded-lg text-[11.5px] font-mono transition-colors ${
                            isCur
                              ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/35 cursor-default"
                              : "bg-white/[0.04] hover:bg-white/[0.1] text-zinc-300 border border-white/[0.07] cursor-pointer"
                          }`}
                        >
                          {hz} Hz
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Audio Output Switcher */}
          <div className="glass-panel rounded-2xl p-5 space-y-4">
            <div className="flex items-center gap-2.5">
              <Headphones className="w-4.5 h-4.5 text-cyan-400" />
              <div>
                <h2 className="text-[15px] font-semibold text-zinc-100">
                  Audio Output Switcher
                </h2>
                <p className="text-[12px] text-zinc-400">
                  Switch Headset ↔ Speakers in 1 click or auto-switch on Focus
                  Mode.
                </p>
              </div>
            </div>

            <div className="space-y-2">
              {loadingAudio && audioDevices.length === 0 ? (
                <div className="py-4 text-center text-[12.5px] text-zinc-500">
                  Loading audio devices...
                </div>
              ) : (
                audioDevices.map((dev) => (
                  <button
                    key={dev.id}
                    type="button"
                    disabled={dev.isDefault || busyAudioId === dev.id}
                    onClick={() => handleSelectAudio(dev)}
                    className={`w-full rounded-xl px-4 py-2.5 border flex items-center justify-between gap-3 text-left transition-colors ${
                      dev.isDefault
                        ? "bg-emerald-500/[0.07] border-emerald-500/30 text-zinc-100 cursor-default"
                        : "bg-white/[0.02] hover:bg-white/[0.05] border-white/[0.06] text-zinc-300 cursor-pointer"
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Volume2
                        className={`w-4 h-4 shrink-0 ${
                          dev.isDefault ? "text-emerald-400" : "text-zinc-500"
                        }`}
                      />
                      <span className="text-[13px] font-medium truncate">
                        {dev.name}
                      </span>
                    </span>
                    {dev.isDefault ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-300 shrink-0">
                        <Check className="w-3.5 h-3.5" />
                        Active
                      </span>
                    ) : (
                      <span className="text-[11.5px] text-zinc-400 shrink-0">
                        Select
                      </span>
                    )}
                  </button>
                ))
              )}
            </div>

            {preferences && audioDevices.length > 0 && (
              <div className="pt-3 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-[13px] font-medium text-zinc-100">
                    Auto-Switch Audio on Focus Mode
                  </p>
                  <p className="text-[11.5px] text-zinc-400">
                    Switches to your gaming headset in-game and reverts on exit.
                  </p>
                </div>
                <select
                  value={preferences.gamingAudioDeviceId ?? ""}
                  onChange={(e) => handleSetFocusAudioDevice(e.target.value)}
                  className="px-3 py-1.5 rounded-xl bg-zinc-950 border border-white/[0.09] text-[12px] text-zinc-200 max-w-[230px] cursor-pointer"
                >
                  <option value="">Disabled (Keep current)</option>
                  {audioDevices.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* Per-App Volume Mixer (Windows Core Audio) */}
          <div className="glass-panel rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Sliders className="w-4.5 h-4.5 text-emerald-400" />
                <div>
                  <h2 className="text-[15px] font-semibold text-zinc-100">
                    Per-App Volume Mixer
                  </h2>
                  <p className="text-[12px] text-zinc-400">
                    Control individual volume or mute Discord, Spotify, browsers,
                    and games natively.
                  </p>
                </div>
              </div>
            </div>

            {audioSessions.length === 0 ? (
              <p className="text-[12.5px] text-zinc-500 py-4 text-center">
                No active app audio streams right now. Play audio in an app and
                click Refresh.
              </p>
            ) : (
              <div className="space-y-2.5">
                {audioSessions.map((sess) => (
                  <div
                    key={sess.pid}
                    className="rounded-xl px-4 py-2.5 bg-white/[0.02] border border-white/[0.06] flex items-center justify-between gap-4"
                  >
                    <div className="flex items-center gap-2.5 w-40 shrink-0 min-w-0">
                      <button
                        type="button"
                        onClick={() => handleSessionMute(sess.pid, !sess.muted)}
                        title={sess.muted ? "Unmute" : "Mute"}
                        className={`p-1.5 rounded-lg border transition-colors cursor-pointer shrink-0 ${
                          sess.muted
                            ? "bg-rose-500/15 border-rose-500/30 text-rose-300"
                            : "bg-white/[0.04] border-white/[0.07] text-zinc-300 hover:text-emerald-300"
                        }`}
                      >
                        {sess.muted ? (
                          <VolumeX className="w-3.5 h-3.5" />
                        ) : (
                          <Volume2 className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <span className="text-[12.5px] font-medium text-zinc-100 truncate">
                        {sess.name}
                      </span>
                    </div>

                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={sess.volumePercent}
                      onChange={(e) =>
                        handleSessionVolume(sess.pid, Number(e.target.value))
                      }
                      className="flex-1 accent-emerald-500 cursor-pointer"
                    />

                    <span className="w-10 text-right text-[12px] font-mono tabular-nums text-zinc-300 shrink-0">
                      {sess.muted ? "Mute" : `${sess.volumePercent}%`}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
            </div>
          )}

          {displayGroup === "peripherals" && (
            <div className="space-y-5">
          {/* Mouse Polling Rate (Hz) Tester */}
          <MousePollingTester />

          {/* Visual Glowing Keyboard NKRO Tester & Mouse Double-Click Detector */}
          <InputTestersPanel />

          {/* Cross-Game Sensitivity Converter & 5-Round Reflex Reaction Test */}
          <AimReflexPanel />
            </div>
          )}

          {displayGroup === "gpu_cfg" && (
            <div className="space-y-5">
          {/* GPU Driver Freshness & Read-Only Game Config FPS Auditor */}
          <GpuDriverAndConfigAuditorSection />
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 3: S.M.A.R.T. DISK LIFESPAN + TRIM + EXPANDED CLEANER           */}
      {/* =================================================================== */}
      {subTab === "storage" && (
        <div className="space-y-5 animate-view-enter">
          {/* Physical Disk S.M.A.R.T. Health & Lifespan Cycles */}
          {physicalDisks.length > 0 && (
            <div className="glass-panel rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <HeartPulse className="w-4.5 h-4.5 text-emerald-400" />
                  <div>
                    <h2 className="text-[15px] font-semibold text-zinc-100">
                      Disk Health &amp; Lifespan Cycles (S.M.A.R.T.)
                    </h2>
                    <p className="text-[12px] text-zinc-400">
                      Real hardware S.M.A.R.T. attributes &amp; NVMe Health counters
                      — zero kernel drivers, 100% anti-cheat safe.
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {physicalDisks.map((pd, idx) => {
                  const life = pd.lifespanRemainingPercent;
                  const isHealthy = pd.healthStatus
                    .toLowerCase()
                    .includes("healthy");
                  const lifeColor =
                    life === null
                      ? "bg-cyan-400"
                      : life >= 75
                      ? "bg-emerald-400"
                      : life >= 40
                      ? "bg-amber-400"
                      : "bg-rose-500";

                  return (
                    <div
                      key={`${pd.friendlyName}-${idx}`}
                      className="rounded-xl p-4 bg-white/[0.02] border border-white/[0.06] space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-[13.5px] font-semibold text-zinc-100 truncate">
                            {pd.friendlyName}
                          </p>
                          <p className="text-[11px] font-mono text-zinc-500 mt-0.5">
                            {pd.busType} · {pd.mediaType} ·{" "}
                            {pd.sizeGb.toFixed(0)} GB
                            {pd.smartSource ? ` · ${pd.smartSource}` : ""}
                          </p>
                        </div>
                        <span
                          className={`text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full shrink-0 ${
                            isHealthy
                              ? "bg-emerald-500/15 text-emerald-300"
                              : "bg-amber-500/20 text-amber-300"
                          }`}
                        >
                          {pd.healthStatus}
                        </span>
                      </div>

                      {/* Remaining Lifespan / Health Bar */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11.5px]">
                          <span className="text-zinc-400">
                            {pd.mediaType === "HDD"
                              ? "Drive Health"
                              : "Remaining Lifespan"}
                          </span>
                          <span className="font-mono font-semibold text-zinc-100 tabular-nums">
                            {life !== null
                              ? pd.mediaType === "HDD"
                                ? `${life}% Healthy`
                                : `${life}% (${pd.wearPercent ?? 0}% wear)`
                              : "Unavailable (Run as Admin)"}
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-white/[0.06] overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              life === null ? "bg-zinc-600" : lifeColor
                            }`}
                            style={{ width: `${life ?? 0}%` }}
                          />
                        </div>
                      </div>

                      {/* Power-On Hours + Temp + Errors */}
                      <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] font-mono text-zinc-400">
                        {pd.powerOnHours !== null && (
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3 h-3 text-cyan-400" />
                            {pd.powerOnHours.toLocaleString()}h on
                          </span>
                        )}
                        {pd.temperatureC !== null && (
                          <span className="inline-flex items-center gap-1">
                            <Thermometer className="w-3 h-3 text-amber-400" />
                            {pd.temperatureC}°C
                          </span>
                        )}
                        {(pd.readErrors ?? 0) + (pd.writeErrors ?? 0) > 0 && (
                          <span className="text-rose-400">
                            {(pd.readErrors ?? 0) + (pd.writeErrors ?? 0)}{" "}
                            errors
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Logical Partitions + Safe SSD TRIM */}
          {drives.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {drives.map((disk) => (
                <div
                  key={disk.mountPoint}
                  className={`glass-panel rounded-2xl p-4 space-y-2.5 ${
                    disk.lowSpaceWarning ? "border-amber-500/35" : ""
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <HardDrive
                        className={`w-4 h-4 shrink-0 ${
                          disk.lowSpaceWarning
                            ? "text-amber-400"
                            : "text-cyan-400"
                        }`}
                      />
                      <span className="text-[13.5px] font-semibold text-zinc-100 truncate">
                        {disk.mountPoint} {disk.name}
                      </span>
                    </div>
                    {disk.isSsd && (
                      <button
                        type="button"
                        disabled={trimmingDrive === disk.mountPoint}
                        onClick={() => handleTrimSsd(disk.mountPoint)}
                        title="Run safe Windows ReTrim on this SSD"
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10.5px] font-medium bg-emerald-500/12 hover:bg-emerald-500/22 text-emerald-300 border border-emerald-500/25 transition-colors cursor-pointer shrink-0 disabled:opacity-50"
                      >
                        {trimmingDrive === disk.mountPoint ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Sparkles className="w-3 h-3" />
                        )}
                        <span>TRIM</span>
                      </button>
                    )}
                  </div>

                  <div className="h-2 w-full rounded-full bg-white/[0.06] overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        disk.lowSpaceWarning
                          ? "bg-gradient-to-r from-amber-500 to-rose-500"
                          : "bg-gradient-to-r from-emerald-500 to-cyan-400"
                      }`}
                      style={{ width: `${Math.min(disk.usedPercent, 100)}%` }}
                    />
                  </div>

                  <div className="flex items-center justify-between text-[11.5px] font-mono">
                    <span className="text-zinc-300">
                      {disk.freeGb.toFixed(1)} GB free
                    </span>
                    <span className="text-zinc-500">
                      {disk.usedGb.toFixed(0)} / {disk.totalGb.toFixed(0)} GB (
                      {disk.usedPercent.toFixed(0)}%)
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Expanded Temp, Shader & Launcher Caches Cleaner */}
          <div className="glass-panel rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-[15px] font-semibold text-zinc-100">
                Temp, Shader &amp; Launcher Cache Cleaner
              </h2>
              <p className="text-[12px] text-zinc-400 mt-0.5">
                Selected:{" "}
                <strong className="font-mono tabular-nums text-emerald-300">
                  {totalSelectedMb.toFixed(1)} MB
                </strong>{" "}
                • includes Discord, Steam, Epic caches &amp; Crash Dumps.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleScanStorageAndJunk}
                disabled={scanningJunk || cleaningJunk}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-[12px] font-medium bg-white/[0.05] hover:bg-white/[0.1] text-zinc-200 border border-white/[0.08] transition-colors cursor-pointer"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${
                    scanningJunk ? "animate-spin" : ""
                  }`}
                />
                <span>Rescan</span>
              </button>

              <button
                type="button"
                onClick={handleRunCleanup}
                disabled={
                  cleaningJunk || scanningJunk || selectedCleanIds.length === 0
                }
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-[12.5px] font-semibold bg-emerald-500 hover:bg-emerald-400 text-zinc-950 transition-all cursor-pointer disabled:opacity-50"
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
            {cleanCategories.map((cat) => {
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
            })}
          </div>
          {/* Clips & Big Files Cleaner */}
          <ClipsAndBigFilesCard onNotify={onNotify} />
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 4: STARTUP APPS + GAME CONFIG BACKUPS (.ZIP)                    */}
      {/* =================================================================== */}
      {subTab === "startup" && (
        <div className="space-y-5 animate-view-enter">
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-white/[0.025] border border-white/[0.06]">
            <button
              type="button"
              onClick={() => setStartupGroup("power")}
              className={`px-3 py-1 rounded-lg text-[11.5px] font-medium cursor-pointer ${
                startupGroup === "power"
                  ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                  : "text-zinc-400 hover:text-zinc-200 border border-transparent"
              }`}
            >
              Power Plans, USB &amp; Winget
            </button>
            <button
              type="button"
              onClick={() => setStartupGroup("startup")}
              className={`px-3 py-1 rounded-lg text-[11.5px] font-medium cursor-pointer ${
                startupGroup === "startup"
                  ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                  : "text-zinc-400 hover:text-zinc-200 border border-transparent"
              }`}
            >
              Startup Apps &amp; Config Backups
            </button>
          </div>

          {startupGroup === "power" && (
            <div className="space-y-5">
          {/* Windows Power Plans & CPU Boost Manager */}
          <PowerPlanCard previewMode={previewMode} onNotify={onNotify} />

          {/* USB Peripheral Power Guard */}
          <UsbPowerGuardCard onNotify={onNotify} />

          {/* Windows winget Apps & Gaming Runtimes Updater */}
          <WingetUpdaterCard onNotify={onNotify} />
            </div>
          )}

          {startupGroup === "startup" && (
            <div className="space-y-5">
          {/* Game Config & Save Backups (.zip snapshots) */}
          <div className="glass-panel rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Archive className="w-4.5 h-4.5 text-emerald-400" />
                <div>
                  <h2 className="text-[15px] font-semibold text-zinc-100">
                    Game Config &amp; Crosshair Backups
                  </h2>
                  <p className="text-[12px] text-zinc-400">
                    1-click local ZIP snapshots of your CS2, VALORANT, Apex,
                    Fortnite, R6, or custom config folders.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleAddBackupFolder}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[12px] font-medium bg-white/[0.04] hover:bg-white/[0.09] text-zinc-200 border border-white/[0.08] transition-colors cursor-pointer"
                >
                  <FolderPlus className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Add Folder</span>
                </button>
                <button
                  type="button"
                  onClick={() => invoke("open_backups_folder").catch(() => {})}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[12px] font-medium bg-white/[0.04] hover:bg-white/[0.09] text-zinc-300 border border-white/[0.08] transition-colors cursor-pointer"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  <span>Open Folder</span>
                </button>
              </div>
            </div>

            {backups && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {backups.targets
                    .filter((t) => t.exists || t.custom)
                    .map((t) => (
                      <div
                        key={t.id}
                        className="rounded-xl px-3.5 py-3 bg-white/[0.02] border border-white/[0.06] flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-[13px] font-medium text-zinc-100 truncate">
                            {t.name}
                          </p>
                          <p className="text-[10.5px] font-mono text-zinc-500 truncate mt-0.5">
                            {t.path}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={!t.exists || backingUpId === t.id}
                          onClick={() => handleCreateConfigBackup(t.id, t.name)}
                          className="px-3 py-1.5 rounded-lg text-[11.5px] font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/25 transition-colors cursor-pointer shrink-0 disabled:opacity-40"
                        >
                          {backingUpId === t.id ? "Zipping..." : "Backup"}
                        </button>
                      </div>
                    ))}
                </div>

                {backups.archives.length > 0 && (
                  <div className="pt-3 border-t border-white/[0.06] space-y-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                      Saved Snapshots ({backups.archives.length})
                    </span>
                    <div className="space-y-1.5">
                      {backups.archives.slice(0, 8).map((arc) => (
                        <div
                          key={arc.fileName}
                          className="rounded-xl px-3.5 py-2 bg-white/[0.02] border border-white/[0.05] flex items-center justify-between gap-3 text-[12px]"
                        >
                          <div className="min-w-0">
                            <span className="font-mono text-zinc-200 truncate block">
                              {arc.fileName}
                            </span>
                            {arc.targetName && (
                              <span className="text-[10.5px] text-zinc-500">
                                {arc.targetName}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-mono text-zinc-500 text-[11px]">
                              {arc.sizeKb.toFixed(0)} KB
                            </span>
                            {arc.canRestore && (
                              <button
                                type="button"
                                disabled={restoringArchive === arc.fileName}
                                onClick={() => handleRestoreArchive(arc.fileName)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/30 transition-colors cursor-pointer disabled:opacity-50"
                                title="Restore backup (auto-saves a pre-restore safety snapshot first)"
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>
                                  {restoringArchive === arc.fileName
                                    ? "Restoring..."
                                    : "Restore"}
                                </span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleDeleteArchive(arc.fileName)}
                              className="p-1 text-zinc-500 hover:text-rose-300 cursor-pointer"
                              title="Delete archive"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Startup Apps Manager */}
          <div className="space-y-3">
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
                onClick={handleLoadStartupAndBackups}
                disabled={loadingStartup}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-[12px] font-medium bg-white/[0.05] hover:bg-white/[0.1] text-zinc-200 border border-white/[0.08] transition-colors cursor-pointer"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${
                    loadingStartup ? "animate-spin" : ""
                  }`}
                />
                <span>Refresh</span>
              </button>
            </div>

            <div className="glass-panel rounded-2xl divide-y divide-white/[0.05] overflow-hidden">
              {filteredStartup.map((app) => {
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
              })}
            </div>
          </div>
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 5: ANTI-CHEAT READINESS & READ-ONLY HARDWARE ID VIEWER          */}
      {/* =================================================================== */}
      {subTab === "security" && (
        <SecurityReadinessPanel
          previewMode={previewMode}
          privacyMode={Boolean(preferences?.privacyMode)}
          onNotify={onNotify}
        />
      )}

      {/* Subtle Safety Footnote */}
      <div className="rounded-xl px-4 py-3 bg-white/[0.02] border border-white/[0.06] flex items-center gap-2.5 text-[12px] text-zinc-400">
        <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
        <span>
          100% Safe &amp; Anti-Cheat Compliant — uses native Win32/CIM APIs with
          zero kernel drivers.
        </span>
      </div>
      <MonitorTestModal
        open={monitorTestOpen}
        onClose={() => setMonitorTestOpen(false)}
      />
    </section>
  );
}
