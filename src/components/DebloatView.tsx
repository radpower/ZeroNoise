import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Gamepad2,
  Loader2,
  PackageX,
  RefreshCw,
  RotateCcw,
  Shield,
  ShieldCheck,
  Sliders,
  Trash2,
} from "lucide-react";
import type {
  AppxPackageInfo,
  AppxRemovalResult,
  DebloatTweakStatus,
  RestorePointResult,
} from "../types/system";

interface DebloatViewProps {
  isElevated: boolean;
}

const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export function DebloatView({ isElevated }: DebloatViewProps) {
  const [tweaks, setTweaks] = useState<DebloatTweakStatus[]>([]);
  const [loadingTweaks, setLoadingTweaks] = useState(false);
  const [busyTweakId, setBusyTweakId] = useState<string | null>(null);

  const [creatingRestore, setCreatingRestore] = useState(false);
  const [restoreDone, setRestoreDone] = useState(false);
  const [restoreFeedback, setRestoreFeedback] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);

  const [appxList, setAppxList] = useState<AppxPackageInfo[]>([]);
  const [loadingAppx, setLoadingAppx] = useState(false);
  const [selectedAppx, setSelectedAppx] = useState<string[]>([]);
  const [confirmRemoveAppx, setConfirmRemoveAppx] = useState(false);
  const [removingAppx, setRemovingAppx] = useState(false);

  const [actionFeedback, setActionFeedback] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);

  const loadTweaks = useCallback(async () => {
    if (!isTauriRuntime()) return;
    setLoadingTweaks(true);
    try {
      const list = await invoke<DebloatTweakStatus[]>("get_debloat_tweaks");
      setTweaks(list);
    } catch (err) {
      setActionFeedback({
        kind: "error",
        text:
          typeof err === "string"
            ? err
            : "Erro ao ler o estado atual do Registo do Windows.",
      });
    } finally {
      setLoadingTweaks(false);
    }
  }, []);

  const loadAppx = useCallback(async () => {
    if (!isTauriRuntime()) return;
    setLoadingAppx(true);
    try {
      const list = await invoke<AppxPackageInfo[]>("list_safe_appx_packages");
      setAppxList(list);
      setSelectedAppx((prev) =>
        prev.filter((name) =>
          list.some((item) => item.packageName === name && item.installed)
        )
      );
    } catch (err) {
      setActionFeedback({
        kind: "error",
        text:
          typeof err === "string"
            ? err
            : "Erro ao consultar pacotes Appx instalados.",
      });
    } finally {
      setLoadingAppx(false);
    }
  }, []);

  useEffect(() => {
    loadTweaks();
    loadAppx();
  }, [loadTweaks, loadAppx]);

  const handleCreateRestorePoint = async () => {
    if (!isTauriRuntime() || creatingRestore) return;
    setCreatingRestore(true);
    setRestoreFeedback(null);
    try {
      const res = await invoke<RestorePointResult>("create_restore_point", {
        description: "ZeroNoise Backup",
      });
      setRestoreDone(true);
      setRestoreFeedback({ kind: "success", text: res.message });
    } catch (err) {
      setRestoreFeedback({
        kind: "error",
        text:
          typeof err === "string"
            ? err
            : "Não foi possível criar o Ponto de Restauro do Windows.",
      });
    } finally {
      setCreatingRestore(false);
    }
  };

  const handleToggleTweak = async (tweak: DebloatTweakStatus) => {
    if (!isTauriRuntime() || busyTweakId) return;
    setBusyTweakId(tweak.id);
    setActionFeedback(null);
    try {
      const nextEnable = !tweak.enabled;
      const updated = await invoke<DebloatTweakStatus[]>("set_debloat_tweak", {
        tweakId: tweak.id,
        enable: nextEnable,
      });
      setTweaks(updated);
      setActionFeedback({
        kind: "success",
        text: nextEnable
          ? `'${tweak.title}' aplicado com sucesso (100% reversível).`
          : `'${tweak.title}' revertido para a definição padrão do Windows.`,
      });
    } catch (err) {
      setActionFeedback({
        kind: "error",
        text:
          typeof err === "string" ? err : `Erro ao alterar '${tweak.title}'.`,
      });
    } finally {
      setBusyTweakId(null);
    }
  };

  const toggleAppxSelection = (pkgName: string) => {
    setConfirmRemoveAppx(false);
    setSelectedAppx((prev) =>
      prev.includes(pkgName)
        ? prev.filter((item) => item !== pkgName)
        : [...prev, pkgName]
    );
  };

  const installedAppx = appxList.filter((item) => item.installed);
  const gamingTweaks = tweaks.filter((t) => t.category === "gaming");
  const privacyTweaks = tweaks.filter((t) => t.category !== "gaming");

  const handleSelectAllInstalled = () => {
    setConfirmRemoveAppx(false);
    if (selectedAppx.length === installedAppx.length) {
      setSelectedAppx([]);
    } else {
      setSelectedAppx(installedAppx.map((item) => item.packageName));
    }
  };

  const handleRemoveSelectedAppx = async () => {
    if (!isTauriRuntime() || removingAppx || selectedAppx.length === 0) return;

    if (!confirmRemoveAppx) {
      setConfirmRemoveAppx(true);
      return;
    }

    setRemovingAppx(true);
    setConfirmRemoveAppx(false);
    setActionFeedback(null);
    try {
      const res = await invoke<AppxRemovalResult>("remove_safe_appx_packages", {
        packageNames: selectedAppx,
      });
      setActionFeedback({
        kind:
          res.failed.length > 0 && res.removed.length === 0
            ? "error"
            : "success",
        text: res.message,
      });
      await loadAppx();
    } catch (err) {
      setActionFeedback({
        kind: "error",
        text:
          typeof err === "string"
            ? err
            : "Erro ao remover aplicações selecionadas.",
      });
    } finally {
      setRemovingAppx(false);
    }
  };

  const renderTweakRow = (tweak: DebloatTweakStatus) => {
    const isBusy = busyTweakId === tweak.id;
    const adminWarn = tweak.requiresAdmin && !isElevated;

    return (
      <div
        key={tweak.id}
        className="flex items-center justify-between gap-4 px-4 py-3.5 hover:bg-white/[0.02] transition-colors"
      >
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[13.5px] font-medium text-zinc-100">
              {tweak.title}
            </span>
            {tweak.enabled && (
              <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/25">
                Aplicado
              </span>
            )}
            {adminWarn && (
              <span
                title="Requer executar o ZeroNoise como Administrador"
                className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/25"
              >
                Requer Admin
              </span>
            )}
          </div>
          <p className="text-[12px] text-zinc-400 leading-relaxed">
            {tweak.description}
          </p>
          <p className="text-[10.5px] font-mono text-zinc-500">
            {tweak.registryHint}
          </p>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={tweak.enabled}
          disabled={Boolean(busyTweakId)}
          onClick={() => handleToggleTweak(tweak)}
          className={`w-11 h-6 rounded-full transition-colors relative shrink-0 cursor-pointer disabled:opacity-50 ${
            tweak.enabled
              ? "bg-emerald-500"
              : "bg-zinc-800 border border-white/[0.1]"
          }`}
        >
          {isBusy ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-white absolute top-1.25 left-3.5" />
          ) : (
            <span
              className={`block w-4 h-4 rounded-full bg-white shadow transition-transform absolute top-1 ${
                tweak.enabled ? "translate-x-6" : "translate-x-1"
              }`}
            />
          )}
        </button>
      </div>
    );
  };

  return (
    <section
      key="debloat"
      className="animate-view-enter max-w-4xl mx-auto space-y-5 pb-4"
    >
      {/* Header */}
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-zinc-100">
          Gaming Tweaks &amp; Debloat Seguro
        </h1>
        <p className="text-[13px] text-zinc-400 mt-1">
          Otimizações de gaming e privacidade 100% reversíveis com leitura real
          do Registo — sempre seguras para todos os anti-cheats.
        </p>
      </div>

      {/* Mandatory Safety Top Card: Windows Restore Point */}
      <div
        className={`glass-panel rounded-2xl p-5 transition-colors ${
          restoreDone
            ? "border-emerald-500/30"
            : "border-amber-500/25 shadow-[0_0_24px_rgba(245,158,11,0.05)]"
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div
              className={`w-11 h-11 rounded-xl flex items-center justify-center border shrink-0 ${
                restoreDone
                  ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-400"
                  : "bg-amber-500/15 border-amber-500/30 text-amber-300"
              }`}
            >
              {restoreDone ? (
                <ShieldCheck className="w-5 h-5" />
              ) : (
                <RotateCcw className="w-5 h-5" />
              )}
            </div>

            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-[14.5px] font-semibold text-zinc-100">
                  Proteção Obrigatória — Ponto de Restauro
                </h2>
                {restoreDone && (
                  <span className="text-[10.5px] font-medium px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/25">
                    Backup criado
                  </span>
                )}
              </div>
              <p className="text-[12.5px] text-zinc-400 mt-1 max-w-xl leading-relaxed">
                Cria um Ponto de Restauro do Windows (
                <code className="text-zinc-300">Checkpoint-Computer</code>)
                antes de alterar o Registo ou remover aplicações.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleCreateRestorePoint}
            disabled={creatingRestore}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-[12.5px] font-semibold bg-emerald-500 hover:bg-emerald-400 active:scale-[0.98] text-zinc-950 transition-all shadow-[0_0_18px_rgba(16,185,129,0.24)] cursor-pointer disabled:opacity-60 disabled:cursor-wait"
          >
            {creatingRestore ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <RotateCcw className="w-4 h-4" />
            )}
            <span>
              {creatingRestore
                ? "A criar Ponto de Restauro..."
                : "Criar Ponto de Restauro"}
            </span>
          </button>
        </div>

        {restoreFeedback && (
          <div
            className={`mt-4 pt-3 border-t border-white/[0.06] flex items-start gap-2 text-[12px] ${
              restoreFeedback.kind === "success"
                ? "text-emerald-300"
                : "text-amber-300"
            }`}
          >
            {restoreFeedback.kind === "success" ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
            )}
            <span>{restoreFeedback.text}</span>
          </div>
        )}
      </div>

      {/* Action Feedback Banner */}
      {actionFeedback && (
        <div
          className={`glass-panel rounded-xl px-4 py-3 flex items-center justify-between gap-3 text-[12.5px] ${
            actionFeedback.kind === "success"
              ? "border-emerald-500/25 text-emerald-200"
              : "border-rose-500/30 text-rose-200"
          }`}
        >
          <div className="flex items-center gap-2.5">
            {actionFeedback.kind === "success" ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
            )}
            <span>{actionFeedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionFeedback(null)}
            className="text-[11px] text-zinc-400 hover:text-zinc-200 cursor-pointer"
          >
            Fechar
          </button>
        </div>
      )}

      {/* Section 1: Gaming Registry Tweaks (Anti-Cheat Safe) */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Gamepad2 className="w-4 h-4 text-emerald-400" />
            <h2 className="text-[14px] font-semibold text-zinc-100">
              Otimização Gaming (100% Anti-Cheat Safe)
            </h2>
          </div>

          <button
            type="button"
            onClick={loadTweaks}
            disabled={loadingTweaks}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11.5px] text-zinc-400 hover:text-zinc-100 bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.06] transition-colors cursor-pointer"
          >
            <RefreshCw
              className={`w-3 h-3 ${loadingTweaks ? "animate-spin" : ""}`}
            />
            <span>Relê Registo</span>
          </button>
        </div>

        <div className="glass-panel rounded-2xl divide-y divide-white/[0.05] overflow-hidden">
          {loadingTweaks && gamingTweaks.length === 0 ? (
            <div className="p-6 text-center text-[12.5px] text-zinc-500">
              A ler chaves do Registo do Windows...
            </div>
          ) : (
            gamingTweaks.map(renderTweakRow)
          )}
        </div>
      </div>

      {/* Section 2: Privacy & System Debloat Toggles */}
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <Sliders className="w-4 h-4 text-cyan-400" />
          <h2 className="text-[14px] font-semibold text-zinc-100">
            Privacidade &amp; Debloat do Sistema
          </h2>
        </div>

        <div className="glass-panel rounded-2xl divide-y divide-white/[0.05] overflow-hidden">
          {loadingTweaks && privacyTweaks.length === 0 ? (
            <div className="p-6 text-center text-[12.5px] text-zinc-500">
              A ler chaves do Registo do Windows...
            </div>
          ) : (
            privacyTweaks.map(renderTweakRow)
          )}
        </div>
      </div>

      {/* Section 3: Curated Safe Appx Bloatware Removal */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <PackageX className="w-4 h-4 text-cyan-400" />
            <h2 className="text-[14px] font-semibold text-zinc-100">
              Limpeza de Bloatware (Appx Seguros)
            </h2>
            <span className="text-[11px] font-mono text-zinc-500">
              {installedAppx.length} instalada(s)
            </span>
          </div>

          <div className="flex items-center gap-2">
            {installedAppx.length > 0 && (
              <button
                type="button"
                onClick={handleSelectAllInstalled}
                className="px-2.5 py-1 rounded-lg text-[11.5px] text-zinc-400 hover:text-zinc-100 bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.06] transition-colors cursor-pointer"
              >
                {selectedAppx.length === installedAppx.length
                  ? "Desmarcar todas"
                  : "Selecionar instaladas"}
              </button>
            )}

            <button
              type="button"
              onClick={loadAppx}
              disabled={loadingAppx}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11.5px] text-zinc-400 hover:text-zinc-100 bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.06] transition-colors cursor-pointer"
            >
              <RefreshCw
                className={`w-3 h-3 ${loadingAppx ? "animate-spin" : ""}`}
              />
              <span>Verificar</span>
            </button>

            <button
              type="button"
              onClick={handleRemoveSelectedAppx}
              disabled={selectedAppx.length === 0 || removingAppx}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-[12px] font-medium border transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                confirmRemoveAppx
                  ? "bg-rose-500/25 hover:bg-rose-500/35 text-rose-200 border-rose-500/40"
                  : "bg-white/[0.06] hover:bg-rose-500/15 hover:text-rose-200 hover:border-rose-500/30 text-zinc-200 border-white/[0.08]"
              }`}
            >
              {removingAppx ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Trash2 className="w-3.5 h-3.5" />
              )}
              <span>
                {removingAppx
                  ? "A remover..."
                  : confirmRemoveAppx
                  ? `Confirmar remoção (${selectedAppx.length})`
                  : `Remover selecionadas (${selectedAppx.length})`}
              </span>
            </button>
          </div>
        </div>

        <div className="glass-panel rounded-2xl divide-y divide-white/[0.05] overflow-hidden">
          {loadingAppx && appxList.length === 0 ? (
            <div className="p-6 text-center text-[12.5px] text-zinc-500">
              A verificar pacotes Appx instalados...
            </div>
          ) : (
            appxList.map((pkg) => {
              const checked = selectedAppx.includes(pkg.packageName);

              return (
                <label
                  key={pkg.packageName}
                  className={`flex items-center justify-between gap-4 px-4 py-3 transition-colors ${
                    pkg.installed
                      ? "hover:bg-white/[0.02] cursor-pointer"
                      : "opacity-60 cursor-default"
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={!pkg.installed || removingAppx}
                      onChange={() => toggleAppxSelection(pkg.packageName)}
                      className="sr-only"
                    />
                    <div
                      className={`w-4.5 h-4.5 rounded-md flex items-center justify-center border transition-colors shrink-0 ${
                        !pkg.installed
                          ? "bg-zinc-900 border-white/[0.06]"
                          : checked
                          ? "bg-emerald-500 border-emerald-400 text-zinc-950"
                          : "bg-white/[0.03] border-white/[0.15]"
                      }`}
                    >
                      {checked && <Check className="w-3 h-3 stroke-[3]" />}
                    </div>

                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[13px] font-medium text-zinc-100">
                          {pkg.displayName}
                        </span>
                        <span className="text-[10.5px] font-mono text-zinc-500 hidden sm:inline">
                          {pkg.packageName}
                        </span>
                      </div>
                      <p className="text-[11.5px] text-zinc-400">
                        {pkg.description}
                      </p>
                    </div>
                  </div>

                  <span
                    className={`text-[10.5px] font-medium px-2 py-0.5 rounded-full border shrink-0 ${
                      pkg.installed
                        ? "bg-white/[0.04] text-zinc-300 border-white/[0.08]"
                        : "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
                    }`}
                  >
                    {pkg.installed ? "Instalada" : "Não instalada"}
                  </span>
                </label>
              );
            })
          )}
        </div>
      </div>

      {/* Strict Core Protection Guarantee */}
      <div className="glass-panel rounded-2xl p-4 flex items-start gap-3 border-emerald-500/15">
        <Shield className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
        <p className="text-[12px] text-zinc-400 leading-relaxed">
          <strong className="text-zinc-200 font-medium">
            Regra restrita de integridade &amp; Anti-Cheat:
          </strong>{" "}
          O ZeroNoise aplica uma <em>allowlist</em> fechada no backend e{" "}
          <strong className="text-zinc-200 font-medium">nunca toca</strong> no
          Windows Defender, Windows Update, Edge WebView2, serviços core da
          Microsoft Store/Xbox, <code>bcdedit</code> nem em proteções de kernel.
        </p>
      </div>
    </section>
  );
}
