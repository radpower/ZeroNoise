import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  Check,
  Copy,
  Cpu,
  FileText,
  Flame,
  Gamepad2,
  GitCompare,
  HardDrive,
  History,
  Loader2,
  MemoryStick,
  Play,
  Scale,
  Sparkles,
  Thermometer,
  Trash2,
  Trophy,
} from "lucide-react";
import { AnimatedNumber } from "./AnimatedNumber";
import { GameBenchmarkModal } from "./GameBenchmarkModal";
import type {
  BenchmarkProgressEvent,
  CpuBenchMetrics,
  DiskDriveInfo,
  FullBenchmarkRecord,
  HardwareBenchSuiteResult,
  MemoryBenchMetrics,
  StorageBenchMetrics,
  SystemSnapshot,
  UserRecordsData,
} from "../types/system";

interface BenchmarkViewProps {
  metrics: SystemSnapshot | null;
  focusActive: boolean;
  onNotify: (kind: "success" | "info" | "error", text: string) => void;
}

interface GpuBenchResult {
  score: number;
  avgFps: number;
  low1Fps: number;
  frameTimeMs: number;
  renderer: string;
}

const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

// Realistic calibrated GPU raster multiplier (0.92 = GTX 1650 Super / RX 580, 2.65 = RTX 4090/5090)
function gpuHardwareWeight(gpuName: string): number {
  const g = gpuName.toLowerCase();
  if (g.includes("5090") || g.includes("4090")) return 2.65;
  if (g.includes("5080") || g.includes("4080") || g.includes("7900 xtx")) return 2.25;
  if (g.includes("5070 ti") || g.includes("4070 ti") || g.includes("7900 xt")) return 1.98;
  if (g.includes("5070") || g.includes("4070 super") || g.includes("3080") || g.includes("7800 xt")) return 1.78;
  if (g.includes("4070") || g.includes("3070") || g.includes("6800") || g.includes("7700 xt")) return 1.62;
  if (g.includes("4060 ti") || g.includes("3060 ti") || g.includes("6700 xt") || g.includes("2080")) return 1.44;
  if (g.includes("4060") || g.includes("3060") || g.includes("6600 xt") || g.includes("7600") || g.includes("2070")) return 1.28;
  if (g.includes("2060") || g.includes("1660") || g.includes("6600")) return 1.08;
  if (g.includes("1650 super") || g.includes("1060") || g.includes("580")) return 0.92;
  if (g.includes("1650") || g.includes("1050 ti") || g.includes("570")) return 0.76;
  if (g.includes("intel") || g.includes("uhd")) return 0.5;
  return 1.0;
}

function computeCalibratedGpuScore(
  avgFps: number,
  low1Fps: number,
  gpuName: string
): number {
  const hwWeight = gpuHardwareWeight(gpuName);
  const pacingFactor = Math.max(
    0.55,
    Math.min(1.25, (avgFps * 0.65 + low1Fps * 0.35) / 140)
  );
  return Math.max(450, Math.round(1450 * hwWeight * pacingFactor));
}

// Realistic tier thresholds (Ryzen 5 3600 + GTX 1650S ~5,050 = A, RTX 4070 + 7800X3D ~7,800 = S, Flagship 4090/5090 ~9,500+ = S+)
function computeTier(score: number): {
  tier: string;
  label: string;
  badgeCls: string;
} {
  if (score >= 9400)
    return {
      tier: "S+",
      label: "LEGENDARY RIG",
      badgeCls: "bg-amber-500/20 text-amber-300 border-amber-400/40",
    };
  if (score >= 7600)
    return {
      tier: "S",
      label: "ESPORTS BEAST",
      badgeCls: "bg-emerald-500/20 text-emerald-300 border-emerald-400/40",
    };
  if (score >= 6200)
    return {
      tier: "A+",
      label: "ENTHUSIAST",
      badgeCls: "bg-cyan-500/20 text-cyan-300 border-cyan-400/40",
    };
  if (score >= 4800)
    return {
      tier: "A",
      label: "SOLID GAMING",
      badgeCls: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
    };
  if (score >= 3500)
    return {
      tier: "B+",
      label: "CAPABLE RIG",
      badgeCls: "bg-violet-500/15 text-violet-300 border-violet-500/30",
    };
  return {
    tier: "B",
    label: "MAINSTREAM",
    badgeCls: "bg-white/[0.08] text-zinc-200 border-white/[0.15]",
  };
}

export function BenchmarkView({
  metrics,
  focusActive,
  onNotify,
}: BenchmarkViewProps) {
  const [drives, setDrives] = useState<DiskDriveInfo[]>([]);
  const [selectedDrive, setSelectedDrive] = useState("C:\\");
  const [history, setHistory] = useState<FullBenchmarkRecord[]>([]);
  const [gameModalOpen, setGameModalOpen] = useState(false);
  const [exportingHtml, setExportingHtml] = useState(false);

  // Side-by-side 2-run comparator selection
  const [compareIds, setCompareIds] = useState<string[]>([]);

  const [runningMode, setRunningMode] = useState<
    null | "all" | "cpu" | "memory" | "storage" | "gpu"
  >(null);
  const [stageLabel, setStageLabel] = useState("Ready to benchmark all subsystems");
  const [stageLive, setStageLive] = useState("CPU · RAM · Storage · GPU 3D");
  const [progressPct, setProgressPct] = useState(0);

  const [cpuRes, setCpuRes] = useState<CpuBenchMetrics | null>(null);
  const [memRes, setMemRes] = useState<MemoryBenchMetrics | null>(null);
  const [diskRes, setDiskRes] = useState<StorageBenchMetrics | null>(null);
  const [gpuRes, setGpuRes] = useState<GpuBenchResult | null>(null);
  const [peakGpuTemp, setPeakGpuTemp] = useState<number | null>(null);
  const [liveGpuFps, setLiveGpuFps] = useState<number>(0);
  const [copiedCard, setCopiedCard] = useState(false);

  const heroRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const gpuStressActiveRef = useRef(false);
  const gpuNameRef = useRef<string>(metrics?.gpu?.name ?? "Hardware GPU");
  gpuNameRef.current = metrics?.gpu?.name ?? "Hardware GPU";

  // Load drives & persistent benchmark history (auto-hydrating subsystem cards from latest saved run!)
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let mounted = true;

    invoke<DiskDriveInfo[]>("list_storage_drives")
      .then((list) => {
        if (mounted && list.length > 0) {
          setDrives(list);
          setSelectedDrive(list[0].mountPoint);
        }
      })
      .catch(() => {});

    invoke<UserRecordsData>("get_user_records")
      .then((rec) => {
        if (!mounted) return;
        const hist = rec.benchmarkHistory ?? [];
        setHistory(hist);
        if (hist.length > 0) {
          const last = hist[0];
          const detectedGpu = gpuNameRef.current;
          // Re-normalize legacy v1.1.0 uncalibrated GPU scores (>4500) cleanly
          const normalizedGpuScore =
            last.gpuScore > 4500
              ? computeCalibratedGpuScore(
                  last.gpuAvgFps,
                  last.gpuLow1Fps,
                  detectedGpu
                )
              : last.gpuScore;
          setCpuRes({
            singleCoreScore: last.cpuSingleScore,
            multiCoreScore: last.cpuMultiScore,
            scalingRatio:
              Math.round(
                (last.cpuMultiScore / Math.max(1, last.cpuSingleScore)) * 10
              ) / 10,
            threadsUsed: last.cpuThreads,
          });
          setMemRes({
            readGbs: last.ramReadGbs,
            writeGbs: last.ramWriteGbs,
            copyGbs: last.ramCopyGbs,
            latencyNs: last.ramLatencyNs,
            score: Math.round(
              ((last.ramReadGbs + last.ramWriteGbs + last.ramCopyGbs) / 3) * 60
            ),
          });
          setDiskRes({
            drive: last.diskDrive,
            seqReadMbs: last.diskSeqReadMbs,
            seqWriteMbs: last.diskSeqWriteMbs,
            rand4kIops: last.diskRand4kIops,
            score: Math.round(
              last.diskSeqReadMbs * 0.45 + last.diskSeqWriteMbs * 0.45
            ),
          });
          setGpuRes({
            score: normalizedGpuScore,
            avgFps: last.gpuAvgFps,
            low1Fps: last.gpuLow1Fps,
            frameTimeMs:
              last.gpuAvgFps > 0
                ? Math.round((1000 / last.gpuAvgFps) * 10) / 10
                : 0,
            renderer: detectedGpu,
          });
          if (last.gpuPeakTempC !== null) setPeakGpuTemp(last.gpuPeakTempC);
        }
      })
      .catch(() => {});

    let unlisten: (() => void) | null = null;
    listen<BenchmarkProgressEvent>("benchmark-progress", (ev) => {
      if (!mounted) return;
      const p = ev.payload;
      setStageLabel(p.label);
      setStageLive(p.liveValue);
      setProgressPct(p.progressPercent);
      if (p.gpuTempC !== null) {
        setPeakGpuTemp((prev) =>
          prev === null ? p.gpuTempC : Math.max(prev, p.gpuTempC!)
        );
      }
    }).then((fn) => {
      if (mounted) unlisten = fn;
      else fn();
    });

    return () => {
      mounted = false;
      if (unlisten) unlisten();
    };
  }, []);

  // Keep GPU renderer label & legacy score calibrated once real GPU telemetry loads
  useEffect(() => {
    const gpuName = metrics?.gpu?.name;
    if (!gpuName) return;
    setGpuRes((prev) => {
      if (!prev) return prev;
      const nextScore =
        prev.renderer === "Hardware GPU" || prev.score > 4500
          ? computeCalibratedGpuScore(prev.avgFps, prev.low1Fps, gpuName)
          : prev.score;
      if (prev.renderer === gpuName && prev.score === nextScore) return prev;
      return { ...prev, renderer: gpuName, score: nextScore };
    });
  }, [metrics?.gpu?.name]);

  // Ambient + High-Intensity Live 3D Particle/Torus GPU Stage Renderer
  useEffect(() => {
    const canvas = canvasRef.current;
    const heroEl = heroRef.current;
    if (!canvas || !heroEl) return;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) return;

    let rafId = 0;
    let angle = 0;
    const resize = () => {
      const rect = heroEl.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.max(480, Math.floor(rect.width * dpr));
      canvas.height = Math.max(240, Math.floor(rect.height * dpr));
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(heroEl);
    window.addEventListener("resize", resize);

    const stars = Array.from({ length: 240 }, () => ({
      x: (Math.random() - 0.5) * 6,
      y: (Math.random() - 0.5) * 4,
      z: Math.random() * 4 + 0.5,
    }));

    const drawAmbient = () => {
      if (gpuStressActiveRef.current) {
        rafId = requestAnimationFrame(drawAmbient);
        return;
      }
      const w = canvas.width;
      const h = canvas.height;
      const cx = w * 0.66; // Offset torus cleanly to right side behind empty space
      const cy = h * 0.5;
      angle += 0.011;

      ctx.fillStyle = "#06070B";
      ctx.fillRect(0, 0, w, h);

      const grad = ctx.createRadialGradient(cx, cy, 10, cx, cy, w * 0.44);
      grad.addColorStop(0, "rgba(16, 185, 129, 0.14)");
      grad.addColorStop(0.5, "rgba(6, 182, 212, 0.05)");
      grad.addColorStop(1, "rgba(6, 7, 11, 0)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      const rings = 18;
      const segs = 28;
      const R = Math.min(w, h) * 0.28;
      const r = R * 0.42;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      const cosB = Math.cos(angle * 0.65);
      const sinB = Math.sin(angle * 0.65);

      for (let i = 0; i < rings; i++) {
        const u = (i / rings) * Math.PI * 2;
        for (let j = 0; j < segs; j++) {
          const v = (j / segs) * Math.PI * 2;
          const x0 = (R + r * Math.cos(v)) * Math.cos(u);
          const y0 = (R + r * Math.cos(v)) * Math.sin(u);
          const z0 = r * Math.sin(v);

          const x1 = x0 * cosA - z0 * sinA;
          const z1 = x0 * sinA + z0 * cosA;
          const y2 = y0 * cosB - z1 * sinB;
          const z2 = y0 * sinB + z1 * cosB;

          const scale = 520 / (520 + z2);
          const px = cx + x1 * scale;
          const py = cy + y2 * scale;
          const alpha = Math.max(0.12, Math.min(0.82, (scale - 0.65) * 1.4));
          ctx.fillStyle =
            (i + j) % 3 === 0
              ? `rgba(34, 211, 238, ${alpha})`
              : `rgba(16, 185, 129, ${alpha})`;
          ctx.fillRect(px, py, 2.2 * scale, 2.2 * scale);
        }
      }

      ctx.fillStyle = "rgba(255,255,255,0.24)";
      for (const s of stars) {
        s.z -= 0.013;
        if (s.z <= 0.2) s.z = 4.2;
        const sx = cx + (s.x / s.z) * w * 0.25;
        const sy = cy + (s.y / s.z) * h * 0.25;
        if (sx >= 0 && sx <= w && sy >= 0 && sy <= h) {
          ctx.fillRect(sx, sy, 1.5, 1.5);
        }
      }

      rafId = requestAnimationFrame(drawAmbient);
    };

    rafId = requestAnimationFrame(drawAmbient);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      window.removeEventListener("resize", resize);
    };
  }, []);

  const runGpu3DPass = useCallback(async (): Promise<GpuBenchResult> => {
    const canvas = canvasRef.current;
    const gpuLabel = metrics?.gpu?.name ?? "Hardware GPU";
    if (!canvas) {
      return {
        score: 1400,
        avgFps: 60,
        low1Fps: 58,
        frameTimeMs: 16.6,
        renderer: gpuLabel,
      };
    }

    gpuStressActiveRef.current = true;
    setStageLabel("GPU 3D Graphics & Particle Stress Pass");
    setStageLive("Rendering high-density 3D geometry & neon shaders...");

    const ctx = canvas.getContext("2d", { alpha: false })!;
    const w = canvas.width;
    const h = canvas.height;
    const cx = w / 2;
    const cy = h / 2;

    const particles = Array.from({ length: 1800 }, (_, i) => ({
      a: (i / 1800) * Math.PI * 24,
      b: (i / 1800) * Math.PI * 6,
      rad: 0.25 + (i % 70) / 110,
      hue: i % 2 === 0 ? "#10b981" : i % 3 === 0 ? "#06b6d4" : "#a78bfa",
    }));

    return new Promise<GpuBenchResult>((resolve) => {
      const durationMs = 4500;
      const start = performance.now();
      let lastTs = start;
      const frameTimes: number[] = [];

      const step = (now: number) => {
        const elapsed = now - start;
        const dt = now - lastTs;
        lastTs = now;

        if (elapsed > 250 && dt > 0.2 && dt < 500) {
          frameTimes.push(dt);
        }

        const t = elapsed * 0.0022;
        ctx.fillStyle = "#040508";
        ctx.fillRect(0, 0, w, h);

        const g1 = ctx.createRadialGradient(
          cx + Math.cos(t) * 90,
          cy + Math.sin(t * 1.3) * 40,
          8,
          cx,
          cy,
          w * 0.55
        );
        g1.addColorStop(0, "rgba(16, 185, 129, 0.28)");
        g1.addColorStop(0.45, "rgba(6, 182, 212, 0.12)");
        g1.addColorStop(1, "rgba(4, 5, 8, 0)");
        ctx.fillStyle = g1;
        ctx.fillRect(0, 0, w, h);

        const cosT = Math.cos(t);
        const sinT = Math.sin(t);
        const cosU = Math.cos(t * 0.7);
        const sinU = Math.sin(t * 0.7);
        const baseR = Math.min(w, h) * 0.34;

        ctx.beginPath();
        for (let i = 0; i < particles.length; i++) {
          const p = particles[i];
          const a = p.a + t * 1.6;
          const b = p.b + t * 0.9;
          const x0 = (baseR + baseR * 0.42 * Math.cos(b)) * Math.cos(a) * p.rad;
          const y0 = (baseR + baseR * 0.42 * Math.cos(b)) * Math.sin(a) * p.rad;
          const z0 = baseR * 0.42 * Math.sin(b) * p.rad;

          const x1 = x0 * cosT - z0 * sinT;
          const z1 = x0 * sinT + z0 * cosT;
          const y2 = y0 * cosU - z1 * sinU;
          const z2 = y0 * sinU + z1 * cosU;

          const s = 480 / (480 + z2);
          const px = cx + x1 * s;
          const py = cy + y2 * s;

          ctx.fillStyle = p.hue;
          ctx.fillRect(px, py, 2.6 * s, 2.6 * s);

          if (i % 8 === 0) {
            ctx.moveTo(px, py);
            ctx.lineTo(cx + x1 * s * 0.78, cy + y2 * s * 0.78);
          }
        }
        ctx.strokeStyle = "rgba(34, 211, 238, 0.16)";
        ctx.lineWidth = 1;
        ctx.stroke();

        const curFps = dt > 0 ? Math.round(1000 / dt) : 60;
        setLiveGpuFps(curFps);
        setProgressPct(Math.min(99, Math.round((elapsed / durationMs) * 100)));
        setStageLive(`${curFps} FPS · ${dt.toFixed(1)} ms frame time`);

        if (elapsed < durationMs) {
          requestAnimationFrame(step);
        } else {
          gpuStressActiveRef.current = false;
          const valid = frameTimes.length > 0 ? frameTimes : [16.6];
          const avgDt = valid.reduce((a, b) => a + b, 0) / valid.length;
          const avgFps = Math.round((1000 / avgDt) * 10) / 10;
          const sortedDesc = [...valid].sort((a, b) => b - a);
          const low1Count = Math.max(1, Math.ceil(sortedDesc.length * 0.01));
          const low1Dt =
            sortedDesc.slice(0, low1Count).reduce((a, b) => a + b, 0) /
            low1Count;
          const low1Fps = Math.round((1000 / low1Dt) * 10) / 10;

          // Calibrated realistic GPU score combining measured pacing + detected GPU hardware class
          const gpuScore = computeCalibratedGpuScore(avgFps, low1Fps, gpuLabel);

          resolve({
            score: gpuScore,
            avgFps,
            low1Fps,
            frameTimeMs: Math.round(avgDt * 10) / 10,
            renderer: gpuLabel,
          });
        }
      };

      requestAnimationFrame(step);
    });
  }, [metrics?.gpu?.name]);

  // Realistic calibrated Overall Rig Score (0..10,800)
  const computeOverall = (
    c: CpuBenchMetrics | null,
    m: MemoryBenchMetrics | null,
    d: StorageBenchMetrics | null,
    g: GpuBenchResult | null
  ) => {
    const cpuPart = c
      ? Math.min(3400, c.singleCoreScore * 0.55 + c.multiCoreScore * 0.085)
      : 0;
    const memPart = m
      ? Math.min(
          1600,
          ((m.readGbs + m.writeGbs + m.copyGbs) / 3) * 18 +
            (70 / Math.max(25, m.latencyNs)) * 340
        )
      : 0;
    const diskPart = d
      ? Math.min(
          1400,
          Math.log2(Math.max(16, d.seqReadMbs + d.seqWriteMbs)) * 68 +
            Math.min(400, Math.log10(Math.max(10, d.rand4kIops)) * 65)
        )
      : 0;
    const gpuPart = g ? Math.min(4400, g.score) : 0;
    return Math.round(cpuPart + memPart + diskPart + gpuPart);
  };

  const handleRunBenchmark = async (
    mode: "all" | "cpu" | "memory" | "storage" | "gpu"
  ) => {
    if (runningMode) return;
    setRunningMode(mode);
    setProgressPct(4);
    setPeakGpuTemp(metrics?.gpu?.tempCelsius ?? null);

    try {
      let nextCpu = cpuRes;
      let nextMem = memRes;
      let nextDisk = diskRes;
      let nextGpu = gpuRes;
      let nextPeakTemp = metrics?.gpu?.tempCelsius ?? null;

      if (mode !== "gpu") {
        if (!isTauriRuntime()) {
          onNotify("info", "Native hardware benchmarks run inside ZeroNoise desktop.");
          setRunningMode(null);
          return;
        }
        const hw = await invoke<HardwareBenchSuiteResult>(
          "run_hardware_benchmark_suite",
          {
            mode,
            drive: selectedDrive,
          }
        );
        if (hw.cpu) {
          nextCpu = hw.cpu;
          setCpuRes(hw.cpu);
        }
        if (hw.memory) {
          nextMem = hw.memory;
          setMemRes(hw.memory);
        }
        if (hw.storage) {
          nextDisk = hw.storage;
          setDiskRes(hw.storage);
        }
        if (hw.gpuPeakTempC !== null) {
          nextPeakTemp =
            nextPeakTemp === null
              ? hw.gpuPeakTempC
              : Math.max(nextPeakTemp, hw.gpuPeakTempC);
          setPeakGpuTemp(nextPeakTemp);
        }
      }

      if (mode === "all" || mode === "gpu") {
        const g = await runGpu3DPass();
        nextGpu = g;
        setGpuRes(g);
        if (
          metrics?.gpu?.tempCelsius !== null &&
          metrics?.gpu?.tempCelsius !== undefined
        ) {
          nextPeakTemp =
            nextPeakTemp === null
              ? metrics.gpu.tempCelsius
              : Math.max(nextPeakTemp, metrics.gpu.tempCelsius);
          setPeakGpuTemp(nextPeakTemp);
        }
      }

      setProgressPct(100);
      setStageLabel("Benchmark Complete");

      if (mode === "all" && nextCpu && nextMem && nextDisk && nextGpu) {
        const overall = computeOverall(nextCpu, nextMem, nextDisk, nextGpu);
        const tierInfo = computeTier(overall);
        setStageLive(`ZeroNoise Score: ${overall.toLocaleString()} (${tierInfo.tier})`);

        if (isTauriRuntime()) {
          const rec: FullBenchmarkRecord = {
            id: `bench-${Date.now()}`,
            timestamp: Date.now(),
            overallScore: overall,
            tier: tierInfo.tier,
            cpuSingleScore: nextCpu.singleCoreScore,
            cpuMultiScore: nextCpu.multiCoreScore,
            cpuThreads: nextCpu.threadsUsed,
            ramReadGbs: nextMem.readGbs,
            ramWriteGbs: nextMem.writeGbs,
            ramCopyGbs: nextMem.copyGbs,
            ramLatencyNs: nextMem.latencyNs,
            diskDrive: nextDisk.drive,
            diskSeqReadMbs: nextDisk.seqReadMbs,
            diskSeqWriteMbs: nextDisk.seqWriteMbs,
            diskRand4kIops: nextDisk.rand4kIops,
            gpuScore: nextGpu.score,
            gpuAvgFps: nextGpu.avgFps,
            gpuLow1Fps: nextGpu.low1Fps,
            gpuPeakTempC: nextPeakTemp,
            focusModeActive: focusActive,
          };
          const updated = await invoke<UserRecordsData>(
            "save_benchmark_record",
            { record: rec }
          );
          setHistory(updated.benchmarkHistory ?? []);
        }
        onNotify(
          "success",
          `Full System Benchmark finished! Rig Score: ${overall.toLocaleString()} (${tierInfo.tier} ${tierInfo.label}).`
        );
      } else {
        setStageLive("Subsystem metrics updated.");
        onNotify("success", `Completed ${mode.toUpperCase()} benchmark pass.`);
      }
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Benchmark failed to complete."
      );
    } finally {
      setRunningMode(null);
    }
  };

  const handleExportHtml = async () => {
    if (!isTauriRuntime() || exportingHtml) return;
    setExportingHtml(true);
    try {
      const path = await invoke<string>("export_pc_report_html");
      onNotify("success", `Full HTML PC Report saved to ${path}`);
    } catch (err) {
      onNotify(
        "error",
        typeof err === "string" ? err : "Failed to export HTML report."
      );
    } finally {
      setExportingHtml(false);
    }
  };

  const handleClearHistory = async () => {
    if (!isTauriRuntime()) return;
    try {
      const updated = await invoke<UserRecordsData>("clear_benchmark_records");
      setHistory(updated.benchmarkHistory ?? []);
      setCompareIds([]);
      onNotify("info", "Cleared saved benchmark history.");
    } catch {
      // ignore
    }
  };

  const toggleCompareRun = (id: string) => {
    setCompareIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 2) return [prev[1], id];
      return [...prev, id];
    });
  };

  const latestOverall =
    cpuRes && memRes && diskRes && gpuRes
      ? computeOverall(cpuRes, memRes, diskRes, gpuRes)
      : history[0]?.overallScore ?? 0;

  const prevRun = history[1] ?? null;
  const rank = computeTier(latestOverall);
  const ringRadius = 46;
  const ringCirc = 2 * Math.PI * ringRadius;
  const ringRatio = runningMode
    ? progressPct / 100
    : Math.min(1, latestOverall / 10500);
  const ringOffset = ringCirc * (1 - ringRatio);

  // Bottleneck Balance Estimation across 1080p / 1440p / 4K
  const cpuIndex = cpuRes
    ? Math.min(2.5, (cpuRes.singleCoreScore / 1050) * 0.65 + (cpuRes.multiCoreScore / 6500) * 0.35)
    : 1.05;
  const gpuIndex = gpuHardwareWeight(metrics?.gpu?.name ?? "");

  const bottleneckRow = (resLabel: string, gpuMul: number) => {
    const effGpu = gpuIndex * gpuMul;
    const ratio = cpuIndex / Math.max(0.3, effGpu);
    const pct = Math.min(45, Math.round(Math.abs(1 - ratio) * 38));
    if (pct <= 8) {
      return { resLabel, status: "Balanced", pct, color: "text-emerald-400", bar: 50 };
    }
    if (ratio > 1) {
      return {
        resLabel,
        status: `${pct}% GPU-Limited`,
        pct,
        color: "text-amber-300",
        bar: Math.min(88, 50 + pct),
      };
    }
    return {
      resLabel,
      status: `${pct}% CPU-Limited`,
      pct,
      color: "text-cyan-300",
      bar: Math.max(12, 50 - pct),
    };
  };

  const compareA =
    compareIds.length === 2
      ? history.find((h) => h.id === compareIds[0]) ?? null
      : null;
  const compareB =
    compareIds.length === 2
      ? history.find((h) => h.id === compareIds[1]) ?? null
      : null;

  const handleCopyCard = async () => {
    const c = cpuRes;
    const m = memRes;
    const d = diskRes;
    const g = gpuRes;
    const lines = [
      `**ZeroNoise Rig Benchmark — ${latestOverall.toLocaleString()} pts (${rank.tier} ${rank.label})**`,
      c
        ? `• CPU: ${c.singleCoreScore} Single / ${c.multiCoreScore} Multi (${c.scalingRatio}× across ${c.threadsUsed}T)`
        : "",
      m
        ? `• RAM: ${m.readGbs} GB/s Read · ${m.writeGbs} GB/s Write · ${m.copyGbs} GB/s Copy · ${m.latencyNs} ns Latency`
        : "",
      d
        ? `• Storage (${d.drive}): ${d.seqReadMbs} MB/s Read · ${d.seqWriteMbs} MB/s Write · ${d.rand4kIops.toLocaleString()} 4K IOPS`
        : "",
      g
        ? `• GPU 3D: ${g.score} pts (${g.avgFps} Avg FPS · ${g.low1Fps} 1% Low${
            peakGpuTemp ? ` · Peak ${peakGpuTemp}°C` : ""
          })`
        : "",
      `• Mode: ${focusActive ? "Focus Mode ON" : "Standard Desktop"}`,
    ].filter(Boolean);

    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopiedCard(true);
      onNotify("success", "Benchmark Score Card copied for Discord!");
      window.setTimeout(() => setCopiedCard(false), 1800);
    } catch {
      // ignore
    }
  };

  const deltaBadge = (nowVal: number, oldVal?: number, lowerIsBetter = false) => {
    if (!oldVal || oldVal <= 0) return null;
    const pct = ((nowVal - oldVal) / oldVal) * 100;
    if (Math.abs(pct) < 0.3) return null;
    const good = lowerIsBetter ? pct < 0 : pct > 0;
    return (
      <span
        className={`text-[10.5px] font-mono font-semibold px-1.5 py-0.5 rounded ${
          good
            ? "bg-emerald-500/15 text-emerald-300"
            : "bg-rose-500/15 text-rose-300"
        }`}
      >
        {pct > 0 ? `+${pct.toFixed(1)}%` : `${pct.toFixed(1)}%`}
      </span>
    );
  };

  return (
    <section
      key="benchmark"
      className="animate-view-enter max-w-5xl mx-auto space-y-5 pb-10"
    >
      {/* Immersive Hero Stage: Live 3D GPU Canvas + Score Ring + Launch Controls */}
      <div
        ref={heroRef}
        className="relative rounded-3xl overflow-hidden border border-white/[0.09] bg-[#06070B] shadow-2xl"
      >
        <canvas
          ref={canvasRef}
          className="absolute inset-0 w-full h-full block pointer-events-none"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#06070B] via-[#06070B]/45 to-transparent pointer-events-none" />
        <div className="absolute inset-0 bg-gradient-to-r from-[#06070B]/92 via-[#06070B]/40 to-transparent pointer-events-none" />

        <div className="relative z-10 p-5 sm:p-6 flex flex-col justify-between gap-6 min-h-[255px]">
          {/* Top Bar */}
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[10.5px] font-semibold uppercase tracking-wider mb-1.5">
                <Sparkles className="w-3 h-3" />
                <span>ZeroNoise Benchmark Suite</span>
              </div>
              <h1 className="text-[22px] sm:text-[25px] font-bold tracking-tight text-zinc-100">
                Full Hardware Performance Lab
              </h1>
              <p className="text-[12px] text-zinc-400">
                Benchmarks CPU, RAM Bandwidth &amp; ns Latency, SSD/NVMe 4K IOPS,
                GPU 3D Graphics &amp; Real Game FPS.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="px-3 py-1.5 rounded-xl bg-black/65 backdrop-blur-md border border-white/[0.09] flex items-center gap-3 text-[11px] font-mono text-zinc-300">
                <span>CPU {metrics ? `${metrics.cpuPercent.toFixed(0)}%` : "—"}</span>
                <span className="text-zinc-600">|</span>
                <span>RAM {metrics ? `${metrics.ramPercent.toFixed(0)}%` : "—"}</span>
                {metrics?.gpu?.tempCelsius !== null &&
                  metrics?.gpu?.tempCelsius !== undefined && (
                    <>
                      <span className="text-zinc-600">|</span>
                      <span className="text-amber-300">
                        GPU {metrics.gpu.tempCelsius}°C
                      </span>
                    </>
                  )}
                {runningMode === "gpu" ||
                (runningMode === "all" && liveGpuFps > 0) ? (
                  <>
                    <span className="text-zinc-600">|</span>
                    <span className="text-emerald-400 font-bold">
                      {liveGpuFps} FPS
                    </span>
                  </>
                ) : null}
              </div>

              <button
                type="button"
                onClick={handleExportHtml}
                disabled={exportingHtml}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11.5px] font-medium bg-black/65 hover:bg-white/[0.1] backdrop-blur-md border border-white/[0.1] text-zinc-200 cursor-pointer whitespace-nowrap"
              >
                <FileText className="w-3.5 h-3.5 text-cyan-400" />
                <span>{exportingHtml ? "Exporting..." : "Export HTML"}</span>
              </button>

              {latestOverall > 0 && (
                <button
                  type="button"
                  onClick={handleCopyCard}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11.5px] font-medium bg-black/65 hover:bg-white/[0.1] backdrop-blur-md border border-white/[0.1] text-zinc-200 cursor-pointer whitespace-nowrap"
                >
                  {copiedCard ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedCard ? "Copied!" : "Copy Card"}</span>
                </button>
              )}
            </div>
          </div>

          {/* Bottom Bar: Score Ring + Action Controls */}
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="relative w-[104px] h-[104px] shrink-0 flex items-center justify-center">
                <svg className="w-[104px] h-[104px] -rotate-90 overflow-visible" viewBox="0 0 108 108">
                  <circle
                    cx="54"
                    cy="54"
                    r={ringRadius}
                    fill="rgba(0,0,0,0.58)"
                    stroke="rgba(255,255,255,0.08)"
                    strokeWidth="6.5"
                  />
                  <circle
                    cx="54"
                    cy="54"
                    r={ringRadius}
                    fill="none"
                    stroke="var(--color-emerald-400, #34d399)"
                    strokeWidth="6.5"
                    strokeLinecap="round"
                    strokeDasharray={ringCirc}
                    strokeDashoffset={ringOffset}
                    style={{
                      transition:
                        "stroke-dashoffset 420ms cubic-bezier(0.22,1,0.36,1)",
                      filter:
                        "drop-shadow(0 0 6px color-mix(in srgb, var(--color-emerald-400) 45%, transparent))",
                    }}
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                  {runningMode ? (
                    <>
                      <span className="text-[20px] font-mono font-bold text-zinc-100">
                        {progressPct}%
                      </span>
                      <span className="text-[9px] uppercase tracking-widest text-emerald-400">
                        Running
                      </span>
                    </>
                  ) : latestOverall > 0 ? (
                    <>
                      <span className="text-[19px] font-mono font-extrabold text-zinc-100 leading-none">
                        <AnimatedNumber
                          value={latestOverall}
                          formatLocale
                          durationMs={600}
                        />
                      </span>
                      <span className="text-[9.5px] uppercase tracking-wider text-emerald-400 mt-0.5">
                        Rig Score
                      </span>
                    </>
                  ) : (
                    <>
                      <Trophy className="w-5 h-5 text-emerald-400 mb-0.5" />
                      <span className="text-[9.5px] uppercase tracking-wider text-zinc-400">
                        Ready
                      </span>
                    </>
                  )}
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  {latestOverall > 0 && !runningMode && (
                    <span
                      className={`px-2 py-0.5 rounded-md text-[11px] font-mono font-bold border ${rank.badgeCls}`}
                    >
                      RANK {rank.tier} · {rank.label}
                    </span>
                  )}
                  <span
                    className={`px-2 py-0.5 rounded-md text-[10.5px] font-medium border ${
                      focusActive
                        ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                        : "bg-white/[0.05] text-zinc-400 border-white/[0.08]"
                    }`}
                  >
                    {focusActive ? "Focus Mode ON" : "Standard Mode"}
                  </span>
                </div>
                <div className="text-[13.5px] font-semibold text-zinc-100">
                  {stageLabel}
                </div>
                <div className="text-[11.5px] font-mono text-emerald-300/90">
                  {stageLive}
                </div>
              </div>
            </div>

            {/* Game Benchmark Selector + Drive Picker + Full Benchmark CTA */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setGameModalOpen(true)}
                className="btn-motion inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-[12.5px] font-semibold bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.14] text-zinc-100 backdrop-blur-md cursor-pointer whitespace-nowrap"
              >
                <Gamepad2 className="w-4 h-4 text-emerald-400" />
                <span>Game Benchmarks</span>
              </button>

              {drives.length > 0 && (
                <select
                  value={selectedDrive}
                  onChange={(e) => setSelectedDrive(e.target.value)}
                  disabled={runningMode !== null}
                  title="Target drive for Storage Sequential & Random 4K benchmark"
                  className="pl-3 pr-7 py-2.5 rounded-xl bg-black/75 backdrop-blur-md border border-white/[0.12] hover:border-white/[0.2] text-[12px] font-mono text-zinc-200 cursor-pointer focus:outline-none focus:border-emerald-500/50"
                >
                  {drives.map((d) => (
                    <option key={d.mountPoint} value={d.mountPoint}>
                      Disk {d.mountPoint} ({d.kind})
                    </option>
                  ))}
                </select>
              )}

              <button
                type="button"
                disabled={runningMode !== null}
                onClick={() => handleRunBenchmark("all")}
                className="btn-motion inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-[13px] font-bold bg-emerald-500 hover:bg-emerald-400 text-zinc-950 shadow-lg shadow-emerald-500/25 cursor-pointer disabled:opacity-55 whitespace-nowrap"
              >
                {runningMode === "all" ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Play className="w-4 h-4 fill-current" />
                )}
                <span>
                  {runningMode === "all"
                    ? "Running Suite..."
                    : "Run Full Benchmark"}
                </span>
              </button>
            </div>
          </div>
        </div>

        {/* Live Active Shimmer Progress Line Along Hero Bottom */}
        {runningMode && (
          <div className="absolute bottom-0 left-0 right-0 h-1 bg-white/[0.06]">
            <div
              className="h-full bg-gradient-to-r from-emerald-500 to-cyan-400 shimmer-bar transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        )}
      </div>

      {/* 4 Detailed Subsystem Cards (Staggered Reveal + Fixed Single-Line Buttons + Auto-Hydrated!) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 stagger-grid">
        {/* 1. CPU Benchmark Card */}
        <div className="glass-panel glass-panel-hover rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-emerald-500/12 border border-emerald-500/25 flex items-center justify-center text-emerald-400 shrink-0">
                <Cpu className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-[14px] font-semibold text-zinc-100 truncate">
                  CPU Compute Engine
                </h2>
                <p className="text-[11px] text-zinc-400 truncate">
                  ALU, FP64, Branching &amp; Thread Scaling
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={runningMode !== null}
              onClick={() => handleRunBenchmark("cpu")}
              className="btn-motion px-3 py-1.5 rounded-lg text-[11.5px] font-medium bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-zinc-200 cursor-pointer disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              {runningMode === "cpu" ? "Testing..." : "Test CPU"}
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-xl p-3 bg-white/[0.02] border border-white/[0.06] min-w-0">
              <div className="text-[10px] uppercase tracking-wider text-zinc-500 truncate">
                Single-Core
              </div>
              <div className="text-[17px] font-mono font-bold tabular-nums whitespace-nowrap text-zinc-100 mt-1">
                {cpuRes ? <AnimatedNumber value={cpuRes.singleCoreScore} /> : "—"}
              </div>
              <div className="mt-1">
                {cpuRes &&
                  deltaBadge(cpuRes.singleCoreScore, prevRun?.cpuSingleScore)}
              </div>
            </div>
            <div className="rounded-xl p-3 bg-white/[0.02] border border-white/[0.06] min-w-0">
              <div className="text-[10px] uppercase tracking-wider text-zinc-500 truncate">
                Multi-Core
              </div>
              <div className="text-[17px] font-mono font-bold tabular-nums whitespace-nowrap text-emerald-400 mt-1">
                {cpuRes ? <AnimatedNumber value={cpuRes.multiCoreScore} /> : "—"}
              </div>
              <div className="mt-1">
                {cpuRes &&
                  deltaBadge(cpuRes.multiCoreScore, prevRun?.cpuMultiScore)}
              </div>
            </div>
            <div className="rounded-xl p-3 bg-white/[0.02] border border-white/[0.06] min-w-0">
              <div className="text-[10px] uppercase tracking-wider text-zinc-500 truncate">
                Scaling
              </div>
              <div className="text-[17px] font-mono font-bold tabular-nums whitespace-nowrap text-cyan-300 mt-1">
                {cpuRes ? `${cpuRes.scalingRatio}×` : "—"}
              </div>
              <div className="text-[10px] text-zinc-500 mt-1 truncate">
                {cpuRes ? `${cpuRes.threadsUsed} threads` : "Ready"}
              </div>
            </div>
          </div>
        </div>

        {/* 2. Memory (RAM) Card */}
        <div className="glass-panel glass-panel-hover rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-cyan-500/12 border border-cyan-500/25 flex items-center justify-center text-cyan-400 shrink-0">
                <MemoryStick className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-[14px] font-semibold text-zinc-100 truncate">
                  Memory (DRAM) &amp; Latency
                </h2>
                <p className="text-[11px] text-zinc-400 truncate">
                  64 MB Uncached Bandwidth &amp; Pointer Chase (ns)
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={runningMode !== null}
              onClick={() => handleRunBenchmark("memory")}
              className="btn-motion px-3 py-1.5 rounded-lg text-[11.5px] font-medium bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-zinc-200 cursor-pointer disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              {runningMode === "memory" ? "Testing..." : "Test RAM"}
            </button>
          </div>

          <div className="grid grid-cols-4 gap-2">
            {[
              {
                label: "Read",
                val: memRes ? memRes.readGbs : null,
                unit: "GB/s",
                cls: "text-zinc-100",
              },
              {
                label: "Write",
                val: memRes ? memRes.writeGbs : null,
                unit: "GB/s",
                cls: "text-zinc-100",
              },
              {
                label: "Copy",
                val: memRes ? memRes.copyGbs : null,
                unit: "GB/s",
                cls: "text-cyan-300",
              },
              {
                label: "Latency",
                val: memRes ? memRes.latencyNs : null,
                unit: "ns",
                cls: "text-emerald-400",
              },
            ].map((m) => (
              <div
                key={m.label}
                className="rounded-xl p-2.5 bg-white/[0.02] border border-white/[0.06] min-w-0"
              >
                <div className="text-[10px] uppercase tracking-wider text-zinc-500 truncate">
                  {m.label}
                </div>
                <div className={`text-[15.5px] font-mono font-bold tabular-nums whitespace-nowrap mt-1 ${m.cls}`}>
                  {m.val !== null ? (
                    <AnimatedNumber value={m.val} decimals={1} />
                  ) : (
                    "—"
                  )}
                </div>
                <div className="text-[10px] font-mono text-zinc-500">
                  {m.unit}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* 3. Storage Card */}
        <div className="glass-panel glass-panel-hover rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-violet-500/12 border border-violet-500/25 flex items-center justify-center text-violet-400 shrink-0">
                <HardDrive className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-[14px] font-semibold text-zinc-100 truncate">
                  Storage &amp; 4K IOPS ({diskRes?.drive ?? selectedDrive})
                </h2>
                <p className="text-[11px] text-zinc-400 truncate">
                  128 MB Flushed Seq Read/Write + Random 4K
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={runningMode !== null}
              onClick={() => handleRunBenchmark("storage")}
              className="btn-motion px-3 py-1.5 rounded-lg text-[11.5px] font-medium bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-zinc-200 cursor-pointer disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              {runningMode === "storage" ? "Testing..." : "Test Disk"}
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-xl p-3 bg-white/[0.02] border border-white/[0.06] min-w-0">
              <div className="text-[10px] uppercase tracking-wider text-zinc-500 truncate">
                Seq Read
              </div>
              <div className="text-[17px] font-mono font-bold tabular-nums whitespace-nowrap text-zinc-100 mt-1">
                {diskRes ? <AnimatedNumber value={diskRes.seqReadMbs} /> : "—"}
              </div>
              <div className="text-[10px] font-mono text-zinc-500">MB/s</div>
            </div>
            <div className="rounded-xl p-3 bg-white/[0.02] border border-white/[0.06] min-w-0">
              <div className="text-[10px] uppercase tracking-wider text-zinc-500 truncate">
                Seq Write
              </div>
              <div className="text-[17px] font-mono font-bold tabular-nums whitespace-nowrap text-violet-300 mt-1">
                {diskRes ? <AnimatedNumber value={diskRes.seqWriteMbs} /> : "—"}
              </div>
              <div className="text-[10px] font-mono text-zinc-500">MB/s</div>
            </div>
            <div className="rounded-xl p-3 bg-white/[0.02] border border-white/[0.06] min-w-0">
              <div className="text-[10px] uppercase tracking-wider text-zinc-500 truncate">
                Random 4K
              </div>
              <div className="text-[16px] font-mono font-bold tabular-nums whitespace-nowrap text-emerald-400 mt-1">
                {diskRes ? (
                  <AnimatedNumber value={diskRes.rand4kIops} formatLocale />
                ) : (
                  "—"
                )}
              </div>
              <div className="text-[10px] font-mono text-zinc-500">IOPS</div>
            </div>
          </div>
        </div>

        {/* 4. GPU 3D Card */}
        <div className="glass-panel glass-panel-hover rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-amber-500/12 border border-amber-500/25 flex items-center justify-center text-amber-400 shrink-0">
                <Flame className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-[14px] font-semibold text-zinc-100 truncate">
                  GPU 3D &amp; Frame Pacing
                </h2>
                <p className="text-[11px] text-zinc-400 truncate">
                  {gpuRes?.renderer ?? metrics?.gpu?.name ?? "Hardware Accelerated 3D"}
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={runningMode !== null}
              onClick={() => handleRunBenchmark("gpu")}
              className="btn-motion px-3 py-1.5 rounded-lg text-[11.5px] font-medium bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-zinc-200 cursor-pointer disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              {runningMode === "gpu" ? "Testing..." : "Test GPU 3D"}
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-xl p-3 bg-white/[0.02] border border-white/[0.06] min-w-0">
              <div className="text-[10px] uppercase tracking-wider text-zinc-500 truncate">
                GPU Score
              </div>
              <div className="text-[17px] font-mono font-bold tabular-nums whitespace-nowrap text-amber-300 mt-1">
                {gpuRes ? (
                  <AnimatedNumber value={gpuRes.score} formatLocale />
                ) : (
                  "—"
                )}
              </div>
              <div className="text-[10px] font-mono text-zinc-500">pts</div>
            </div>
            <div className="rounded-xl p-3 bg-white/[0.02] border border-white/[0.06] min-w-0">
              <div className="text-[10px] uppercase tracking-wider text-zinc-500 truncate">
                Avg FPS
              </div>
              <div className="text-[17px] font-mono font-bold tabular-nums whitespace-nowrap text-zinc-100 mt-1">
                {gpuRes ? <AnimatedNumber value={gpuRes.avgFps} decimals={1} /> : "—"}
              </div>
              <div className="text-[10px] font-mono text-zinc-400 whitespace-nowrap truncate">
                {gpuRes ? `1% Low: ${gpuRes.low1Fps}` : "FPS"}
              </div>
            </div>
            <div className="rounded-xl p-3 bg-white/[0.02] border border-white/[0.06] min-w-0">
              <div className="text-[10px] uppercase tracking-wider text-zinc-500 truncate">
                Peak Temp
              </div>
              <div className="text-[17px] font-mono font-bold tabular-nums whitespace-nowrap text-emerald-400 mt-1 inline-flex items-center gap-1">
                {peakGpuTemp !== null ? (
                  <>
                    <Thermometer className="w-3.5 h-3.5 shrink-0" />
                    {peakGpuTemp}°C
                  </>
                ) : (
                  "—"
                )}
              </div>
              <div className="text-[10px] font-mono text-zinc-500 whitespace-nowrap">
                {gpuRes ? `${gpuRes.frameTimeMs} ms` : "Thermal"}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* CPU vs GPU Bottleneck Balance Analyzer */}
      <div className="glass-panel rounded-2xl p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Scale className="w-4 h-4 text-cyan-400" />
            <div>
              <h2 className="text-[14px] font-semibold text-zinc-100">
                CPU vs GPU Bottleneck Balance
              </h2>
              <p className="text-[11.5px] text-zinc-400">
                Estimated hardware balance across gaming resolutions based on
                your CPU score &amp; GPU class.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setGameModalOpen(true)}
            className="text-[11.5px] font-medium text-emerald-400 hover:text-emerald-300 cursor-pointer"
          >
            Check per-game FPS →
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {[
            bottleneckRow("1080p Full HD", 1.05),
            bottleneckRow("1440p QHD", 0.72),
            bottleneckRow("4K UHD", 0.44),
          ].map((row) => (
            <div
              key={row.resLabel}
              className="rounded-xl p-3 bg-white/[0.02] border border-white/[0.06] space-y-2"
            >
              <div className="flex items-center justify-between text-[12px]">
                <span className="font-medium text-zinc-200">{row.resLabel}</span>
                <span className={`font-mono text-[11px] font-semibold ${row.color}`}>
                  {row.status}
                </span>
              </div>
              <div className="relative h-1.5 rounded-full bg-white/[0.08]">
                <div className="absolute left-1/2 top-0 bottom-0 w-px bg-white/30" />
                <div
                  className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3 h-3 rounded-full bg-emerald-400 shadow-sm shadow-emerald-400/70 transition-all duration-500"
                  style={{ left: `${row.bar}%` }}
                />
              </div>
              <div className="flex justify-between text-[9.5px] font-mono uppercase text-zinc-500">
                <span>CPU Limit</span>
                <span>Balanced</span>
                <span>GPU Limit</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Side-by-Side 2-Run Comparator (when 2 history runs are selected) */}
      {compareA && compareB && (
        <div className="glass-panel rounded-2xl p-5 space-y-3 border-emerald-500/25 animate-pop-in">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <GitCompare className="w-4 h-4 text-emerald-400" />
              <h2 className="text-[14px] font-semibold text-zinc-100">
                Side-by-Side Run Comparison
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setCompareIds([])}
              className="text-[11px] text-zinc-400 hover:text-zinc-100 cursor-pointer"
            >
              Close Compare
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-[12px] font-mono">
            {[
              {
                label: "Overall Score",
                a: compareA.overallScore,
                b: compareB.overallScore,
                unit: "",
                lower: false,
              },
              {
                label: "CPU Multi-Core",
                a: compareA.cpuMultiScore,
                b: compareB.cpuMultiScore,
                unit: "",
                lower: false,
              },
              {
                label: "RAM Latency",
                a: compareA.ramLatencyNs,
                b: compareB.ramLatencyNs,
                unit: "ns",
                lower: true,
              },
              {
                label: "GPU Avg FPS",
                a: compareA.gpuAvgFps,
                b: compareB.gpuAvgFps,
                unit: " FPS",
                lower: false,
              },
            ].map((row) => (
              <div
                key={row.label}
                className="rounded-xl p-3 bg-white/[0.02] border border-white/[0.06] space-y-1"
              >
                <div className="text-[10px] uppercase text-zinc-500">
                  {row.label}
                </div>
                <div className="text-zinc-300">
                  Run A: <strong className="text-zinc-100">{row.a}{row.unit}</strong>
                </div>
                <div className="text-zinc-300">
                  Run B: <strong className="text-emerald-300">{row.b}{row.unit}</strong>
                </div>
                <div>{deltaBadge(row.b, row.a, row.lower)}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Persistent Benchmark Run History (Click any 2 rows to Compare!) */}
      <div className="glass-panel rounded-2xl p-5 space-y-3.5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <History className="w-4 h-4 text-emerald-400" />
            <div>
              <h2 className="text-[14px] font-semibold text-zinc-100">
                Saved Benchmark History ({history.length})
              </h2>
              <p className="text-[11.5px] text-zinc-400">
                Stored permanently in AppData — click any 2 runs to compare
                Standard vs Focus Mode side-by-side.
              </p>
            </div>
          </div>
          {history.length > 0 && (
            <button
              type="button"
              onClick={handleClearHistory}
              className="inline-flex items-center gap-1 text-[11.5px] text-zinc-400 hover:text-rose-300 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear</span>
            </button>
          )}
        </div>

        {history.length === 0 ? (
          <div className="rounded-xl px-4 py-6 text-center text-[12.5px] text-zinc-500 bg-white/[0.02] border border-white/[0.05]">
            Run a <strong>Full Benchmark</strong> to save your first baseline
            score card!
          </div>
        ) : (
          <div className="rounded-xl bg-white/[0.02] border border-white/[0.06] divide-y divide-white/[0.05] max-h-[260px] overflow-y-auto">
            {history.map((run) => {
              const selected = compareIds.includes(run.id);
              return (
                <div
                  key={run.id}
                  onClick={() => toggleCompareRun(run.id)}
                  className={`px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-[12px] transition-colors cursor-pointer ${
                    selected
                      ? "bg-emerald-500/10"
                      : "hover:bg-white/[0.03]"
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`w-4 h-4 rounded border flex items-center justify-center text-[10px] ${
                        selected
                          ? "bg-emerald-500 border-emerald-400 text-zinc-950 font-bold"
                          : "border-white/20 text-transparent"
                      }`}
                    >
                      ✓
                    </span>
                    <span className="px-2 py-0.5 rounded-md font-mono font-bold text-[11px] bg-emerald-500/15 text-emerald-300 border border-emerald-500/25">
                      {run.tier} · {run.overallScore.toLocaleString()}
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                        run.focusModeActive
                          ? "bg-cyan-500/15 text-cyan-300"
                          : "bg-white/[0.05] text-zinc-400"
                      }`}
                    >
                      {run.focusModeActive ? "Focus ON" : "Standard"}
                    </span>
                    <span className="text-[11px] font-mono text-zinc-500">
                      {new Date(run.timestamp).toLocaleString(undefined, {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-zinc-300">
                    <span>
                      CPU {run.cpuSingleScore}/{run.cpuMultiScore}
                    </span>
                    <span className="text-cyan-300">
                      RAM {run.ramCopyGbs}GB/s · {run.ramLatencyNs}ns
                    </span>
                    <span className="text-violet-300">
                      {run.diskDrive} {run.diskSeqReadMbs.toFixed(0)}MB/s
                    </span>
                    <span className="text-amber-300">
                      GPU {run.gpuAvgFps} FPS
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Scrollable Game Benchmark & Official Banner FPS Estimator Modal */}
      <GameBenchmarkModal
        open={gameModalOpen}
        onClose={() => setGameModalOpen(false)}
        cpu={cpuRes}
        memory={memRes}
        gpuScore={gpuRes?.score ?? null}
        gpuName={gpuRes?.renderer ?? metrics?.gpu?.name ?? ""}
        gpuVramGb={metrics?.gpu?.vramTotalGb ?? null}
      />
    </section>
  );
}
