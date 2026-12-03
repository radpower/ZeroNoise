import { useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  X,
} from "lucide-react";
import type { HardwareRigSpecs } from "../types/system";

interface RigSpecsModalProps {
  open: boolean;
  specs: HardwareRigSpecs | null;
  loading: boolean;
  onClose: () => void;
  onCopied: () => void;
}

export function RigSpecsModal({
  open,
  specs,
  loading,
  onClose,
  onCopied,
}: RigSpecsModalProps) {
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const handleCopy = async () => {
    if (!specs) return;
    const ramSpeedStr = specs.ramSpeedMhz
      ? ` @ ${specs.ramSpeedMhz} MHz`
      : "";
    const text = [
      `**PC Specs (via ZeroNoise)**`,
      `• CPU: ${specs.cpuName}`,
      `• GPU: ${specs.gpuName} (Driver ${specs.gpuDriverVersion})`,
      `• RAM: ${specs.ramTotalGb.toFixed(0)} GB ${specs.ramType}${ramSpeedStr} (${specs.ramSticks} sticks)`,
      `• Motherboard: ${specs.motherboard} (BIOS ${specs.biosVersion})`,
      `• OS: ${specs.osName}`,
    ].join("\n");
    await navigator.clipboard.writeText(text);
    setCopied(true);
    onCopied();
    window.setTimeout(() => setCopied(false), 2000);
  };

  return createPortal(
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="w-full max-w-lg rounded-2xl bg-[#0D0D11] border border-white/[0.1] shadow-2xl overflow-hidden animate-pop-in">
        <div className="px-5 py-4 border-b border-white/[0.07] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Cpu className="w-4.5 h-4.5 text-emerald-400" />
            <div>
              <h2 className="text-[15px] font-semibold text-zinc-100">
                Full Rig Specs &amp; RAM XMP Check
              </h2>
              <p className="text-[11.5px] text-zinc-400">
                Hardware summary, GPU driver version, and live RAM clock.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {loading || !specs ? (
            <div className="py-10 text-center text-[13px] text-zinc-500">
              Inspecting hardware &amp; SMBIOS memory profile...
            </div>
          ) : (
            <>
              {/* XMP / EXPO Status Banner */}
              <div
                className={`rounded-xl px-3.5 py-2.5 border flex items-start gap-2.5 text-[12px] ${
                  specs.xmpWarning
                    ? "bg-amber-500/10 border-amber-500/30 text-amber-200"
                    : "bg-emerald-500/10 border-emerald-500/25 text-emerald-200"
                }`}
              >
                {specs.xmpWarning ? (
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                )}
                <span>{specs.xmpNote}</span>
              </div>

              <div className="rounded-xl bg-white/[0.02] border border-white/[0.06] divide-y divide-white/[0.05] text-[12.5px]">
                {[
                  { label: "Processor (CPU)", value: specs.cpuName },
                  { label: "Graphics (GPU)", value: specs.gpuName },
                  { label: "GPU Driver", value: specs.gpuDriverVersion },
                  {
                    label: "Memory (RAM)",
                    value: `${specs.ramTotalGb.toFixed(0)} GB ${specs.ramType}${
                      specs.ramSpeedMhz ? ` @ ${specs.ramSpeedMhz} MHz` : ""
                    } (${specs.ramSticks} module${specs.ramSticks === 1 ? "" : "s"})`,
                  },
                  { label: "Motherboard", value: specs.motherboard },
                  { label: "BIOS Version", value: specs.biosVersion },
                  { label: "Operating System", value: specs.osName },
                ].map((row) => (
                  <div
                    key={row.label}
                    className="px-4 py-2.5 flex items-center justify-between gap-4"
                  >
                    <span className="text-zinc-500 shrink-0">{row.label}</span>
                    <span className="text-zinc-100 font-mono text-[12px] text-right truncate">
                      {row.value}
                    </span>
                  </div>
                ))}
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-[12.5px] font-semibold bg-emerald-500 hover:bg-emerald-400 text-zinc-950 transition-colors cursor-pointer"
                >
                  {copied ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copied ? "Copied to Clipboard!" : "Copy Rig Specs"}</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
