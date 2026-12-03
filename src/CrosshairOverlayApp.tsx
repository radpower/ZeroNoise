import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { CrosshairSvg, DEFAULT_CROSSHAIR } from "./components/CrosshairSvg";
import type { CrosshairSettings, ProfilesStateSnapshot } from "./types/system";

const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export function CrosshairOverlayApp() {
  const [settings, setSettings] = useState<CrosshairSettings>(DEFAULT_CROSSHAIR);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let mounted = true;
    const unlisteners: Array<() => void> = [];

    const fetchInitial = (attempt = 0) => {
      invoke<ProfilesStateSnapshot>("get_profiles_state")
        .then((snap) => {
          if (mounted && snap.preferences.crosshair) {
            setSettings({ ...DEFAULT_CROSSHAIR, ...snap.preferences.crosshair });
          }
        })
        .catch(() => {
          if (mounted && attempt < 4) {
            window.setTimeout(() => fetchInitial(attempt + 1), 400 * (attempt + 1));
          }
        });
    };
    fetchInitial(0);

    const onVisibility = () => {
      if (!document.hidden) fetchInitial(0);
    };
    document.addEventListener("visibilitychange", onVisibility);

    // Listen on both global event bus and this specific webview window
    listen<CrosshairSettings>("crosshair-settings-changed", (event) => {
      if (mounted) {
        setSettings({ ...DEFAULT_CROSSHAIR, ...event.payload });
      }
    }).then((fn) => {
      if (mounted) unlisteners.push(fn);
      else fn();
    });

    getCurrentWebviewWindow()
      .listen<CrosshairSettings>("crosshair-settings-changed", (event) => {
        if (mounted) {
          setSettings({ ...DEFAULT_CROSSHAIR, ...event.payload });
        }
      })
      .then((fn) => {
        if (mounted) unlisteners.push(fn);
        else fn();
      });

    return () => {
      mounted = false;
      document.removeEventListener("visibilitychange", onVisibility);
      for (const fn of unlisteners) fn();
    };
  }, []);

  return (
    <div className="w-full h-full flex items-center justify-center bg-transparent pointer-events-none select-none overflow-hidden">
      <CrosshairSvg settings={settings} size={260} />
    </div>
  );
}
