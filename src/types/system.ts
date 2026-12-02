export type NavTab =
  | "dashboard"
  | "games"
  | "focus"
  | "debloat"
  | "tools"
  | "profiles";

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

export interface GpuSnapshot {
  name: string;
  usagePercent: number | null;
  tempCelsius: number | null;
  vramUsedGb: number | null;
  vramTotalGb: number | null;
}

export interface SystemSnapshot {
  cpuPercent: number;
  ramUsedGb: number;
  ramFreeGb: number;
  ramTotalGb: number;
  ramPercent: number;
  processCount: number;
  cpuCores: number;
  gpu: GpuSnapshot | null;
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
  gpu?: GpuSnapshot | null;
}

export interface GamingHealthCheckItem {
  id: string;
  label: string;
  passed: boolean;
  actionTab: NavTab | string;
  tweakId: string | null;
}

export interface GamingHealthSummary {
  score: number;
  cpuBrand: string;
  gpuName: string;
  totalRamGb: number;
  checks: GamingHealthCheckItem[];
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
  applyMode: "instant" | "next-launch" | "explorer" | "reboot" | string;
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
  source: "steam" | "epic" | "riot" | "custom" | string;
  launchTarget: string;
  processName: string;
  profileId: string | null;
  coverUrl: string | null;
  favorite: boolean;
  launchCount: number;
  lastPlayedAt: string | null;
}

export interface FamousGameCatalogItem {
  name: string;
  exeName: string;
  coverUrl: string | null;
  recommendedProfile: string;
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

export interface StartupAppEntry {
  id: string;
  name: string;
  command: string;
  scope: "user" | "machine" | string;
  enabled: boolean;
  isProtected: boolean;
}

export interface DnsBenchmarkItem {
  id: string;
  name: string;
  primary: string;
  secondary: string;
  avgMs: number | null;
  reachable: boolean;
}

export interface GameServerPingItem {
  id: string;
  name: string;
  region: string;
  pingMs: number | null;
  jitterMs: number | null;
  status: "excellent" | "good" | "high" | "offline" | string;
}

export interface SpeedtestProgress {
  phase: "ping" | "download" | "upload" | "done" | string;
  progressPercent: number;
  currentMbps: number;
  pingMs: number | null;
  jitterMs: number | null;
  downloadMbps: number | null;
  uploadMbps: number | null;
  server: string;
}

export interface SpeedtestResult {
  pingMs: number;
  jitterMs: number;
  downloadMbps: number;
  uploadMbps: number;
  server: string;
}

export interface CleanCategoryInfo {
  id: string;
  title: string;
  description: string;
  sizeMb: number;
  fileCount: number;
  available: boolean;
}

export interface CleanExecutionResult {
  freedMb: number;
  deletedFiles: number;
  skippedFiles: number;
  categories: CleanCategoryInfo[];
  message: string;
}
