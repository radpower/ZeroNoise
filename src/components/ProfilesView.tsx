import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Check,
  Copy,
  Download,
  Layers,
  Plus,
  Settings,
  Trash2,
  Upload,
} from "lucide-react";
import type {
  AppPreferences,
  ProfilesStateSnapshot,
} from "../types/system";

interface ProfilesViewProps {
  profilesState: ProfilesStateSnapshot | null;
  onStateChange: (snapshot: ProfilesStateSnapshot) => void;
  onNotify: (kind: "success" | "info" | "error", text: string) => void;
}

const ACCENTS: { id: string; dot: string; ring: string }[] = [
  { id: "emerald", dot: "bg-emerald-400", ring: "border-emerald-500/40" },
  { id: "cyan", dot: "bg-cyan-400", ring: "border-cyan-500/40" },
  { id: "amber", dot: "bg-amber-400", ring: "border-amber-500/40" },
  { id: "violet", dot: "bg-violet-400", ring: "border-violet-500/40" },
  { id: "rose", dot: "bg-rose-400", ring: "border-rose-500/40" },
];

const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export function ProfilesView({
  profilesState,
  onStateChange,
  onNotify,
}: ProfilesViewProps) {
  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newAccent, setNewAccent] = useState("emerald");
  const [importText, setImportText] = useState("");
  const [showImport, setShowImport] = useState(false);

  const profiles = profilesState?.profiles ?? [];
  const activeId = profilesState?.activeProfileId ?? "";
  const prefs = profilesState?.preferences;

  const handleSwitch = async (profileId: string) => {
    if (!isTauriRuntime() || profileId === activeId) return;
    try {
      const snap = await invoke<ProfilesStateSnapshot>("switch_profile", {
        profileId,
      });
      onStateChange(snap);
      const chosen = snap.profiles.find((p) => p.id === profileId);
      onNotify(
        "success",
        `Perfil '${chosen?.name ?? profileId}' ativado e aplicado.`
      );
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Erro ao mudar de perfil."
      );
    }
  };

  const handleCreateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isTauriRuntime() || !newName.trim()) return;
    try {
      const snap = await invoke<ProfilesStateSnapshot>("create_profile", {
        name: newName.trim(),
        description: newDesc.trim() || null,
        accent: newAccent,
      });
      onStateChange(snap);
      setNewName("");
      setNewDesc("");
      onNotify(
        "success",
        "Novo perfil local criado com base nas tuas definições atuais!"
      );
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Erro ao criar perfil local."
      );
    }
  };

  const handleDelete = async (profileId: string, name: string) => {
    if (!isTauriRuntime()) return;
    try {
      const snap = await invoke<ProfilesStateSnapshot>("delete_profile", {
        profileId,
      });
      onStateChange(snap);
      onNotify("info", `Perfil '${name}' removido.`);
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Não foi possível apagar o perfil."
      );
    }
  };

  const handleExportCopy = async (profileId: string, name: string) => {
    if (!isTauriRuntime()) return;
    try {
      const json = await invoke<string>("export_profile_json", { profileId });
      await navigator.clipboard.writeText(json);
      onNotify(
        "success",
        `JSON do perfil '${name}' copiado para a área de transferência!`
      );
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Erro ao exportar perfil."
      );
    }
  };

  const handleImport = async () => {
    if (!isTauriRuntime() || !importText.trim()) return;
    try {
      const snap = await invoke<ProfilesStateSnapshot>("import_profile_json", {
        jsonStr: importText,
      });
      onStateChange(snap);
      setImportText("");
      setShowImport(false);
      onNotify("success", "Perfil importado e ativado com sucesso!");
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "JSON de perfil inválido."
      );
    }
  };

  const handleUpdatePrefs = async (patch: Partial<AppPreferences>) => {
    if (!isTauriRuntime() || !prefs) return;
    try {
      const snap = await invoke<ProfilesStateSnapshot>(
        "update_app_preferences",
        {
          preferences: { ...prefs, ...patch },
        }
      );
      onStateChange(snap);
      onNotify("success", "Preferências do ZeroNoise guardadas.");
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Erro ao guardar preferências."
      );
    }
  };

  return (
    <section
      key="profiles"
      className="animate-view-enter max-w-4xl mx-auto space-y-6 pb-4"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-100">
            Perfis Locais &amp; Definições
          </h1>
          <p className="text-[13px] text-zinc-400 mt-1">
            Cria perfis locais ilimitados para diferentes jogos ou modos de uso.
            Todas as alterações em Alvos e Boosts são guardadas automaticamente
            no perfil ativo.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowImport((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[12px] font-medium bg-white/[0.05] hover:bg-white/[0.09] text-zinc-200 border border-white/[0.08] transition-colors cursor-pointer"
        >
          <Upload className="w-3.5 h-3.5" />
          <span>Importar Perfil (JSON)</span>
        </button>
      </div>

      {/* Optional Import Drawer */}
      {showImport && (
        <div className="glass-panel rounded-2xl p-4 space-y-3 border-cyan-500/25">
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-medium text-zinc-100">
              Cola o JSON de um perfil exportado:
            </span>
          </div>
          <textarea
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            rows={4}
            placeholder='{"name": "Meu Perfil FPS", ...}'
            className="w-full p-3 rounded-xl bg-zinc-950 border border-white/[0.08] text-[12px] font-mono text-zinc-200 focus:outline-none focus:border-cyan-500/50"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowImport(false)}
              className="px-3 py-1.5 rounded-lg text-[12px] text-zinc-400 hover:text-zinc-200 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleImport}
              disabled={!importText.trim()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[12px] font-semibold bg-cyan-500 hover:bg-cyan-400 text-zinc-950 cursor-pointer disabled:opacity-40"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Importar e Ativar</span>
            </button>
          </div>
        </div>
      )}

      {/* Existing Profiles Grid */}
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <Layers className="w-4 h-4 text-emerald-400" />
          <h2 className="text-[14px] font-semibold text-zinc-100">
            Teus Perfis Locais ({profiles.length})
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {profiles.map((prof) => {
            const isActive = prof.id === activeId;
            const accentMeta =
              ACCENTS.find((a) => a.id === prof.accent) ?? ACCENTS[0];
            const suspendCount = prof.targets.filter(
              (t) => t.enabled && t.mode === "suspend"
            ).length;
            const ecoCount = prof.targets.filter(
              (t) => t.enabled && t.mode === "ecoQos"
            ).length;

            return (
              <div
                key={prof.id}
                className={`glass-panel rounded-2xl p-4 flex flex-col justify-between gap-3 transition-all ${
                  isActive
                    ? `${accentMeta.ring} bg-white/[0.04]`
                    : "hover:border-white/[0.12]"
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-2.5 h-2.5 rounded-full shrink-0 ${accentMeta.dot}`}
                      />
                      <h3 className="text-[14px] font-semibold text-zinc-100 truncate">
                        {prof.name}
                      </h3>
                      {isActive && (
                        <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/25">
                          Ativo
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleExportCopy(prof.id, prof.name)}
                        title="Copiar JSON deste perfil"
                        className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.06] transition-colors cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      {profiles.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleDelete(prof.id, prof.name)}
                          title="Apagar perfil"
                          className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-300 hover:bg-rose-500/10 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <p className="text-[12px] text-zinc-400 leading-relaxed">
                    {prof.description}
                  </p>

                  <div className="flex flex-wrap gap-1.5 pt-1 text-[10.5px] font-mono text-zinc-400">
                    <span className="px-2 py-0.5 rounded bg-white/[0.04]">
                      {suspendCount} Congelar
                    </span>
                    <span className="px-2 py-0.5 rounded bg-white/[0.04]">
                      {ecoCount} EcoQoS
                    </span>
                    {prof.boostConfig.timerResolution05ms && (
                      <span className="px-2 py-0.5 rounded bg-cyan-500/10 text-cyan-300">
                        0.5ms
                      </span>
                    )}
                    {prof.boostConfig.autoPowerPlan && (
                      <span className="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-300">
                        Auto Power
                      </span>
                    )}
                    {prof.boostConfig.pauseNoisyServices && (
                      <span className="px-2 py-0.5 rounded bg-amber-500/10 text-amber-300">
                        Pausa Serviços
                      </span>
                    )}
                  </div>
                </div>

                <div className="pt-2 border-t border-white/[0.06]">
                  <button
                    type="button"
                    onClick={() => handleSwitch(prof.id)}
                    disabled={isActive}
                    className={`w-full inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-[12px] font-medium transition-colors ${
                      isActive
                        ? "bg-emerald-500/10 text-emerald-300 border border-emerald-500/20 cursor-default"
                        : "bg-white/[0.06] hover:bg-white/[0.11] text-zinc-100 border border-white/[0.08] cursor-pointer"
                    }`}
                  >
                    {isActive ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>Perfil em Utilização</span>
                      </>
                    ) : (
                      <span>Ativar este Perfil</span>
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Create New Local Profile Form */}
      <form
        onSubmit={handleCreateProfile}
        className="glass-panel rounded-2xl p-5 space-y-4"
      >
        <div>
          <h3 className="text-[14px] font-semibold text-zinc-100">
            Criar Novo Perfil Local
          </h3>
          <p className="text-[12px] text-zinc-400 mt-0.5">
            Guarda uma cópia das tuas definições atuais (Alvos + Gaming Boosts)
            num novo perfil reutilizável e associável a jogos.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Nome do perfil (ex: Valorant Tryhard)"
            className="px-3 py-2 rounded-xl bg-white/[0.04] border border-white/[0.08] text-[12.5px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500/50"
          />
          <input
            type="text"
            value={newDesc}
            onChange={(e) => setNewDesc(e.target.value)}
            placeholder="Descrição opcional..."
            className="px-3 py-2 rounded-xl bg-white/[0.04] border border-white/[0.08] text-[12.5px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500/50"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="text-[11.5px] text-zinc-400">Cor:</span>
            {ACCENTS.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => setNewAccent(a.id)}
                className={`w-6 h-6 rounded-full flex items-center justify-center border transition-transform cursor-pointer ${
                  newAccent === a.id
                    ? "border-white scale-110"
                    : "border-white/10 opacity-60 hover:opacity-100"
                }`}
              >
                <span className={`w-3.5 h-3.5 rounded-full ${a.dot}`} />
              </button>
            ))}
          </div>

          <button
            type="submit"
            disabled={!newName.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-[12.5px] font-semibold bg-emerald-500 hover:bg-emerald-400 text-zinc-950 transition-colors cursor-pointer disabled:opacity-40"
          >
            <Plus className="w-4 h-4" />
            <span>Criar Perfil</span>
          </button>
        </div>
      </form>

      {/* Global App Preferences */}
      {prefs && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <Settings className="w-4 h-4 text-cyan-400" />
            <h2 className="text-[14px] font-semibold text-zinc-100">
              Preferências do ZeroNoise
            </h2>
          </div>

          <div className="glass-panel rounded-2xl divide-y divide-white/[0.05] overflow-hidden">
            {/* Start with Windows */}
            <div className="flex items-center justify-between gap-4 px-4 py-3.5">
              <div>
                <div className="text-[13px] font-medium text-zinc-100">
                  Iniciar com o Windows
                </div>
                <p className="text-[11.5px] text-zinc-400">
                  Arranca o ZeroNoise automaticamente ao iniciar sessão no
                  Windows (HKCU\...\Run).
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={prefs.startWithWindows}
                onClick={() =>
                  handleUpdatePrefs({
                    startWithWindows: !prefs.startWithWindows,
                  })
                }
                className={`w-11 h-6 rounded-full transition-colors relative shrink-0 cursor-pointer ${
                  prefs.startWithWindows
                    ? "bg-emerald-500"
                    : "bg-zinc-800 border border-white/[0.1]"
                }`}
              >
                <span
                  className={`block w-4 h-4 rounded-full bg-white shadow transition-transform absolute top-1 ${
                    prefs.startWithWindows ? "translate-x-6" : "translate-x-1"
                  }`}
                />
              </button>
            </div>

            {/* Start Minimized in Tray */}
            <div className="flex items-center justify-between gap-4 px-4 py-3.5">
              <div>
                <div className="text-[13px] font-medium text-zinc-100">
                  Iniciar minimizado na System Tray (~0% CPU)
                </div>
                <p className="text-[11.5px] text-zinc-400">
                  Abre diretamente escondido na bandeja com polling pausado até
                  clicares no ícone.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={prefs.startMinimized}
                onClick={() =>
                  handleUpdatePrefs({ startMinimized: !prefs.startMinimized })
                }
                className={`w-11 h-6 rounded-full transition-colors relative shrink-0 cursor-pointer ${
                  prefs.startMinimized
                    ? "bg-emerald-500"
                    : "bg-zinc-800 border border-white/[0.1]"
                }`}
              >
                <span
                  className={`block w-4 h-4 rounded-full bg-white shadow transition-transform absolute top-1 ${
                    prefs.startMinimized ? "translate-x-6" : "translate-x-1"
                  }`}
                />
              </button>
            </div>

            {/* Polling Interval */}
            <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5">
              <div>
                <div className="text-[13px] font-medium text-zinc-100">
                  Intervalo de Monitorização (Janela Aberta)
                </div>
                <p className="text-[11.5px] text-zinc-400">
                  Define a frequência do polling delta em Rust enquanto a janela
                  está visível.
                </p>
              </div>
              <div className="inline-flex rounded-lg bg-white/[0.03] border border-white/[0.08] p-0.5">
                {[1500, 2000, 3000].map((ms) => (
                  <button
                    key={ms}
                    type="button"
                    onClick={() =>
                      handleUpdatePrefs({ pollingIntervalMs: ms })
                    }
                    className={`px-3 py-1 rounded-md text-[11.5px] font-mono transition-colors cursor-pointer ${
                      prefs.pollingIntervalMs === ms
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    {(ms / 1000).toFixed(1)}s
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
