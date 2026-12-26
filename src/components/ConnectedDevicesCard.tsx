import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Camera,
  Gamepad2,
  Headphones,
  Keyboard,
  Loader2,
  Monitor,
  Mouse,
  RefreshCw,
  Usb,
} from "lucide-react";
import type { ConnectedDeviceInfo } from "../types/system";

interface ConnectedDevicesCardProps {
  previewMode?: boolean;
}

const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

const PREVIEW_DEVICES: ConnectedDeviceInfo[] = [
  { name: "OZDSP25FHD", category: "Monitor", detail: "Display (WAM EDID)" },
  { name: "G502 HERO Gaming Mouse", category: "Mouse", detail: "Connected via USB" },
  { name: "MSI GK30 Gaming Keyboard", category: "Keyboard", detail: "Connected via USB" },
  { name: "Logitech PRO X Gaming Headset", category: "Audio", detail: "Audio Device" },
];

export function ConnectedDevicesCard({ previewMode }: ConnectedDevicesCardProps) {
  const [devices, setDevices] = useState<ConnectedDeviceInfo[]>(
    previewMode ? PREVIEW_DEVICES : []
  );
  const [loading, setLoading] = useState(false);

  const loadDevices = useCallback(async () => {
    if (!isTauriRuntime()) {
      setDevices(PREVIEW_DEVICES);
      return;
    }
    setLoading(true);
    try {
      const list = await invoke<ConnectedDeviceInfo[]>("list_connected_devices");
      setDevices(list);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  const hasLoadedRef = useRef(false);

  useEffect(() => {
    if (!previewMode && !hasLoadedRef.current) {
      hasLoadedRef.current = true;
      loadDevices();
    }
  }, [previewMode, loadDevices]);

  const iconFor = (cat: string) => {
    switch (cat) {
      case "Monitor":
        return Monitor;
      case "Mouse":
        return Mouse;
      case "Keyboard":
        return Keyboard;
      case "Audio":
        return Headphones;
      case "Controller":
        return Gamepad2;
      case "Camera":
        return Camera;
      default:
        return Usb;
    }
  };

  return (
    <div className="glass-panel rounded-2xl p-5 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Usb className="w-4.5 h-4.5 text-cyan-400" />
          <div>
            <h2 className="text-[15px] font-semibold text-zinc-100">
              Connected Monitors &amp; Gaming Peripherals
            </h2>
            <p className="text-[12px] text-zinc-400">
              Hardware model names read directly from monitor EDID &amp; USB
              firmware descriptors.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={loadDevices}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[12px] font-medium bg-white/[0.04] hover:bg-white/[0.09] text-zinc-200 border border-white/[0.08] transition-colors cursor-pointer"
        >
          {loading ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400" />
          ) : (
            <RefreshCw className="w-3.5 h-3.5" />
          )}
          <span>Rescan</span>
        </button>
      </div>

      {devices.length === 0 ? (
        <div className="rounded-xl px-4 py-5 text-center text-[12.5px] text-zinc-500 bg-white/[0.02] border border-white/[0.05]">
          {loading
            ? "Scanning connected monitors & USB peripherals..."
            : "No named hardware peripherals detected."}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {devices.map((dev, idx) => {
            const Icon = iconFor(dev.category);
            return (
              <div
                key={`${dev.category}-${dev.name}-${idx}`}
                className="rounded-xl px-3.5 py-2.5 bg-white/[0.02] border border-white/[0.06] flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-white/[0.04] border border-white/[0.07] flex items-center justify-center text-emerald-400 shrink-0">
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium text-zinc-100 truncate">
                      {dev.name}
                    </div>
                    <div className="text-[11px] text-zinc-500 truncate">
                      {dev.detail}
                    </div>
                  </div>
                </div>
                <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-md bg-white/[0.05] text-zinc-300 border border-white/[0.07] shrink-0">
                  {dev.category}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
