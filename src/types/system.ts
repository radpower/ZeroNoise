export type NavTab = "dashboard" | "games" | "focus" | "debloat" | "profiles";

export type TargetActionMode = "suspend" | "ecoQos";

export interface PollingStatusPayload {
  active: boolean;
  intervalMs: number;
  tickCount: number;
}

export interface AppEnvironmentInfo {
  version: string;
  isElevated: boolean;
  pollingActive: boolean;
  pollingIntervalMs: number;
}

export interface SystemSnapshot {
  cpuPercent: number;
  ramUsedGb: number;
  ramFreeGb: number;
  ramTotalGb: number;
  ramPercent: number;
  processCount: number;
  cpuCores: number;
}

export interface MetricsDelta {
  tickCount: number;
  cpuPercent?: number;
  ramUsedGb?: number;
  ramFreeGb?: number;
  ramTotalGb?: number;
  ramPercent?: number;
  processCount?: number;
  cpuCores?: number;
}

export interface RamTrimResult {
  freedMb: number;
  trimmedProcesses: number;
  skippedProcesses: number;
  ramUsedGbAfter: number;
  ramFreeGbAfter: number;
  ramPercentAfter: number;
}

export interface FocusTarget {
  exeName: string;
  label: string;
  category: string;
  enabled: boolean;
  mode: TargetActionMode;
}

export interface ManagedProcessSummary {
  exeName: string;
  pidCount: number;
  mode: TargetActionMode;
}

export interface FocusModeStatus {
  active: boolean;
  targets: FocusTarget[];
  suspendedPidCount: number;
  ecoPidCount: number;
  suspendedApps: ManagedProcessSummary[];
}

export interface FocusToggleResult {
  active: boolean;
  affectedPids: number;
  affectedApps: number;
  failedPids: number;
  skippedProtected: number;
  message: string;
  status: FocusModeStatus;
}

export interface GamingBoostConfig {
  timerResolution05ms: boolean;
  autoPowerPlan: boolean;
  autoTrimRam: boolean;
  pauseNoisyServices: boolean;
}

export interface GamingBoostStatus {
  config: GamingBoostConfig;
  timerActive: boolean;
  powerPlanSwitched: boolean;
  pausedServices: string[];
  lastTrimFreedMb: number | null;
}

export interface RunningProcessGroup {
  exeName: string;
  instanceCount: number;
  memoryMb: number;
  isProtected: boolean;
  protectionReason: string | null;
  isSuspended: boolean;
  inTargets: boolean;
  targetEnabled: boolean;
}

export interface DebloatTweakStatus {
  id: string;
  category: "gaming" | "privacy" | string;
  title: string;
  description: string;
  registryHint: string;
  enabled: boolean;
  requiresAdmin: boolean;
}

export interface RestorePointResult {
  success: boolean;
  description: string;
  message: string;
}

export interface AppxPackageInfo {
  packageName: string;
  displayName: string;
  description: string;
  installed: boolean;
}

export interface AppxRemovalResult {
  removed: string[];
  failed: string[];
  skipped: string[];
  message: string;
}

export interface AutoTriggerEntry {
  exeName: string;
  label: string;
  enabled: boolean;
}

export interface AutoTriggerStatus {
  enabled: boolean;
  watching: boolean;
  activeTrigger: string | null;
  triggers: AutoTriggerEntry[];
}

export interface PickedExecutable {
  exeName: string;
  label: string;
}

export interface ToastMessage {
  id: number;
  kind: "success" | "info" | "error";
  text: string;
}

export interface AppPreferences {
  pollingIntervalMs: number;
  startWithWindows: boolean;
  startMinimized: boolean;
}

export interface UserProfile {
  id: string;
  name: string;
  description: string;
  accent: string;
  targets: FocusTarget[];
  boostConfig: GamingBoostConfig;
}

export interface UserIdentity {
  username: string;
  avatarDataUrl: string | null;
}

export interface ProfilesStateSnapshot {
  activeProfileId: string;
  profiles: UserProfile[];
  preferences: AppPreferences;
  identity: UserIdentity;
}

export interface GameEntry {
  id: string;
  name: string;
  source: "steam" | "epic" | "custom" | string;
  launchTarget: string;
  processName: string;
  profileId: string | null;
  coverUrl: string | null;
  launchCount: number;
  lastPlayedAt: string | null;
}

export interface PickedGameExecutable {
  fullPath: string;
  exeName: string;
  label: string;
}

export interface ScanGamesResult {
  addedCount: number;
  totalGames: number;
  games: GameEntry[];
}

export interface LaunchGameResult {
  game: GameEntry;
  appliedProfile: string | null;
  message: string;
  focusStatus: FocusModeStatus;
  boostStatus: GamingBoostStatus;
}
