import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  BatteryCharging,
  BatteryFull,
  BatteryLow,
  BatteryMedium,
  Bluetooth,
  Gamepad2,
  Headphones,
  Keyboard,
  Loader2,
  Mouse,
  Pin,
  Radio,
  RefreshCw,
  Zap,
} from "lucide-react";
import { useI18n } from "../i18n";
import type {
  WirelessBatteryDevice,
  WirelessBatterySettings,
  WirelessBatterySnapshot,
} from "../types/system";

interface WirelessBatteryCardProps {
  previewMode?: boolean;
  onNotify?: (kind: "success" | "info" | "error", text: string) => void;
}

const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

const PREVIEW_SNAPSHOT: WirelessBatterySnapshot = {
  enabled: true,
  showTaskbarBadge: true,
  activeDeviceId: "xinput:0",
  pinnedDeviceId: null,
  lowBatteryThreshold: 20,
  pollIntervalSecs: 45,
  hideWhenEmpty: false,
  lastUpdatedEpoch: Math.floor(Date.now() / 1000),
  devices: [
    {
      id: "xinput:0",
      name: "Xbox Wireless Controller #1",
      category: "Controller",
      transport: "XInput",
      batteryPercent: 18,
      isCharging: false,
      isLow: true,
    },
    {
      id: "bt:airpods",
      name: "AirPods Pro",
      category: "Earbuds",
      transport: "Bluetooth",
      batteryPercent: 46,
      isCharging: false,
      isLow: false,
    },
    {
      id: "hidpp:046d:c547:1",
      name: "PRO X SUPERLIGHT",
      category: "Mouse",
      transport: "2.4GHz HID",
      batteryPercent: 82,
      isCharging: true,
      isLow: false,
    },
  ],
};

function iconForCategory(category: string) {
  switch (category) {
    case "Mouse":
      return Mouse;
    case "Keyboard":
      return Keyboard;
    case "Headset":
    case "Earbuds":
      return Headphones;
    case "Controller":
      return Gamepad2;
    default:
      return Bluetooth;
  }
}

function batteryColorClass(dev: WirelessBatteryDevice): string {
  if (dev.isCharging) return "text-cyan-400";
  if (dev.isLow) return "text-red-400";
  if (dev.batteryPercent < 50) return "text-amber-400";
  return "text-emerald-400";
}

function batteryBarColorClass(dev: WirelessBatteryDevice): string {
  if (dev.isCharging) return "bg-cyan-400";
  if (dev.isLow) return "bg-red-500";
  if (dev.batteryPercent < 50) return "bg-amber-400";
  return "bg-emerald-400";
}

function BatteryGlyph({ dev }: { dev: WirelessBatteryDevice }) {
  const cls = `w-4 h-4 ${batteryColorClass(dev)}`;
  if (dev.isCharging) return <BatteryCharging className={cls} />;
  if (dev.isLow) return <BatteryLow className={cls} />;
  if (dev.batteryPercent < 50) return <BatteryMedium className={cls} />;
  return <BatteryFull className={cls} />;
}

export function WirelessBatteryCard({
  previewMode,
  onNotify,
}: WirelessBatteryCardProps) {
  const { t } = useI18n();
  const wb = t.wirelessBattery;
  const [snapshot, setSnapshot] = useState<WirelessBatterySnapshot>(
    previewMode
      ? PREVIEW_SNAPSHOT
      : {
          enabled: true,
          showTaskbarBadge: true,
          devices: [],
          activeDeviceId: null,
          pinnedDeviceId: null,
          lowBatteryThreshold: 20,
          pollIntervalSecs: 45,
          hideWhenEmpty: false,
          lastUpdatedEpoch: 0,
        }
  );
  const [scanning, setScanning] = useState(false);
  const [saving, setSaving] = useState(false);
  const initRef = useRef(false);

  const loadSnapshot = useCallback(async () => {
    if (!isTauriRuntime()) {
      setSnapshot(PREVIEW_SNAPSHOT);
      return;
    }
    try {
      const snap = await invoke<WirelessBatterySnapshot>(
        "get_wireless_battery_snapshot"
      );
      setSnapshot(snap);
    } catch {
      // ignore
    }
  }, []);

  const triggerScan = useCallback(async () => {
    if (!isTauriRuntime()) {
      setSnapshot(PREVIEW_SNAPSHOT);
      return;
    }
    setScanning(true);
    try {
      const snap = await invoke<WirelessBatterySnapshot>(
        "scan_wireless_batteries"
      );
      setSnapshot(snap);
    } catch (e) {
      onNotify?.("error", String(e));
    } finally {
      setScanning(false);
    }
  }, [onNotify]);

  useEffect(() => {
    if (previewMode) return;
    if (!initRef.current) {
      initRef.current = true;
      loadSnapshot();
    }
    if (!isTauriRuntime()) return;
    let unlisten: (() => void) | null = null;
    listen<WirelessBatterySnapshot>("wireless-battery-updated", (event) => {
      setSnapshot(event.payload);
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      if (unlisten) unlisten();
    };
  }, [previewMode, loadSnapshot]);

  const applySettings = useCallback(
    async (patch: Partial<WirelessBatterySettings>) => {
      const next: WirelessBatterySettings = {
        enabled: patch.enabled ?? snapshot.enabled,
        showTaskbarBadge: patch.showTaskbarBadge ?? snapshot.showTaskbarBadge,
        pinnedDeviceId:
          patch.pinnedDeviceId !== undefined
            ? patch.pinnedDeviceId
            : snapshot.pinnedDeviceId,
        pollIntervalSecs: patch.pollIntervalSecs ?? snapshot.pollIntervalSecs,
        lowBatteryThreshold:
          patch.lowBatteryThreshold ?? snapshot.lowBatteryThreshold,
        hideWhenEmpty: patch.hideWhenEmpty ?? snapshot.hideWhenEmpty,
      };

      if (!isTauriRuntime()) {
        setSnapshot((prev) => ({
          ...prev,
          enabled: next.enabled,
          showTaskbarBadge: next.showTaskbarBadge,
          pinnedDeviceId: next.pinnedDeviceId,
          pollIntervalSecs: next.pollIntervalSecs,
          lowBatteryThreshold: next.lowBatteryThreshold,
          hideWhenEmpty: next.hideWhenEmpty,
        }));
        return;
      }

      setSaving(true);
      try {
        const updated = await invoke<WirelessBatterySnapshot>(
          "update_wireless_battery_settings",
          { settings: next }
        );
        setSnapshot(updated);
      } catch (e) {
        onNotify?.("error", String(e));
      } finally {
        setSaving(false);
      }
    },
    [snapshot, onNotify]
  );

  const activeDevice =
    snapshot.devices.find((d) => d.id === snapshot.activeDeviceId) ??
    snapshot.devices[0] ??
    null;

  const badgeAccent = !activeDevice
    ? "#94A3B8"
    : activeDevice.isCharging
      ? "#22D3EE"
      : activeDevice.isLow
        ? "#EF4444"
        : activeDevice.batteryPercent < 50
          ? "#F59E0B"
          : "#10B981";

  return (
    <div className="glass-panel rounded-2xl p-5 space-y-4">
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          {/* Live Taskbar Tray Icon Preview */}
          <div
            className="w-10 h-10 rounded-xl bg-[#0C0E12] flex flex-col items-center justify-center shrink-0 select-none"
            style={{
              border: `1.5px solid ${snapshot.enabled ? badgeAccent : "#3F3F46"}`,
              opacity: snapshot.enabled ? 1 : 0.45,
            }}
            title={wb.trayPreviewLabel}
          >
            <span className="font-mono text-[13px] font-bold leading-none text-zinc-50 tracking-tight">
              {activeDevice ? activeDevice.batteryPercent : "--"}
            </span>
            <div className="w-6 h-1 rounded-full bg-zinc-800 mt-1 overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${activeDevice ? activeDevice.batteryPercent : 0}%`,
                  backgroundColor: badgeAccent,
                }}
              />
            </div>
          </div>

          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-[15px] font-semibold text-zinc-100">
                {wb.title}
              </h2>
              <span
                className={`text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-md border ${
                  snapshot.enabled
                    ? "bg-emerald-500/10 text-emerald-300 border-emerald-500/25"
                    : "bg-white/[0.04] text-zinc-400 border-white/[0.08]"
                }`}
              >
                {snapshot.enabled ? wb.trayActive : wb.trayOff}
              </span>
            </div>
            <p className="text-[12px] text-zinc-400 mt-0.5">{wb.subtitle}</p>
            <p className="text-[10.5px] text-zinc-500 mt-1 flex items-center gap-1.5">
              <Radio className="w-3 h-3 text-cyan-400/80" />
              <span>{wb.supportedProtocols}</span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={triggerScan}
            disabled={scanning}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[12px] font-medium bg-white/[0.04] hover:bg-white/[0.09] text-zinc-200 border border-white/[0.08] transition-colors cursor-pointer"
          >
            {scanning ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            <span>{scanning ? wb.scanning : wb.rescan}</span>
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={() => applySettings({ enabled: !snapshot.enabled })}
            className={`px-3 py-1.5 rounded-xl text-[12px] font-semibold border transition-colors cursor-pointer ${
              snapshot.enabled
                ? "bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border-emerald-500/30"
                : "bg-white/[0.04] hover:bg-white/[0.08] text-zinc-300 border-white/[0.08]"
            }`}
          >
            {snapshot.enabled ? wb.trayEnabled : wb.trayOff}
          </button>
        </div>
      </div>

      {/* Detected Wireless Devices */}
      {snapshot.devices.length === 0 ? (
        <div className="rounded-xl px-4 py-5 text-center text-[12px] text-zinc-500 bg-white/[0.02] border border-white/[0.05]">
          {wb.emptyState}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {snapshot.devices.map((dev) => {
            const CatIcon = iconForCategory(dev.category);
            const isPinned = snapshot.pinnedDeviceId === dev.id;
            const isActiveInTray = snapshot.activeDeviceId === dev.id;
            return (
              <div
                key={dev.id}
                className={`rounded-xl px-3.5 py-3 bg-white/[0.02] border transition-colors space-y-2.5 ${
                  isActiveInTray && snapshot.enabled
                    ? "border-emerald-500/30 bg-emerald-500/[0.03]"
                    : "border-white/[0.06]"
                }`}
              >
                <div className="flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-white/[0.04] border border-white/[0.07] flex items-center justify-center text-zinc-200 shrink-0">
                      <CatIcon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium text-zinc-100 truncate">
                        {dev.name}
                      </div>
                      <div className="flex items-center gap-1.5 text-[11px] text-zinc-500">
                        <span>{dev.transport}</span>
                        {dev.isCharging && (
                          <span className="inline-flex items-center gap-0.5 text-cyan-400">
                            <Zap className="w-3 h-3" />
                            {wb.charging}
                          </span>
                        )}
                        {dev.isLow && !dev.isCharging && (
                          <span className="text-red-400 font-medium">
                            • {wb.lowBattery}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <div className="flex items-center gap-1">
                      <BatteryGlyph dev={dev} />
                      <span
                        className={`font-mono text-[14px] font-bold ${batteryColorClass(dev)}`}
                      >
                        {dev.batteryPercent}%
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        applySettings({
                          pinnedDeviceId: isPinned ? null : dev.id,
                        })
                      }
                      title={isPinned ? wb.autoLowest : wb.pinToTaskbar}
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10.5px] font-medium border transition-colors cursor-pointer ${
                        isPinned
                          ? "bg-cyan-500/15 text-cyan-300 border-cyan-500/30"
                          : "bg-white/[0.03] hover:bg-white/[0.08] text-zinc-400 hover:text-zinc-200 border-white/[0.07]"
                      }`}
                    >
                      <Pin className="w-3 h-3" />
                      <span>{isPinned ? wb.pinned : wb.pinToTaskbar}</span>
                    </button>
                  </div>
                </div>

                {/* Progress bar */}
                <div className="h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${batteryBarColorClass(dev)}`}
                    style={{ width: `${dev.batteryPercent}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Compact Tray Settings Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/[0.06] text-[12px]">
        <div className="flex flex-wrap items-center gap-4">
          <label className="inline-flex items-center gap-2 text-zinc-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={snapshot.showTaskbarBadge}
              onChange={(e) =>
                applySettings({ showTaskbarBadge: e.target.checked })
              }
              className="accent-emerald-500 rounded cursor-pointer"
            />
            <span>{wb.showTaskbarBadge}</span>
          </label>

          <label className="inline-flex items-center gap-2 text-zinc-400 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={snapshot.hideWhenEmpty}
              onChange={(e) =>
                applySettings({ hideWhenEmpty: e.target.checked })
              }
              className="accent-emerald-500 rounded cursor-pointer"
            />
            <span>{wb.hideWhenEmpty}</span>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {snapshot.pinnedDeviceId && (
            <button
              type="button"
              onClick={() => applySettings({ pinnedDeviceId: null })}
              className="text-[11.5px] text-cyan-400 hover:text-cyan-300 underline underline-offset-2 cursor-pointer"
            >
              {wb.autoLowest}
            </button>
          )}

          <div className="flex items-center gap-1.5 text-zinc-400">
            <span>{wb.lowThreshold}:</span>
            <select
              value={snapshot.lowBatteryThreshold}
              onChange={(e) =>
                applySettings({ lowBatteryThreshold: Number(e.target.value) })
              }
              className="bg-zinc-900 border border-white/[0.1] rounded-lg px-2 py-1 text-[11.5px] text-zinc-200 focus:outline-none focus:border-emerald-500/40"
            >
              {[15, 20, 25, 30].map((v) => (
                <option key={v} value={v}>
                  {v}%
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1.5 text-zinc-400">
            <span>{wb.pollInterval}:</span>
            <select
              value={snapshot.pollIntervalSecs}
              onChange={(e) =>
                applySettings({ pollIntervalSecs: Number(e.target.value) })
              }
              className="bg-zinc-900 border border-white/[0.1] rounded-lg px-2 py-1 text-[11.5px] text-zinc-200 focus:outline-none focus:border-emerald-500/40"
            >
              {[15, 30, 45, 60, 120].map((v) => (
                <option key={v} value={v}>
                  {v}s
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>
    </div>
  );
}
