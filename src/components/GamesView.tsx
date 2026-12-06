import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { invoke } from "@tauri-apps/api/core";
import {
  Clock,
  Crosshair,
  FolderPlus,
  Gamepad2,
  History,
  ImagePlus,
  Loader2,
  Monitor,
  Play,
  Radar,
  Search,
  ShieldCheck,
  Sliders,
  Sparkles,
  Star,
  Thermometer,
  Trash2,
  X,
} from "lucide-react";
import { resizeImageFileToDataUrl } from "../utils/imageResize";
import type {
  DisplayModePreset,
  FamousGameCatalogItem,
  FocusModeStatus,
  GameEntry,
  GameSessionRecord,
  GamingBoostStatus,
  LaunchGameResult,
  PickedGameExecutable,
  ScanGamesResult,
  UserProfile,
} from "../types/system";

interface GamesViewProps {
  profiles: UserProfile[];
  activeTrigger: string | null;
  previewGames?: GameEntry[];
  onLaunched: (
    focus: FocusModeStatus,
    boost: GamingBoostStatus,
    message: string
  ) => void;
  onNotify: (kind: "success" | "info" | "error", text: string) => void;
}

const CROSSHAIR_GAME_PRESETS = [
  "Current Custom",
  "CS2 Pro Static",
  "VALORANT Cyan Dot",
  "T-Shape Headshot",
  "Sniper Circle + Dot",
  "Tactical Chevron",
  "Neon X-Cross",
];

const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export function GamesView({
  profiles,
  activeTrigger,
  previewGames,
  onLaunched,
  onNotify,
}: GamesViewProps) {
  const [games, setGames] = useState<GameEntry[]>(previewGames ?? []);
  const [loading, setLoading] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [addingCustom, setAddingCustom] = useState(false);
  const [launchingId, setLaunchingId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [failedCovers, setFailedCovers] = useState<Record<string, boolean>>({});

  // Top 100+ Famous Games Catalog drawer
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [catalog, setCatalog] = useState<FamousGameCatalogItem[]>([]);
  const [catalogQuery, setCatalogQuery] = useState("");

  // Per-Game Auto-Resolution presets & Recent Gaming Sessions history
  const [displayModes, setDisplayModes] = useState<DisplayModePreset[]>([]);
  const [sessions, setSessions] = useState<GameSessionRecord[]>([]);
  const [sessionsOpen, setSessionsOpen] = useState(false);
  const [expandedOptionsId, setExpandedOptionsId] = useState<string | null>(
    null
  );

  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const coverTargetGameIdRef = useRef<string | null>(null);

  const loadGames = useCallback(async () => {
    if (!isTauriRuntime()) return;
    setLoading(true);
    try {
      const [list, modes, sess] = await Promise.all([
        invoke<GameEntry[]>("list_games"),
        invoke<DisplayModePreset[]>("list_primary_display_modes").catch(
          () => [] as DisplayModePreset[]
        ),
        invoke<GameSessionRecord[]>("list_game_sessions").catch(
          () => [] as GameSessionRecord[]
        ),
      ]);
      setGames(list);
      setDisplayModes(modes);
      setSessions(sess);
    } catch {
      // ignore outside Tauri
    } finally {
      setLoading(false);
    }
  }, []);

  const handleAssignExtraOptions = async (
    game: GameEntry,
    launchArgs: string | null,
    vibranceBoost: number | null
  ) => {
    if (!isTauriRuntime()) {
      setGames((prev) =>
        prev.map((g) =>
          g.id === game.id ? { ...g, launchArgs, vibranceBoost } : g
        )
      );
      return;
    }
    try {
      const updated = await invoke<GameEntry[]>("set_game_extra_options", {
        gameId: game.id,
        launchArgs,
        vibranceBoost,
      });
      setGames(updated);
      onNotify("success", `Updated launch options for ${game.name}.`);
    } catch (err) {
      onNotify("error", String(err));
    }
  };

  const handleAssignCrosshairPreset = async (
    gameId: string,
    presetValue: string
  ) => {
    const preset = presetValue === "" ? null : presetValue;
    if (!isTauriRuntime()) {
      setGames((prev) =>
        prev.map((g) => (g.id === gameId ? { ...g, crosshairPreset: preset } : g))
      );
      return;
    }
    try {
      const updated = await invoke<GameEntry[]>("set_game_crosshair_preset", {
        gameId,
        preset,
      });
      setGames(updated);
      onNotify(
        "success",
        preset
          ? `Auto-crosshair '${preset}' linked (auto-restores on game exit).`
          : "Cleared per-game crosshair preset."
      );
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Could not save crosshair preset."
      );
    }
  };

  const handleAssignResolution = async (gameId: string, encoded: string) => {
    if (!isTauriRuntime()) return;
    let width: number | null = null;
    let height: number | null = null;
    let hz: number | null = null;
    if (encoded) {
      const [wStr, hStr, hzStr] = encoded.split("x");
      width = Number(wStr) || null;
      height = Number(hStr) || null;
      hz = Number(hzStr) || null;
    }
    try {
      const updated = await invoke<GameEntry[]>("set_game_display_override", {
        gameId,
        width,
        height,
        hz,
      });
      setGames(updated);
      onNotify(
        "success",
        width && height
          ? `Auto-display set to ${width}×${height}${hz ? ` @ ${hz}Hz` : ""} (auto-restores on exit).`
          : "Restored game display override to Native resolution."
      );
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Could not save resolution override."
      );
    }
  };

  const handleClearSessions = async () => {
    if (!isTauriRuntime()) return;
    try {
      const cleared = await invoke<GameSessionRecord[]>("clear_game_sessions");
      setSessions(cleared);
      onNotify("info", "Cleared recent gaming session history.");
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadGames();
  }, [loadGames]);

  const handleOpenCatalog = async () => {
    setCatalogOpen(true);
    if (catalog.length > 0 || !isTauriRuntime()) return;
    try {
      const list = await invoke<FamousGameCatalogItem[]>(
        "get_famous_games_catalog"
      );
      setCatalog(list);
    } catch {
      // ignore
    }
  };

  const handleScanGames = async () => {
    if (!isTauriRuntime() || scanning) return;
    setScanning(true);
    try {
      const res = await invoke<ScanGamesResult>("scan_installed_games");
      setGames(res.games);
      onNotify(
        "success",
        res.addedCount > 0
          ? `Detected ${res.addedCount} new game(s) across installed PC launchers!`
          : `Library synced (${res.totalGames} games total across Steam, Epic, Riot, Xbox, Battle.net, EA, Ubisoft & GOG).`
      );
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Could not scan installed games."
      );
    } finally {
      setScanning(false);
    }
  };

  const handleAddCustomGame = async () => {
    if (!isTauriRuntime() || addingCustom) return;
    setAddingCustom(true);
    try {
      const picked = await invoke<PickedGameExecutable | null>(
        "pick_game_executable"
      );
      if (!picked) return;
      const updated = await invoke<GameEntry[]>("add_custom_game", {
        name: picked.label,
        launchTarget: picked.fullPath,
        processName: picked.exeName,
        profileId: null,
        coverUrl: null,
      });
      setGames(updated);
      onNotify("success", `Added '${picked.label}' to your Game Library.`);
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Failed to add custom game."
      );
    } finally {
      setAddingCustom(false);
    }
  };

  const handleToggleFavorite = async (gameId: string) => {
    if (!isTauriRuntime()) {
      setGames((prev) =>
        prev.map((g) => (g.id === gameId ? { ...g, favorite: !g.favorite } : g))
      );
      return;
    }
    try {
      const updated = await invoke<GameEntry[]>("toggle_game_favorite", {
        gameId,
      });
      setGames(updated);
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Failed to toggle favorite."
      );
    }
  };

  const handleAssignProfile = async (gameId: string, profileId: string) => {
    if (!isTauriRuntime()) return;
    try {
      const updated = await invoke<GameEntry[]>("update_game_entry", {
        gameId,
        profileId: profileId === "" ? null : profileId,
        processName: null,
        coverUrl: null,
      });
      setGames(updated);
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Failed to link profile to game."
      );
    }
  };

  const handleTriggerCoverUpload = (gameId: string) => {
    coverTargetGameIdRef.current = gameId;
    coverInputRef.current?.click();
  };

  const handleCoverFileSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    const gameId = coverTargetGameIdRef.current;
    e.target.value = "";
    if (!file || !gameId || !isTauriRuntime()) return;

    try {
      const dataUrl = await resizeImageFileToDataUrl(file, 460, 215, 0.82);
      const target = games.find((g) => g.id === gameId);
      const updated = await invoke<GameEntry[]>("update_game_entry", {
        gameId,
        profileId: target?.profileId ?? null,
        processName: null,
        coverUrl: dataUrl,
      });
      setGames(updated);
      setFailedCovers((prev) => ({ ...prev, [gameId]: false }));
      onNotify("success", "Custom game cover updated.");
    } catch {
      onNotify("error", "Could not process selected cover image.");
    }
  };

  const handleRemoveGame = async (gameId: string) => {
    if (!isTauriRuntime()) return;
    try {
      const updated = await invoke<GameEntry[]>("remove_game_entry", {
        gameId,
      });
      setGames(updated);
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Failed to remove game."
      );
    }
  };

  const handleLaunchGame = async (gameId: string) => {
    if (!isTauriRuntime() || launchingId) return;
    setLaunchingId(gameId);
    try {
      const res = await invoke<LaunchGameResult>("launch_game_with_zeronoise", {
        gameId,
      });
      setGames((prev) =>
        prev.map((g) => (g.id === res.game.id ? res.game : g))
      );
      onLaunched(res.focusStatus, res.boostStatus, res.message);
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Failed to launch game."
      );
    } finally {
      setLaunchingId(null);
    }
  };

  const favoriteCount = useMemo(
    () => games.filter((g) => g.favorite).length,
    [games]
  );

  const filteredGames = useMemo(() => {
    const q = query.trim().toLowerCase();
    return games
      .filter((g) => (!onlyFavorites || g.favorite))
      .filter(
        (g) =>
          !q ||
          g.name.toLowerCase().includes(q) ||
          g.processName.toLowerCase().includes(q) ||
          g.source.toLowerCase().includes(q)
      )
      .sort((a, b) => Number(b.favorite) - Number(a.favorite));
  }, [games, query, onlyFavorites]);

  const filteredCatalog = useMemo(() => {
    const q = catalogQuery.trim().toLowerCase();
    if (!q) return catalog;
    return catalog.filter(
      (c) =>
        c.name.toLowerCase().includes(q) || c.exeName.toLowerCase().includes(q)
    );
  }, [catalog, catalogQuery]);

  const sourceBadge = (source: string) => {
    if (source === "steam") return "bg-sky-500/20 text-sky-200 border-sky-400/30";
    if (source === "epic") return "bg-violet-500/20 text-violet-200 border-violet-400/30";
    if (source === "riot") return "bg-rose-500/20 text-rose-200 border-rose-400/30";
    if (source === "xbox") return "bg-emerald-500/20 text-emerald-200 border-emerald-400/30";
    if (source === "battlenet") return "bg-blue-500/20 text-blue-200 border-blue-400/30";
    if (source === "ea") return "bg-orange-500/20 text-orange-200 border-orange-400/30";
    if (source === "ubisoft") return "bg-indigo-500/20 text-indigo-200 border-indigo-400/30";
    if (source === "gog") return "bg-fuchsia-500/20 text-fuchsia-200 border-fuchsia-400/30";
    return "bg-black/60 text-zinc-200 border-white/15";
  };

  const formatPlaytime = (secs: number) => {
    if (!secs || secs < 60) return null;
    const mins = Math.round(secs / 60);
    if (mins < 60) return `${mins}m played`;
    return `${(mins / 60).toFixed(1)}h played`;
  };

  return (
    <section
      key="games"
      className="animate-view-enter max-w-4xl mx-auto space-y-6 pb-8"
    >
      <input
        ref={coverInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={handleCoverFileSelected}
        className="hidden"
      />

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight text-zinc-100">
            Game Library
          </h1>
          <p className="text-[13px] text-zinc-400 mt-0.5">
            Launch Steam, Epic, Riot, or custom games with automatic ZeroNoise
            profiles.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleScanGames}
            disabled={scanning}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-[12.5px] font-semibold bg-emerald-500 hover:bg-emerald-400 text-zinc-950 transition-all cursor-pointer disabled:opacity-60"
          >
            {scanning ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Radar className="w-3.5 h-3.5" />
            )}
            <span>{scanning ? "Scanning..." : "Scan Games"}</span>
          </button>

          <button
            type="button"
            onClick={handleAddCustomGame}
            disabled={addingCustom}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-[12.5px] font-medium bg-white/[0.05] hover:bg-white/[0.1] text-zinc-100 border border-white/[0.08] transition-all cursor-pointer disabled:opacity-60"
          >
            {addingCustom ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <FolderPlus className="w-3.5 h-3.5" />
            )}
            <span>Add .exe</span>
          </button>

          <button
            type="button"
            onClick={() => setSessionsOpen((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-[12px] font-medium border transition-all cursor-pointer ${
              sessionsOpen
                ? "bg-cyan-500/15 text-cyan-300 border-cyan-500/30"
                : "bg-white/[0.03] hover:bg-white/[0.08] text-zinc-300 border-white/[0.07]"
            }`}
          >
            <History className="w-3.5 h-3.5 text-cyan-400" />
            <span>Sessions ({sessions.length})</span>
          </button>

          <button
            type="button"
            onClick={handleOpenCatalog}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-[12px] font-medium bg-white/[0.03] hover:bg-white/[0.08] text-zinc-300 border border-white/[0.07] transition-all cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            <span>130+ DB</span>
          </button>
        </div>
      </div>

      {/* Collapsible Recent Gaming Sessions History */}
      {sessionsOpen && (
        <div className="glass-panel rounded-2xl p-4 space-y-3 animate-view-enter">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-cyan-400" />
              <h2 className="text-[13.5px] font-semibold text-zinc-100">
                Recent Gaming Sessions
              </h2>
            </div>
            {sessions.length > 0 && (
              <button
                type="button"
                onClick={handleClearSessions}
                className="text-[11px] text-zinc-400 hover:text-rose-300 cursor-pointer"
              >
                Clear history
              </button>
            )}
          </div>

          {sessions.length === 0 ? (
            <div className="text-[12px] text-zinc-500 py-3 text-center">
              No completed gaming sessions recorded yet. Launch any game via
              ZeroNoise or Auto-Trigger to log duration, peak GPU temperature &amp;
              peak RAM.
            </div>
          ) : (
            <div className="rounded-xl bg-white/[0.02] border border-white/[0.06] divide-y divide-white/[0.05] max-h-[240px] overflow-y-auto">
              {sessions.map((s) => {
                const mins = Math.max(1, Math.round(s.durationSecs / 60));
                const durLabel =
                  mins >= 60
                    ? `${Math.floor(mins / 60)}h ${mins % 60}m`
                    : `${mins}m`;
                const endedEpoch = Number(s.endedAt);
                const dateLabel = Number.isFinite(endedEpoch) && endedEpoch > 0
                  ? new Date(endedEpoch * 1000).toLocaleString(undefined, {
                      month: "short",
                      day: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    })
                  : "";
                return (
                  <div
                    key={s.id}
                    className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[12px]"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-semibold text-zinc-100 truncate">
                        {s.gameName}
                      </span>
                      <span className="text-[10.5px] font-mono text-zinc-500">
                        {dateLabel}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 font-mono text-[11.5px] text-zinc-300">
                      <span className="inline-flex items-center gap-1 text-emerald-300">
                        <Clock className="w-3 h-3" />
                        {durLabel}
                      </span>
                      {s.peakGpuTemp !== null && (
                        <span className="inline-flex items-center gap-1 text-amber-300">
                          <Thermometer className="w-3 h-3" />
                          Peak {s.peakGpuTemp}°C
                        </span>
                      )}
                      {s.peakRamPercent !== null && (
                        <span className="text-cyan-300">
                          RAM {s.peakRamPercent.toFixed(0)}%
                        </span>
                      )}
                      {s.restoredResolution && (
                        <span className="inline-flex items-center gap-1 text-zinc-400">
                          <Monitor className="w-3 h-3" />
                          Restored {s.restoredResolution}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Search + Filter Bar */}
      {games.length > 0 && (
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={`Search across ${games.length} game(s)...`}
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-white/[0.03] border border-white/[0.07] text-[12.5px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500/50 transition-colors"
            />
          </div>

          <div className="inline-flex items-center p-1 rounded-xl bg-white/[0.03] border border-white/[0.07]">
            <button
              type="button"
              onClick={() => setOnlyFavorites(false)}
              className={`px-3 py-1 rounded-lg text-[11.5px] font-medium transition-colors cursor-pointer ${
                !onlyFavorites
                  ? "bg-white/[0.08] text-zinc-100"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              All ({games.length})
            </button>
            <button
              type="button"
              onClick={() => setOnlyFavorites(true)}
              className={`inline-flex items-center gap-1 px-3 py-1 rounded-lg text-[11.5px] font-medium transition-colors cursor-pointer ${
                onlyFavorites
                  ? "bg-amber-500/15 text-amber-300"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <Star className="w-3 h-3 fill-current" />
              <span>Favorites ({favoriteCount})</span>
            </button>
          </div>
        </div>
      )}

      {/* Games Grid with Official Artwork & OLED Fade */}
      {loading && games.length === 0 ? (
        <div className="glass-panel rounded-2xl p-10 text-center text-[13px] text-zinc-500">
          Loading game library...
        </div>
      ) : filteredGames.length === 0 ? (
        <div className="glass-panel rounded-2xl p-10 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center mx-auto text-emerald-400">
            <Gamepad2 className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-[15px] font-semibold text-zinc-100">
              {games.length === 0
                ? "Your Game Library is empty"
                : onlyFavorites
                ? "No favorite games pinned yet"
                : "No games match your search"}
            </h2>
            <p className="text-[12.5px] text-zinc-400 mt-1 max-w-md mx-auto">
              Click <strong>Scan Steam / Epic / Riot</strong> to import
              installed games with official Top 100+ covers, or add any local{" "}
              <code>.exe</code>.
            </p>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredGames.map((game) => {
            const isRunning =
              Boolean(activeTrigger) &&
              game.processName.toLowerCase() === activeTrigger?.toLowerCase();
            const isLaunching = launchingId === game.id;
            const hasCover = Boolean(game.coverUrl) && !failedCovers[game.id];

            return (
              <div
                key={game.id}
                className={`group relative rounded-2xl overflow-hidden glass-panel glass-panel-hover flex flex-col justify-between min-h-[214px] ${
                  isRunning
                    ? "border-emerald-500/45 shadow-lg shadow-emerald-500/15"
                    : ""
                }`}
              >
                {/* Cinematic Artwork Layer with OLED Bottom Fade */}
                <div className="absolute inset-0 pointer-events-none overflow-hidden">
                  {hasCover ? (
                    <img
                      src={game.coverUrl!}
                      alt={game.name}
                      loading="lazy"
                      onError={() =>
                        setFailedCovers((prev) => ({
                          ...prev,
                          [game.id]: true,
                        }))
                      }
                      className="w-full h-full object-cover object-center opacity-65 group-hover:opacity-80 group-hover:scale-105 transition-all duration-500 ease-out"
                    />
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-emerald-950/50 via-[#0E0E13] to-cyan-950/40 flex items-center justify-end pr-6 pb-8">
                      <span
                        className="text-7xl font-bold text-white/[0.04] select-none"
                        style={{ fontFamily: "var(--font-display)" }}
                      >
                        {game.name.slice(0, 2).toUpperCase()}
                      </span>
                    </div>
                  )}

                  {/* Multi-stop cinematic OLED fade */}
                  <div className="absolute inset-0 bg-gradient-to-t from-[#09090B] via-[#09090B]/80 to-[#09090B]/15" />
                  <div className="absolute inset-0 bg-gradient-to-r from-[#09090B]/70 via-transparent to-transparent" />
                </div>

                {/* Top Overlay Bar: Source Badge + Favorite & Actions */}
                <div className="relative z-10 flex items-center justify-between px-4 pt-3.5">
                  <div className="flex items-center gap-2">
                    <span
                      className={`text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-md border backdrop-blur-md ${sourceBadge(
                        game.source
                      )}`}
                    >
                      {game.source}
                    </span>
                    {game.customResWidth && game.customResHeight && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded-md bg-cyan-500/15 text-cyan-300 border border-cyan-400/30 backdrop-blur-md">
                        <Monitor className="w-2.5 h-2.5" />
                        {game.customResWidth}×{game.customResHeight}
                        {game.customResHz ? ` · ${game.customResHz}Hz` : ""}
                      </span>
                    )}
                    {game.crosshairPreset && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-400/30 backdrop-blur-md">
                        <Crosshair className="w-2.5 h-2.5" />
                        {game.crosshairPreset}
                      </span>
                    )}
                    {isRunning && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 border border-emerald-400/35 backdrop-blur-md">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                        Running
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleToggleFavorite(game.id)}
                      title={
                        game.favorite
                          ? "Remove from favorites"
                          : "Pin to favorites"
                      }
                      className={`p-1.5 rounded-lg backdrop-blur-md border transition-all cursor-pointer ${
                        game.favorite
                          ? "bg-amber-500/20 text-amber-300 border-amber-400/35 opacity-100"
                          : "bg-black/60 text-zinc-400 hover:text-amber-300 border-white/10 opacity-0 group-hover:opacity-100"
                      }`}
                    >
                      <Star
                        className={`w-3.5 h-3.5 ${
                          game.favorite ? "fill-current" : ""
                        }`}
                      />
                    </button>

                    <button
                      type="button"
                      onClick={() => handleTriggerCoverUpload(game.id)}
                      title="Set custom cover image"
                      className="p-1.5 rounded-lg bg-black/60 backdrop-blur-md text-zinc-300 hover:text-emerald-300 border border-white/10 opacity-0 group-hover:opacity-100 transition-all cursor-pointer"
                    >
                      <ImagePlus className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => handleRemoveGame(game.id)}
                      title="Remove from library"
                      className="p-1.5 rounded-lg bg-black/60 backdrop-blur-md text-zinc-300 hover:text-rose-300 border border-white/10 opacity-0 group-hover:opacity-100 transition-all cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Bottom Content Overlay: Title + Profile Selector + Launch */}
                <div className="relative z-10 px-4 pb-4 pt-12 space-y-3">
                  <div className="min-w-0">
                    <h3 className="text-[16px] font-semibold text-zinc-100 truncate drop-shadow">
                      {game.name}
                    </h3>
                    <p className="text-[11px] font-mono text-zinc-400 mt-0.5 truncate">
                      {game.processName || "Executable not detected"}
                      {formatPlaytime(game.totalPlaytimeSecs) &&
                        ` • ${formatPlaytime(game.totalPlaytimeSecs)}`}
                      {game.launchCount > 0 &&
                        ` • ${game.launchCount} launch${game.launchCount === 1 ? "" : "es"}`}
                      {game.peakGpuTemp ? ` • Peak ${game.peakGpuTemp}°C` : ""}
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-white/[0.08]">
                    <select
                      value={game.profileId ?? ""}
                      onChange={(e) =>
                        handleAssignProfile(game.id, e.target.value)
                      }
                      title="ZeroNoise profile to apply when launching this game"
                      className="flex-1 min-w-[115px] px-2.5 py-1.5 rounded-lg bg-[#09090B]/90 backdrop-blur-md border border-white/[0.1] text-[11.5px] text-zinc-200 focus:outline-none focus:border-emerald-500/50 cursor-pointer"
                    >
                      <option value="">Active profile</option>
                      {profiles.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>

                    {(() => {
                      const optionsCount =
                        (game.customResWidth && game.customResHeight ? 1 : 0) +
                        (game.crosshairPreset ? 1 : 0) +
                        (game.vibranceBoost ? 1 : 0) +
                        (game.launchArgs ? 1 : 0);
                      const isOpen = expandedOptionsId === game.id;
                      return (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedOptionsId(isOpen ? null : game.id)
                          }
                          title="Per-game launch options (Resolution, Crosshair, Vibrance, Launch Args)"
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11.5px] font-medium transition-colors cursor-pointer shrink-0 ${
                            isOpen || optionsCount > 0
                              ? "bg-cyan-500/15 border-cyan-500/35 text-cyan-200"
                              : "bg-[#09090B]/90 border-white/[0.1] text-zinc-300 hover:text-zinc-100"
                          }`}
                        >
                          <Sliders className="w-3.5 h-3.5" />
                          <span>
                            {optionsCount > 0
                              ? `Options (${optionsCount})`
                              : "Options"}
                          </span>
                        </button>
                      );
                    })()}

                    <button
                      type="button"
                      onClick={() => handleLaunchGame(game.id)}
                      disabled={isLaunching}
                      className="btn-motion inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-[12px] font-semibold bg-emerald-500 hover:bg-emerald-400 active:scale-[0.97] text-zinc-950 shadow-md shadow-emerald-500/25 transition-all cursor-pointer shrink-0 disabled:opacity-60"
                    >
                      {isLaunching ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Play className="w-3.5 h-3.5 fill-current" />
                      )}
                      <span>{isRunning ? "Playing" : "Launch"}</span>
                    </button>
                  </div>

                  {expandedOptionsId === game.id && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2.5 border-t border-white/[0.06] animate-view-enter">
                      {displayModes.length > 0 && (
                        <select
                          value={
                            game.customResWidth && game.customResHeight
                              ? `${game.customResWidth}x${game.customResHeight}x${
                                  game.customResHz ?? ""
                                }`
                              : ""
                          }
                          onChange={(e) =>
                            handleAssignResolution(game.id, e.target.value)
                          }
                          title="Auto-switch display resolution on launch (auto-restores native on exit)"
                          className="w-full px-2.5 py-1.5 rounded-lg bg-[#09090B]/95 border border-white/[0.1] text-[11px] font-mono text-zinc-200 focus:outline-none focus:border-cyan-500/50 cursor-pointer"
                        >
                          <option value="">Res: Native</option>
                          {displayModes.map((m) => (
                            <option
                              key={`${m.width}x${m.height}`}
                              value={`${m.width}x${m.height}x${m.maxHz}`}
                            >
                              {m.width}×{m.height} {m.aspect} ({m.maxHz}Hz)
                            </option>
                          ))}
                        </select>
                      )}

                      <select
                        value={game.crosshairPreset ?? ""}
                        onChange={(e) =>
                          handleAssignCrosshairPreset(game.id, e.target.value)
                        }
                        title="Auto-enable crosshair preset on launch (auto-restores on exit)"
                        className="w-full px-2.5 py-1.5 rounded-lg bg-[#09090B]/95 border border-white/[0.1] text-[11px] font-mono text-zinc-200 focus:outline-none focus:border-emerald-500/50 cursor-pointer"
                      >
                        <option value="">Crosshair: Off</option>
                        {CROSSHAIR_GAME_PRESETS.map((preset) => (
                          <option key={preset} value={preset}>
                            {preset}
                          </option>
                        ))}
                      </select>

                      <select
                        value={game.vibranceBoost ? String(game.vibranceBoost) : ""}
                        onChange={(e) =>
                          handleAssignExtraOptions(
                            game,
                            game.launchArgs ?? null,
                            e.target.value ? Number(e.target.value) : null
                          )
                        }
                        title="Per-game Digital Vibrance / Gamma boost (auto-restores on exit)"
                        className="w-full px-2.5 py-1.5 rounded-lg bg-[#09090B]/95 border border-white/[0.1] text-[11px] font-mono text-zinc-200 focus:outline-none focus:border-violet-500/50 cursor-pointer"
                      >
                        <option value="">Color: Off</option>
                        <option value="35">Vibrance 35%</option>
                        <option value="65">Vibrance 65%</option>
                        <option value="100">Vibrance Max</option>
                      </select>

                      <button
                        type="button"
                        onClick={() => {
                          const next = window.prompt(
                            `Launch arguments for ${game.name} (e.g. -novid -high -dx12):`,
                            game.launchArgs ?? ""
                          );
                          if (next !== null) {
                            handleAssignExtraOptions(
                              game,
                              next.trim() || null,
                              game.vibranceBoost ?? null
                            );
                          }
                        }}
                        title={
                          game.launchArgs
                            ? `Launch args: ${game.launchArgs}`
                            : "Set custom launch arguments"
                        }
                        className={`w-full px-2.5 py-1.5 rounded-lg border text-[11px] font-mono transition-colors cursor-pointer truncate ${
                          game.launchArgs
                            ? "bg-amber-500/15 border-amber-500/35 text-amber-300"
                            : "bg-[#09090B]/95 border-white/[0.1] text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        {game.launchArgs
                          ? `Args: ${game.launchArgs}`
                          : "+ Set Launch Args"}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Anti-Cheat Safe Launch Note */}
      <div className="glass-panel rounded-2xl p-4 flex items-start gap-3 border-emerald-500/15">
        <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
        <p className="text-[12px] text-zinc-400 leading-relaxed">
          <strong className="text-zinc-200 font-medium">
            100% Anti-Cheat Safe Launch:
          </strong>{" "}
          Games launch under your standard desktop user token (via{" "}
          <code>explorer.exe</code> / official Steam, Epic, or Riot launchers)
          with zero injection and zero handles opened against the game process.
        </p>
      </div>

      {/* Top 100+ Famous Games Catalog Modal */}
      {catalogOpen &&
        createPortal(
          <div
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setCatalogOpen(false);
            }}
            className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          >
            <div className="w-full max-w-2xl max-h-[80vh] rounded-2xl bg-[#0D0D11] border border-white/[0.1] shadow-2xl flex flex-col overflow-hidden animate-pop-in">
            <div className="px-5 py-4 border-b border-white/[0.07] flex items-center justify-between gap-3">
              <div>
                <h2 className="text-[15px] font-semibold text-zinc-100">
                  Built-in Top {catalog.length || "100+"} PC Games Database
                </h2>
                <p className="text-[11.5px] text-zinc-400 mt-0.5">
                  Automatically matches exact game executables &amp; official
                  artwork when scanning or adding any <code>.exe</code>.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCatalogOpen(false)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 border-b border-white/[0.06]">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={catalogQuery}
                  onChange={(e) => setCatalogQuery(e.target.value)}
                  placeholder="Filter supported titles (e.g. CS2, VALORANT, Fortnite, GTA V...)"
                  className="w-full pl-9 pr-3 py-2 rounded-xl bg-white/[0.03] border border-white/[0.08] text-[12px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500/50"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {filteredCatalog.map((item) => (
                <div
                  key={`${item.name}-${item.exeName}`}
                  className="rounded-xl bg-white/[0.025] border border-white/[0.06] p-2.5 flex items-center gap-3"
                >
                  {item.coverUrl ? (
                    <img
                      src={item.coverUrl}
                      alt={item.name}
                      loading="lazy"
                      className="w-16 h-9 rounded-md object-cover shrink-0 bg-zinc-900"
                    />
                  ) : (
                    <div className="w-16 h-9 rounded-md bg-white/[0.04] flex items-center justify-center text-[10px] font-mono text-zinc-500 shrink-0">
                      EXE
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="text-[12px] font-medium text-zinc-100 truncate">
                      {item.name}
                    </p>
                    <p className="text-[10.5px] font-mono text-zinc-500 truncate">
                      {item.exeName}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>,
          document.body
        )}
    </section>
  );
}
