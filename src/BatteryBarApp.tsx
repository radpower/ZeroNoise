import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  Bluetooth,
  Gamepad2,
  Headphones,
  Keyboard,
  Mouse,
  Zap,
} from "lucide-react";
import type {
  WirelessBatteryDevice,
  WirelessBatterySnapshot,
} from "./types/system";

function iconFor(category: string) {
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

function colorFor(dev: WirelessBatteryDevice): string {
  if (dev.isCharging) return "#22D3EE";
  if (dev.isLow) return "#EF4444";
  if (dev.batteryPercent < 50) return "#F59E0B";
  return "#10B981";
}

export function BatteryBarApp() {
  const [snap, setSnap] = useState<WirelessBatterySnapshot | null>(null);

  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | null = null;
    const timers: number[] = [];

    const fetchLatest = () => {
      invoke<WirelessBatterySnapshot>("get_wireless_battery_snapshot")
        .then((s) => {
          if (!cancelled) setSnap(s);
        })
        .catch(() => {});
    };

    // Register event listener BEFORE initial fetch so we never miss the first scan emit
    listen<WirelessBatterySnapshot>("wireless-battery-updated", (event) => {
      if (!cancelled) setSnap(event.payload);
    })
      .then((fn) => {
        if (cancelled) {
          fn();
        } else {
          unlisten = fn;
          fetchLatest();
        }
      })
      .catch(() => {
        fetchLatest();
      });

    // Follow-up sync after initial background HID/Bluetooth scan finishes (~2-4s)
    timers.push(window.setTimeout(fetchLatest, 2000));
    timers.push(window.setTimeout(fetchLatest, 4500));

    return () => {
      cancelled = true;
      timers.forEach((id) => window.clearTimeout(id));
      if (unlisten) unlisten();
    };
  }, []);

  const devices = snap?.devices ?? [];
  // Prioritize pinned device first, then lowest battery devices (up to 3 badges)
  const ordered: WirelessBatteryDevice[] = (() => {
    if (devices.length === 0) return [];
    const pinId = snap?.pinnedDeviceId;
    if (!pinId) return devices.slice(0, 3);
    const pinned = devices.find((d) => d.id === pinId);
    const rest = devices.filter((d) => d.id !== pinId);
    return pinned ? [pinned, ...rest].slice(0, 3) : devices.slice(0, 3);
  })();

  const handleClick = () => {
    invoke("open_main_window").catch(() => {});
  };

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    invoke("scan_wireless_batteries").catch(() => {});
  };

  return (
    <div
      onClick={handleClick}
      onContextMenu={handleContextMenu}
      className="w-screen h-screen flex items-center justify-end pr-0.5 select-none bg-transparent cursor-pointer"
    >
      <div className="h-[30px] px-2 rounded-lg bg-[#14161B]/92 hover:bg-[#1C1F26]/95 border border-white/[0.10] flex items-center gap-2 transition-colors">
        {ordered.length === 0 ? (
          <div
            className="flex items-center gap-1.5 text-zinc-400"
            title="ZeroNoise Wireless Battery — No devices detected (Right-click to rescan)"
          >
            <Bluetooth className="w-3.5 h-3.5 text-zinc-400" />
            <span className="font-mono text-[11.5px] font-semibold leading-none">
              --%
            </span>
          </div>
        ) : (
          ordered.map((dev, idx) => {
            const Icon = iconFor(dev.category);
            const accent = colorFor(dev);
            return (
              <div
                key={dev.id}
                className={`flex items-center gap-1 ${
                  idx > 0 ? "pl-2 border-l border-white/[0.08]" : ""
                }`}
                title={`${dev.name}: ${dev.batteryPercent}% (${dev.transport})${
                  dev.isCharging ? " ⚡" : ""
                }`}
              >
                <Icon
                  className="w-3.5 h-3.5 shrink-0"
                  style={{ color: accent }}
                />
                <span
                  className="font-mono text-[11.5px] font-bold leading-none tracking-tight"
                  style={{ color: dev.isLow && !dev.isCharging ? "#FCA5A5" : "#F4F4F5" }}
                >
                  {dev.batteryPercent}%
                </span>
                {dev.isCharging && (
                  <Zap className="w-2.5 h-2.5 text-cyan-400 shrink-0" />
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
