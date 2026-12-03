import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { CrosshairSvg, DEFAULT_CROSSHAIR } from "./components/CrosshairSvg";
import type { CrosshairSettings, ProfilesStateSnapshot } from "./types/system";

const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export function CrosshairOverlayApp() {
  const [settings, setSettings] = useState<CrosshairSettings>(DEFAULT_CROSSHAIR);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let mounted = true;
    let unlisten: (() => void) | null = null;

    invoke<ProfilesStateSnapshot>("get_profiles_state")
      .then((snap) => {
        if (mounted && snap.preferences.crosshair) {
          setSettings(snap.preferences.crosshair);
        }
      })
      .catch(() => {});

    listen<CrosshairSettings>("crosshair-settings-changed", (event) => {
      if (mounted) {
        setSettings(event.payload);
      }
    }).then((fn) => {
      unlisten = fn;
    });

    return () => {
      mounted = false;
      if (unlisten) unlisten();
    };
  }, []);

  return (
    <div className="w-full h-full flex items-center justify-center bg-transparent pointer-events-none select-none overflow-hidden">
      <CrosshairSvg settings={settings} size={260} />
    </div>
  );
}
