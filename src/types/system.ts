export type NavTab = "dashboard" | "focus" | "debloat";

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
}

export interface SuspendedProcessSummary {
  exeName: string;
  pidCount: number;
}

export interface FocusModeStatus {
  active: boolean;
  targets: FocusTarget[];
  suspendedPidCount: number;
  suspendedApps: SuspendedProcessSummary[];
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
