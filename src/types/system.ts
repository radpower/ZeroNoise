export type NavTab =
  | "dashboard"
  | "games"
  | "focus"
  | "overlays"
  | "rgb"
  | "hookshield"
  | "debloat"
  | "tools"
  | "benchmark"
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
  hotspotTempCelsius?: number | null;
  vramUsedGb: number | null;
  vramTotalGb: number | null;
}

export interface SystemSnapshot {
  cpuPercent: number;
  cpuTempCelsius?: number | null;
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
  cpuTempCelsius?: number | null;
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

export interface OverlaySettings {
  showBrand?: boolean;
  showCpu: boolean;
  showRam: boolean;
  showGpu: boolean;
  showGpuHotspot?: boolean;
  showVram?: boolean;
  showClock: boolean;
  showCpuTemp?: boolean;
  showPing?: boolean;

  showFocusBtn?: boolean;
  showRamBtn?: boolean;
  showAudioBtn?: boolean;
  showCrosshairBtn?: boolean;
  showOpenAppBtn?: boolean;
  showCloseBtn?: boolean;

  fontFamily?: "mono" | "sans" | "display" | "system" | string;
  fontSize?: number;
  scale?: number;
  compactMode: boolean;
  opacity: number;
  borderRadius?: number;
  showBorder?: boolean;
  backgroundColor?: string;
  textColor?: string;
  accentColor?: string;

  orientation?: "horizontal" | "vertical" | string;
  position:
    | "top-center"
    | "top-left"
    | "top-right"
    | "bottom-center"
    | "bottom-left"
    | "bottom-right"
    | "custom"
    | string;
  monitorIndex?: number | null;
  clickThrough?: boolean;
}

export interface GuardSettings {
  autoRamTrimEnabled: boolean;
  autoRamTrimMinFreeGb: number;
  gpuTempAlertEnabled: boolean;
  gpuTempThresholdC: number;
}

export interface HotkeySettings {
  toggleOverlay: string;
  toggleFocus: string;
  toggleCrosshair: string;
}

export interface HotkeyBindingStatus {
  action: "toggleOverlay" | "toggleFocus" | "toggleCrosshair" | string;
  shortcut: string;
  registered: boolean;
  error: string | null;
}

export interface HotkeyStatusSnapshot {
  bindings: HotkeyBindingStatus[];
}

export interface MonitorTargetInfo {
  index: number;
  name: string;
  width: number;
  height: number;
  isPrimary: boolean;
}

export interface RecoveryReport {
  recovered: boolean;
  resumedProcesses: number;
  restoredPowerPlan: boolean;
  restartedServices: string[];
  restoredDisplay: boolean;
  restoredAudio: boolean;
  summary: string;
}

export interface CrosshairSettings {
  enabled: boolean;
  style: "cross" | "dot" | "circle_dot" | "t_shape" | "chevron" | "x_cross" | string;
  color: string;
  opacity: number;
  lineLength: number;
  lineThickness: number;
  centerGap: number;
  centerDot: boolean;
  centerDotSize: number;
  outlineEnabled: boolean;
  outlineThickness: number;
  outlineOpacity: number;
  circleRadius: number;
  rotationDeg: number;
  offsetX: number;
  offsetY: number;
  tStyleTopMissing: boolean;
  presetName: string;
  monitorIndex?: number | null;
  adsAutoHide?: boolean;
  secondaryPreset?: string | null;
}

export type AppLanguage = "en" | "pt";

export interface WirelessBatterySettings {
  enabled: boolean;
  showTaskbarBadge: boolean;
  pinnedDeviceId: string | null;
  pollIntervalSecs: number;
  lowBatteryThreshold: number;
  hideWhenEmpty: boolean;
}

export interface WirelessBatteryDevice {
  id: string;
  name: string;
  category: "Mouse" | "Keyboard" | "Headset" | "Earbuds" | "Controller" | "Other" | string;
  transport: string;
  batteryPercent: number;
  isCharging: boolean;
  isLow: boolean;
}

export interface WirelessBatterySnapshot {
  enabled: boolean;
  showTaskbarBadge: boolean;
  devices: WirelessBatteryDevice[];
  activeDeviceId: string | null;
  pinnedDeviceId: string | null;
  lowBatteryThreshold: number;
  pollIntervalSecs: number;
  hideWhenEmpty: boolean;
  lastUpdatedEpoch: number;
}

export interface AppPreferences {
  pollingIntervalMs: number;
  startWithWindows: boolean;
  startMinimized: boolean;
  overlay: OverlaySettings;
  guard: GuardSettings;
  gamingAudioDeviceId: string | null;
  accentTheme?: "emerald" | "cyan" | "crimson" | "amber" | "violet" | string;
  discordRpcEnabled?: boolean;
  discordAppId?: string | null;
  crosshair?: CrosshairSettings;
  privacyMode?: boolean;
  reducedMotion?: boolean;
  hotkeys?: HotkeySettings;
  language?: AppLanguage | string;
  onboardingCompleted?: boolean;
  autoDndOnFocus?: boolean;
  autoVolumeDuckEnabled?: boolean;
  autoVolumeDuckPercent?: number;
  streamSafeAutoGuard?: boolean;
  laptopAutoBatteryMode?: boolean;
  weeklyMaintenanceEnabled?: boolean;
  wirelessBattery?: WirelessBatterySettings;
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
  source:
    | "steam"
    | "epic"
    | "riot"
    | "xbox"
    | "battlenet"
    | "ea"
    | "ubisoft"
    | "gog"
    | "custom"
    | string;
  launchTarget: string;
  processName: string;
  profileId: string | null;
  coverUrl: string | null;
  favorite: boolean;
  launchCount: number;
  lastPlayedAt: string | null;
  totalPlaytimeSecs: number;
  lastSessionSecs: number;
  peakGpuTemp: number | null;
  customResWidth?: number | null;
  customResHeight?: number | null;
  customResHz?: number | null;
  crosshairPreset?: string | null;
  launchArgs?: string | null;
  vibranceBoost?: number | null;
}

export interface DisplayModePreset {
  width: number;
  height: number;
  maxHz: number;
  aspect: string;
}

export interface GameSessionRecord {
  id: string;
  gameId: string;
  gameName: string;
  launcher: string;
  endedAt: string;
  durationSecs: number;
  peakGpuTemp: number | null;
  peakRamPercent: number | null;
  restoredResolution: string | null;
  healthTip?: string | null;
}

export interface NicTweakItem {
  adapterName: string;
  registryKeyword: string;
  displayName: string;
  currentValue: string;
  isOptimized: boolean;
  description: string;
}

export interface RouteHopItem {
  hop: number;
  address: string;
  avgMs: number | null;
  lossPercent: number;
  zone: string;
}

export interface RouteTraceReport {
  targetHost: string;
  targetLabel: string;
  hops: RouteHopItem[];
  diagnosis: string;
  bottleneckZone: string;
}

export interface UsbPowerStatus {
  selectiveSuspendEnabledAc: boolean;
  selectiveSuspendEnabledDc: boolean;
  statusLabel: string;
}

export interface GameConfigFinding {
  game: string;
  filePath: string;
  setting: string;
  currentValue: string;
  recommendation: string;
  severity: "ok" | "warn" | "tip" | string;
}

export interface MediaBigFileItem {
  fileName: string;
  fullPath: string;
  source: string;
  sizeMb: number;
  modifiedEpoch: number;
}

export interface GpuDriverStatus {
  gpuName: string;
  vendor: string;
  driverVersion: string;
  driverDate: string;
  ageDays: number | null;
  needsAttention: boolean;
  downloadUrl: string;
  note: string;
}

export interface LaptopPowerInfo {
  hasBattery: boolean;
  onAcPower: boolean;
  batteryPercent: number | null;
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

export interface PingMonitorTick {
  targetName: string;
  host: string;
  seq: number;
  pingMs: number | null;
  packetLossPercent: number;
  avgMs: number;
  minMs: number;
  maxMs: number;
  jitterMs: number;
  active: boolean;
}

export interface DisplayMonitorInfo {
  deviceName: string;
  friendlyName: string;
  isPrimary: boolean;
  width: number;
  height: number;
  currentHz: number;
  maxHz: number;
  availableHz: number[];
  suboptimalHz: boolean;
}

export interface AudioDeviceInfo {
  id: string;
  name: string;
  isDefault: boolean;
}

export interface AudioSessionInfo {
  pid: number;
  name: string;
  volumePercent: number;
  muted: boolean;
}

export interface DiskDriveInfo {
  mountPoint: string;
  name: string;
  fileSystem: string;
  kind: string;
  totalGb: number;
  usedGb: number;
  freeGb: number;
  usedPercent: number;
  lowSpaceWarning: boolean;
  isSsd: boolean;
}

export interface PhysicalDiskHealth {
  friendlyName: string;
  mediaType: string;
  busType: string;
  healthStatus: string;
  sizeGb: number;
  wearPercent: number | null;
  lifespanRemainingPercent: number | null;
  temperatureC: number | null;
  powerOnHours: number | null;
  readErrors: number | null;
  writeErrors: number | null;
  smartSource?: string;
}

export interface HardwareRigSpecs {
  cpuName: string;
  gpuName: string;
  gpuDriverVersion: string;
  motherboard: string;
  biosVersion: string;
  osName: string;
  ramTotalGb: number;
  ramSpeedMhz: number | null;
  ramSticks: number;
  ramType: string;
  xmpWarning: boolean;
  xmpNote: string;
}

export interface ConfigBackupTarget {
  id: string;
  name: string;
  path: string;
  exists: boolean;
  custom: boolean;
}

export interface SavedBackupArchive {
  fileName: string;
  fullPath: string;
  sizeKb: number;
  createdEpoch: number;
  targetId?: string | null;
  targetName?: string | null;
  canRestore?: boolean;
}

export interface ConfigBackupsOverview {
  backupsDir: string;
  targets: ConfigBackupTarget[];
  archives: SavedBackupArchive[];
}

export interface RestoreBackupResult {
  restoredTo: string;
  safetyBackupFile: string | null;
  overview: ConfigBackupsOverview;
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

export interface SecurityCheckItem {
  id: string;
  name: string;
  status: "enabled" | "disabled" | "supported" | "unknown";
  value: string;
  detail: string;
  guidance: string | null;
}

export interface AntiCheatCompatItem {
  id: string;
  name: string;
  games: string;
  status: "ready" | "warning" | "missing";
  summary: string;
}

export interface HardwareIdEntry {
  label: string;
  category: string;
  value: string;
}

export interface SecurityReadinessReport {
  isWindows11: boolean;
  uefiMode: boolean;
  checks: SecurityCheckItem[];
  antiCheats: AntiCheatCompatItem[];
  hardwareIds: HardwareIdEntry[];
}

export interface CrashEventEntry {
  timestamp: string;
  category: "gpu_tdr" | "app_crash" | "bsod_power" | string;
  source: string;
  eventId: number;
  level: "critical" | "error" | "warning" | string;
  summary: string;
  detail: string;
}

export interface ProcessBandwidthItem {
  name: string;
  pidCount: number;
  diskReadKbs: number;
  diskWriteKbs: number;
  diskTotalKbs: number;
  cpuPercent: number;
  ramMb: number;
  tcpConnections: number;
  isProtected: boolean;
}

export interface PowerPlanInfo {
  guid: string;
  name: string;
  active: boolean;
  kind: string;
}

export interface PowerManagerState {
  plans: PowerPlanInfo[];
  activeGuid: string;
  hasUltimatePlan: boolean;
  cpuMinAcPercent: number;
  cpuMaxAcPercent: number;
  cpuProfile: "silent" | "balanced" | "max_performance" | string;
}

export interface NetworkAdapterDiagnostics {
  name: string;
  description: string;
  mediaType: "Ethernet" | "Wi-Fi" | string;
  linkSpeedMbps: number;
  linkSpeedLabel: string;
  ipv4: string;
  gateway: string;
  mtu: number;
  speedWarning: boolean;
  speedNote: string;
}

export interface BufferbloatResult {
  idlePingMs: number;
  downloadLoadedPingMs: number;
  uploadLoadedPingMs: number;
  downloadDeltaMs: number;
  uploadDeltaMs: number;
  grade: "A+" | "A" | "B" | "C" | "D" | "F" | string;
  summary: string;
}

export interface DiscordRpcStatus {
  enabled: boolean;
  connected: boolean;
  activityLine: string;
}

export interface WingetUpgradeItem {
  name: string;
  id: string;
  currentVersion: string;
  availableVersion: string;
  isGamingRelevant: boolean;
}

export interface WingetScanResult {
  available: boolean;
  items: WingetUpgradeItem[];
  message: string;
}

export interface ConnectedDeviceInfo {
  name: string;
  category: "Monitor" | "Mouse" | "Keyboard" | "Audio" | "Controller" | "Camera" | "USB" | string;
  detail: string;
}

export interface SpeedtestHistoryRecord {
  pingMs: number;
  jitterMs: number;
  downloadMbps: number;
  uploadMbps: number;
  server: string;
  timestamp: number;
}

export interface FullBenchmarkRecord {
  id: string;
  timestamp: number;
  overallScore: number;
  tier: string;
  cpuSingleScore: number;
  cpuMultiScore: number;
  cpuThreads: number;
  ramReadGbs: number;
  ramWriteGbs: number;
  ramCopyGbs: number;
  ramLatencyNs: number;
  diskDrive: string;
  diskSeqReadMbs: number;
  diskSeqWriteMbs: number;
  diskRand4kIops: number;
  gpuScore: number;
  gpuAvgFps: number;
  gpuLow1Fps: number;
  gpuPeakTempC: number | null;
  focusModeActive: boolean;
}

export interface UserRecordsData {
  reactionBestAvgMs: number | null;
  reactionBestSingleMs: number | null;
  reactionTotalRuns: number;
  speedtestHistory: SpeedtestHistoryRecord[];
  benchmarkHistory: FullBenchmarkRecord[];
}

export interface BenchmarkProgressEvent {
  stage: "cpu_single" | "cpu_multi" | "memory" | "storage" | "done" | string;
  label: string;
  progressPercent: number;
  liveValue: string;
  gpuTempC: number | null;
}

export interface CpuBenchMetrics {
  singleCoreScore: number;
  multiCoreScore: number;
  scalingRatio: number;
  threadsUsed: number;
}

export interface MemoryBenchMetrics {
  readGbs: number;
  writeGbs: number;
  copyGbs: number;
  latencyNs: number;
  score: number;
}

export interface StorageBenchMetrics {
  drive: string;
  seqWriteMbs: number;
  seqReadMbs: number;
  rand4kIops: number;
  score: number;
}

export interface HardwareBenchSuiteResult {
  cpu: CpuBenchMetrics | null;
  memory: MemoryBenchMetrics | null;
  storage: StorageBenchMetrics | null;
  gpuPeakTempC: number | null;
  thermalWarning: boolean;
  durationMs: number;
}

export interface OverlayDllItem {
  app: string;
  category: "overlay" | "fossilize" | "capture" | "ai_filter" | "network" | string;
  fileName: string;
  fullPath: string;
  blocked: boolean;
  excluded: boolean;
}

export interface VulkanLayerItem {
  id: string;
  hive: string;
  app: string;
  fileName: string;
  manifestPath: string;
  disabled: boolean;
}

export interface HookShieldOverview {
  dlls: OverlayDllItem[];
  vulkanLayers: VulkanLayerItem[];
  blockedDllCount: number;
  disabledVulkanCount: number;
}

export interface DefenderExclusionItem {
  kind: "path" | "process" | string;
  value: string;
  addedByZeronoise: boolean;
}

export interface DefenderExclusionsSnapshot {
  available: boolean;
  exclusions: DefenderExclusionItem[];
  zeronoiseCount: number;
}

export interface FthStatusSnapshot {
  enabled: boolean;
  trackedApps: string[];
}

export interface GameModeListEntry {
  subkey: string;
  title: string;
  exePath: string;
  installed: boolean;
  addedByZeronoise: boolean;
}

export interface GameModeListSnapshot {
  entries: GameModeListEntry[];
  missingCount: number;
}

export interface VendorServiceItem {
  serviceName: string;
  displayName: string;
  vendor: string;
  status: string;
  startType: string;
  blocked: boolean;
}

export interface RunningProcessOption {
  pid: number;
  exeName: string;
  displayName: string;
  antiCheatProtected: boolean;
}

export interface LoadedHookDll {
  fileName: string;
  fullPath: string;
  app: string;
  kind: "overlay" | "mod" | "network" | string;
  blockedOnDisk: boolean;
  blockable: boolean;
}

export interface LiveHookScanResult {
  pid: number;
  processName: string;
  antiCheatSkipped: boolean;
  verdict: string;
  hooks: LoadedHookDll[];
}

export interface RgbPreferences {
  colorHex: string;
  brightness: number;
  effect: "static" | "breathing" | "rainbow" | "off" | string;
  stealthOnFocus: boolean;
  syncDynamicLighting: boolean;
  openrgbPort: number;
}

export interface RgbDeviceInfo {
  id: string;
  controllerIndex: number | null;
  name: string;
  vendor: string;
  deviceType:
    | "motherboard"
    | "dram"
    | "gpu"
    | "cooler"
    | "ledstrip"
    | "keyboard"
    | "mouse"
    | "headset"
    | "mousemat"
    | "gamepad"
    | "other"
    | string;
  source: "openrgb" | "usb_detected" | string;
  ledCount: number;
  modes: string[];
  activeMode: string;
  controllable: boolean;
}

export interface SdkEnginesStatus {
  logitechConnected: boolean;
  razerConnected: boolean;
  openrgbConnected: boolean;
  openrgbInstalledPath: string | null;
  openrgbPort: number;
}

export interface RgbStudioSnapshot {
  engines: SdkEnginesStatus;
  devices: RgbDeviceInfo[];
  preferences: RgbPreferences;
}
