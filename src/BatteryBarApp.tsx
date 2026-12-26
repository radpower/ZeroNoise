import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  Bluetooth,
  Gamepad2,
  Headphones,
  Keyboard,
  Mouse,
} from "lucide-react";
import type {
  WirelessBatteryDevice,
  WirelessBatterySnapshot,
} from "./types/system";

function DeviceIcon({ category }: { category: string }) {
  const cls = "w-[13px] h-[13px] text-white/80 shrink-0";
  switch (category) {
    case "Mouse":
      return <Mouse className={cls} strokeWidth={1.75} />;
    case "Keyboard":
      return <Keyboard className={cls} strokeWidth={1.75} />;
    case "Headset":
    case "Earbuds":
      return <Headphones className={cls} strokeWidth={1.75} />;
    case "Controller":
      return <Gamepad2 className={cls} strokeWidth={1.75} />;
    default:
      return <Bluetooth className={cls} strokeWidth={1.75} />;
  }
}

/** Crisp Windows 11 Fluent horizontal battery SVG with proportional fill and charging bolt */
function FluentBatteryIcon({
  percent,
  isCharging,
  isLow,
}: {
  percent: number;
  isCharging: boolean;
  isLow: boolean;
}) {
  const clamped = Math.max(0, Math.min(100, percent));
  // Inner fill area: x=2.2, max width=11.6
  const fillWidth = Math.max(clamped > 0 ? 1.4 : 0, (11.6 * clamped) / 100);

  const fillColor = isCharging
    ? "#34D399" // Emerald-400 when charging
    : isLow
      ? "#F87171" // Red-400 when low
      : clamped < 30
        ? "#FBBF24" // Amber-400 when getting low
        : "rgba(255, 255, 255, 0.92)"; // Native Windows 11 white

  const strokeColor =
    isLow && !isCharging ? "rgba(248, 113, 113, 0.9)" : "rgba(255, 255, 255, 0.72)";

  return (
    <svg
      width="19"
      height="11"
      viewBox="0 0 19 11"
      fill="none"
      className="shrink-0"
      aria-hidden="true"
    >
      {/* Battery body outline */}
      <rect
        x="0.75"
        y="1"
        width="14.5"
        height="9"
        rx="2"
        stroke={strokeColor}
        strokeWidth="1.15"
      />
      {/* Proportional charge fill */}
      {fillWidth > 0 && (
        <rect
          x="2.2"
          y="2.45"
          width={fillWidth}
          height="6.1"
          rx="0.9"
          fill={fillColor}
        />
      )}
      {/* Battery positive terminal */}
      <path
        d="M16.5 3.6C17.15 3.6 17.6 4.05 17.6 4.7V6.3C17.6 6.95 17.15 7.4 16.5 7.4V3.6Z"
        fill={strokeColor}
      />
      {/* Crisp charging bolt overlay */}
      {isCharging && (
        <path
          d="M8.8 1.6L5.8 5.9H8.1L7.2 9.4L10.3 5.1H8.0L8.8 1.6Z"
          fill="#09090B"
          stroke="#FFFFFF"
          strokeWidth="0.6"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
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

    // Ensure initial background scan result is reflected immediately
    timers.push(window.setTimeout(fetchLatest, 1500));
    timers.push(window.setTimeout(fetchLatest, 3500));

    return () => {
      cancelled = true;
      timers.forEach((id) => window.clearTimeout(id));
      if (unlisten) unlisten();
    };
  }, []);

  const devices = snap?.devices ?? [];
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
      style={{
        fontFamily:
          '"Segoe UI Variable Text", "Segoe UI", "Plus Jakarta Sans", system-ui, sans-serif',
      }}
      className="w-screen h-screen flex items-center justify-end select-none bg-transparent cursor-default"
    >
      {/* Native Windows 11 Fluent tray item: transparent at rest, subtle acrylic hover */}
      <div className="h-[34px] px-2 rounded-[4px] bg-transparent hover:bg-white/[0.07] active:bg-white/[0.04] flex items-center gap-2.5 transition-colors duration-150">
        {ordered.length === 0 ? (
          <div
            className="flex items-center gap-1.5 text-white/60"
            title="ZeroNoise Wireless Battery — No wireless devices detected (Right-click to refresh)"
          >
            <Bluetooth className="w-[13px] h-[13px]" strokeWidth={1.75} />
            <span className="text-[12px] font-medium tabular-nums leading-none">
              --%
            </span>
          </div>
        ) : (
          ordered.map((dev, idx) => (
            <div
              key={dev.id}
              className={`flex items-center gap-1.5 ${
                idx > 0 ? "pl-2.5 border-l border-white/[0.12]" : ""
              }`}
              title={`${dev.name} — ${dev.batteryPercent}% (${dev.transport})${
                dev.isCharging ? " • Charging" : ""
              } · Right-click to refresh`}
            >
              <DeviceIcon category={dev.category} />
              <FluentBatteryIcon
                percent={dev.batteryPercent}
                isCharging={dev.isCharging}
                isLow={dev.isLow}
              />
              <span
                className="text-[12px] font-medium tabular-nums leading-none tracking-[-0.01em]"
                style={{
                  color:
                    dev.isLow && !dev.isCharging
                      ? "#FCA5A5"
                      : "rgba(255, 255, 255, 0.92)",
                }}
              >
                {dev.batteryPercent}%
              </span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
