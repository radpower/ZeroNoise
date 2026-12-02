import { useCallback, useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  FolderPlus,
  Gamepad2,
  Loader2,
  Play,
  Radar,
  Search,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import type {
  FocusModeStatus,
  GameEntry,
  GamingBoostStatus,
  LaunchGameResult,
  PickedGameExecutable,
  ScanGamesResult,
  UserProfile,
} from "../types/system";

interface GamesViewProps {
  profiles: UserProfile[];
  activeTrigger: string | null;
  onLaunched: (
    focus: FocusModeStatus,
    boost: GamingBoostStatus,
    message: string
  ) => void;
  onNotify: (kind: "success" | "info" | "error", text: string) => void;
}

const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export function GamesView({
  profiles,
  activeTrigger,
  onLaunched,
  onNotify,
}: GamesViewProps) {
  const [games, setGames] = useState<GameEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [addingCustom, setAddingCustom] = useState(false);
  const [launchingId, setLaunchingId] = useState<string | null>(null);
  const [query, setQuery] = useState("");

  const loadGames = useCallback(async () => {
    if (!isTauriRuntime()) return;
    setLoading(true);
    try {
      const list = await invoke<GameEntry[]>("list_games");
      setGames(list);
    } catch {
      // ignore outside Tauri
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadGames();
  }, [loadGames]);

  const handleScanGames = async () => {
    if (!isTauriRuntime() || scanning) return;
    setScanning(true);
    try {
      const res = await invoke<ScanGamesResult>("scan_installed_games");
      setGames(res.games);
      onNotify(
        "success",
        res.addedCount > 0
          ? `${res.addedCount} novo(s) jogo(s) detetados da Steam / Epic!`
          : `Biblioteca atualizada (${res.totalGames} jogos no total).`
      );
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string"
          ? err
          : "Não foi possível detetar jogos instalados."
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
      });
      setGames(updated);
      onNotify(
        "success",
        `'${picked.label}' adicionado à Biblioteca ZeroNoise.`
      );
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Erro ao adicionar jogo."
      );
    } finally {
      setAddingCustom(false);
    }
  };

  const handleAssignProfile = async (gameId: string, profileId: string) => {
    if (!isTauriRuntime()) return;
    try {
      const updated = await invoke<GameEntry[]>("update_game_entry", {
        gameId,
        profileId: profileId === "" ? null : profileId,
        processName: null,
      });
      setGames(updated);
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Erro ao associar perfil ao jogo."
      );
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
        typeof err === "string" ? err : "Erro ao remover jogo."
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
        typeof err === "string" ? err : "Falha ao iniciar o jogo."
      );
    } finally {
      setLaunchingId(null);
    }
  };

  const filteredGames = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return games;
    return games.filter(
      (g) =>
        g.name.toLowerCase().includes(q) ||
        g.processName.toLowerCase().includes(q)
    );
  }, [games, query]);

  const sourceBadge = (source: string) => {
    if (source === "steam") {
      return "bg-sky-500/15 text-sky-300 border-sky-500/25";
    }
    if (source === "epic") {
      return "bg-violet-500/15 text-violet-300 border-violet-500/25";
    }
    return "bg-white/[0.05] text-zinc-300 border-white/[0.08]";
  };

  return (
    <section
      key="games"
      className="animate-view-enter max-w-4xl mx-auto space-y-5 pb-4"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-100">
            Biblioteca &amp; Launcher de Jogos
          </h1>
          <p className="text-[13px] text-zinc-400 mt-1">
            Inicia jogos diretamente pelo ZeroNoise: aplica o perfil escolhido,
            ativa boosts e restaura tudo automaticamente quando o jogo fecha.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleScanGames}
            disabled={scanning}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-[12.5px] font-medium bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 transition-colors cursor-pointer disabled:opacity-60"
          >
            {scanning ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Radar className="w-3.5 h-3.5" />
            )}
            <span>{scanning ? "A detetar..." : "Detetar Steam / Epic"}</span>
          </button>

          <button
            type="button"
            onClick={handleAddCustomGame}
            disabled={addingCustom}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-[12.5px] font-medium bg-white/[0.06] hover:bg-white/[0.11] text-zinc-100 border border-white/[0.09] transition-colors cursor-pointer disabled:opacity-60"
          >
            {addingCustom ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <FolderPlus className="w-3.5 h-3.5" />
            )}
            <span>Adicionar .exe</span>
          </button>
        </div>
      </div>

      {/* Search Bar */}
      {games.length > 0 && (
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Pesquisar entre ${games.length} jogo(s)...`}
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-white/[0.03] border border-white/[0.07] text-[12.5px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500/50"
          />
        </div>
      )}

      {/* Games Grid */}
      {loading && games.length === 0 ? (
        <div className="glass-panel rounded-2xl p-10 text-center text-[13px] text-zinc-500">
          A carregar biblioteca de jogos...
        </div>
      ) : filteredGames.length === 0 ? (
        <div className="glass-panel rounded-2xl p-10 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center mx-auto text-emerald-400">
            <Gamepad2 className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-[14.5px] font-semibold text-zinc-100">
              {games.length === 0
                ? "A tua biblioteca ainda está vazia"
                : "Nenhum jogo corresponde à pesquisa"}
            </h2>
            <p className="text-[12.5px] text-zinc-400 mt-1 max-w-md mx-auto">
              Clica em <strong>Detetar Steam / Epic</strong> para importar
              automaticamente os jogos instalados no teu PC ou adiciona qualquer{" "}
              <code>.exe</code> manualmente.
            </p>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {filteredGames.map((game) => {
            const isRunning =
              Boolean(activeTrigger) &&
              game.processName.toLowerCase() === activeTrigger?.toLowerCase();
            const isLaunching = launchingId === game.id;

            return (
              <div
                key={game.id}
                className={`glass-panel glass-panel-hover rounded-2xl p-4 flex flex-col justify-between gap-3.5 ${
                  isRunning ? "border-emerald-500/35" : ""
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="text-[14px] font-semibold text-zinc-100 truncate">
                        {game.name}
                      </h3>
                      <span
                        className={`text-[10px] font-medium uppercase px-1.5 py-0.5 rounded border shrink-0 ${sourceBadge(
                          game.source
                        )}`}
                      >
                        {game.source}
                      </span>
                    </div>
                    <p className="text-[11px] font-mono text-zinc-500 mt-0.5 truncate">
                      {game.processName || "Processo não detetado"}
                      {game.launchCount > 0 &&
                        ` • ${game.launchCount} sessão(ões)`}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleRemoveGame(game.id)}
                    title="Remover da biblioteca"
                    className="p-1.5 rounded-lg text-zinc-600 hover:text-rose-300 hover:bg-rose-500/10 transition-colors cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Profile selector + Launch CTA */}
                <div className="flex items-center justify-between gap-2 pt-3 border-t border-white/[0.06]">
                  <select
                    value={game.profileId ?? ""}
                    onChange={(e) =>
                      handleAssignProfile(game.id, e.target.value)
                    }
                    title="Perfil ZeroNoise a aplicar ao iniciar este jogo"
                    className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-white/[0.08] text-[11.5px] text-zinc-300 focus:outline-none focus:border-emerald-500/50 cursor-pointer"
                  >
                    <option value="">Usar perfil ativo</option>
                    {profiles.map((p) => (
                      <option key={p.id} value={p.id}>
                        Perfil: {p.name}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={() => handleLaunchGame(game.id)}
                    disabled={isLaunching}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[12px] font-semibold bg-emerald-500 hover:bg-emerald-400 active:scale-[0.98] text-zinc-950 transition-all cursor-pointer shrink-0 disabled:opacity-60"
                  >
                    {isLaunching ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Play className="w-3.5 h-3.5 fill-current" />
                    )}
                    <span>{isRunning ? "Em Jogo" : "Jogar"}</span>
                  </button>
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
            Lançamento 100% compatível com Anti-Cheats:
          </strong>{" "}
          Os jogos são iniciados no contexto normal de utilizador (via{" "}
          <code>explorer.exe</code> / URI oficial Steam ou Epic) sem injeção nem
          handles sobre o processo do jogo.
        </p>
      </div>
    </section>
  );
}
