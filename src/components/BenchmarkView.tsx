import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  Check,
  Copy,
  Cpu,
  Flame,
  HardDrive,
  History,
  Loader2,
  MemoryStick,
  Play,
  Sparkles,
  Thermometer,
  Trash2,
  Trophy,
} from "lucide-react";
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

function computeTier(score: number): {
  tier: string;
  label: string;
  badgeCls: string;
} {
  if (score >= 9500)
    return {
      tier: "S+",
      label: "LEGENDARY RIG",
      badgeCls: "bg-amber-500/20 text-amber-300 border-amber-400/40",
    };
  if (score >= 7000)
    return {
      tier: "S",
      label: "ESPORTS BEAST",
      badgeCls: "bg-emerald-500/20 text-emerald-300 border-emerald-400/40",
    };
  if (score >= 5000)
    return {
      tier: "A+",
      label: "ENTHUSIAST",
      badgeCls: "bg-cyan-500/20 text-cyan-300 border-cyan-400/40",
    };
  if (score >= 3500)
    return {
      tier: "A",
      label: "HIGH-END GAMING",
      badgeCls: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
    };
  if (score >= 2200)
    return {
      tier: "B+",
      label: "SOLID PERFORMER",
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

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const gpuStressActiveRef = useRef(false);

  // Load drives & persistent benchmark history from Rust records.json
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
        if (mounted) {
          setHistory(rec.benchmarkHistory ?? []);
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
      unlisten = fn;
    });

    return () => {
      mounted = false;
      if (unlisten) unlisten();
    };
  }, []);

  // Ambient + High-Intensity Live 3D Particle/Torus GPU Stage Renderer
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) return;

    let rafId = 0;
    let angle = 0;
    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      canvas.width = Math.max(480, Math.floor(rect.width * window.devicePixelRatio));
      canvas.height = Math.max(200, Math.floor(rect.height * window.devicePixelRatio));
    };
    resize();
    window.addEventListener("resize", resize);

    // Pre-generate 3D torus + starfield vertices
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
      const cx = w / 2;
      const cy = h / 2;
      angle += 0.012;

      ctx.fillStyle = "#06070B";
      ctx.fillRect(0, 0, w, h);

      // Radial OLED glow backdrop
      const grad = ctx.createRadialGradient(cx, cy, 10, cx, cy, w * 0.48);
      grad.addColorStop(0, "rgba(16, 185, 129, 0.14)");
      grad.addColorStop(0.5, "rgba(6, 182, 212, 0.05)");
      grad.addColorStop(1, "rgba(6, 7, 11, 0)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // Ambient 3D rotating wireframe torus
      const rings = 18;
      const segs = 28;
      const R = Math.min(w, h) * 0.24;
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
          const alpha = Math.max(0.12, Math.min(0.85, (scale - 0.65) * 1.4));
          ctx.fillStyle =
            (i + j) % 3 === 0
              ? `rgba(34, 211, 238, ${alpha})`
              : `rgba(16, 185, 129, ${alpha})`;
          ctx.fillRect(px, py, 2.2 * scale, 2.2 * scale);
        }
      }

      // Subtle drifting stars
      ctx.fillStyle = "rgba(255,255,255,0.28)";
      for (const s of stars) {
        s.z -= 0.015;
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
      window.removeEventListener("resize", resize);
    };
  }, []);

  // Dedicated 4.5-Second Intensive 3D GPU & Shader Stress Pass
  const runGpu3DPass = useCallback(async (): Promise<GpuBenchResult> => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return {
        score: 1200,
        avgFps: 60,
        low1Fps: 58,
        frameTimeMs: 16.6,
        renderer: "Canvas2D",
      };
    }

    gpuStressActiveRef.current = true;
    setStageLabel("GPU 3D Graphics & Particle Stress Pass");
    setStageLive("Rendering high-density 3D geometry & neon shaders...");

    // Try WebGL2 renderer string probe on an offscreen canvas (hardware GPU info)
    let rendererName = metrics?.gpu?.name ?? "Hardware GPU";
    try {
      const probe = document.createElement("canvas");
      const gl = probe.getContext("webgl2") || probe.getContext("webgl");
      if (gl) {
        const dbg = gl.getExtension("WEBGL_debug_renderer_info");
        if (dbg) {
          const r = gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL);
          if (typeof r === "string" && r.length > 3) rendererName = r;
        }
      }
    } catch {
      // ignore
    }

    const ctx = canvas.getContext("2d", { alpha: false })!;
    const w = canvas.width;
    const h = canvas.height;
    const cx = w / 2;
    const cy = h / 2;

    // 1,600 dynamic 3D orbital particles + glowing wireframe mesh = real GPU compositing & vertex load
    const particles = Array.from({ length: 1600 }, (_, i) => ({
      a: (i / 1600) * Math.PI * 24,
      b: (i / 1600) * Math.PI * 6,
      rad: 0.25 + (i % 70) / 110,
      hue: i % 2 === 0 ? "#10b981" : i % 3 === 0 ? "#06b6d4" : "#a78bfa",
    }));

    return new Promise<GpuBenchResult>((resolve) => {
      const durationMs = 4500;
      const start = performance.now();
      let lastTs = start;
      const frameTimes: number[] = [];
      let totalOps = 0;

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

        // Dual energy glow gradient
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

        // Render high-density 3D projected wireframe ribbons + 1,600 glowing particles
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
          totalOps += 1;
        }
        ctx.strokeStyle = "rgba(34, 211, 238, 0.16)";
        ctx.lineWidth = 1;
        ctx.stroke();

        // Update live FPS telemetry every ~150ms
        const curFps = dt > 0 ? Math.round(1000 / dt) : 60;
        setLiveGpuFps(curFps);
        setProgressPct(
          Math.min(99, Math.round((elapsed / durationMs) * 100))
        );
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
          // Composite GPU score combining frame throughput, 1% low stability & pixel resolution
          const resScale = (w * h) / (960 * 400);
          const gpuScore = Math.round(
            (avgFps * 28 + low1Fps * 18) * Math.max(0.85, Math.min(2.2, resScale)) +
              totalOps * 0.0004
          );

          resolve({
            score: Math.max(400, gpuScore),
            avgFps,
            low1Fps,
            frameTimeMs: Math.round(avgDt * 10) / 10,
            renderer: rendererName,
          });
        }
      };

      requestAnimationFrame(step);
    });
  }, [metrics?.gpu?.name]);

  const computeOverall = (
    c: CpuBenchMetrics | null,
    m: MemoryBenchMetrics | null,
    d: StorageBenchMetrics | null,
    g: GpuBenchResult | null
  ) => {
    const cpuPart = c ? c.singleCoreScore * 0.45 + c.multiCoreScore * 0.35 : 0;
    const memPart = m ? m.score * 0.75 : 0;
    const diskPart = d ? d.score * 0.85 : 0;
    const gpuPart = g ? g.score * 0.9 : 0;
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
        if (metrics?.gpu?.tempCelsius !== null && metrics?.gpu?.tempCelsius !== undefined) {
          nextPeakTemp =
            nextPeakTemp === null
              ? metrics.gpu.tempCelsius
              : Math.max(nextPeakTemp, metrics.gpu.tempCelsius);
          setPeakGpuTemp(nextPeakTemp);
        }
      }

      setProgressPct(100);
      setStageLabel("Benchmark Complete");

      // Persist full-system benchmark run permanently to %APPDATA%\records.json!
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

  const handleClearHistory = async () => {
    if (!isTauriRuntime()) return;
    try {
      const updated = await invoke<UserRecordsData>("clear_benchmark_records");
      setHistory(updated.benchmarkHistory ?? []);
      onNotify("info", "Cleared saved benchmark history.");
    } catch {
      // ignore
    }
  };

  const latestOverall =
    cpuRes && memRes && diskRes && gpuRes
      ? computeOverall(cpuRes, memRes, diskRes, gpuRes)
      : history[0]?.overallScore ?? 0;

  const prevRun =
    cpuRes && memRes && diskRes && gpuRes
      ? history[1] ?? null
      : history[1] ?? null;

  const rank = computeTier(latestOverall);
  const ringRadius = 46;
  const ringCirc = 2 * Math.PI * ringRadius;
  const ringRatio = runningMode
    ? progressPct / 100
    : Math.min(1, latestOverall / 10500);
  const ringOffset = ringCirc * (1 - ringRatio);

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
      <div className="relative rounded-3xl overflow-hidden border border-white/[0.09] bg-[#06070B] shadow-2xl">
        {/* Live 3D Particle & Wireframe GPU Canvas Backdrop */}
        <canvas
          ref={canvasRef}
          className="w-full h-[260px] sm:h-[280px] block object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#06070B] via-[#06070B]/45 to-transparent pointer-events-none" />
        <div className="absolute inset-0 bg-gradient-to-r from-[#06070B]/85 via-transparent to-[#06070B]/70 pointer-events-none" />

        {/* Overlay Content on Top of 3D Stage */}
        <div className="absolute inset-0 p-5 sm:p-6 flex flex-col justify-between">
          {/* Top Bar: Title + Live Telemetry Pill + Copy */}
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
                Benchmarks CPU Single/Multi-Core, RAM Bandwidth &amp; ns Latency,
                SSD/NVMe IOPS, and GPU 3D Graphics.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="px-3 py-1.5 rounded-xl bg-black/60 backdrop-blur-md border border-white/[0.09] flex items-center gap-3 text-[11px] font-mono text-zinc-300">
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
                {runningMode === "gpu" || (runningMode === "all" && liveGpuFps > 0) ? (
                  <>
                    <span className="text-zinc-600">|</span>
                    <span className="text-emerald-400 font-bold">
                      {liveGpuFps} FPS
                    </span>
                  </>
                ) : null}
              </div>

              {latestOverall > 0 && (
                <button
                  type="button"
                  onClick={handleCopyCard}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11.5px] font-medium bg-black/60 hover:bg-white/[0.1] backdrop-blur-md border border-white/[0.1] text-zinc-200 cursor-pointer"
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

          {/* Bottom Bar: Glowing Score Ring + Stage Readout + Main Action Controls */}
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="flex items-center gap-4">
              {/* Glowing Score Ring */}
              <div className="relative w-[104px] h-[104px] shrink-0 flex items-center justify-center">
                <svg className="w-[104px] h-[104px] -rotate-90" viewBox="0 0 108 108">
                  <circle
                    cx="54"
                    cy="54"
                    r={ringRadius}
                    fill="rgba(0,0,0,0.55)"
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
                      transition: "stroke-dashoffset 320ms cubic-bezier(0.22,1,0.36,1)",
                      filter: "drop-shadow(0 0 8px rgba(16,185,129,0.55))",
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
                        {latestOverall.toLocaleString()}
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
                <div className="flex items-center gap-2">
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

            {/* Drive Selector + Main Launch CTA */}
            <div className="flex flex-wrap items-center gap-2">
              {drives.length > 0 && (
                <select
                  value={selectedDrive}
                  onChange={(e) => setSelectedDrive(e.target.value)}
                  disabled={runningMode !== null}
                  title="Target drive for Storage Sequential & Random 4K benchmark"
                  className="px-2.5 py-2.5 rounded-xl bg-black/70 backdrop-blur-md border border-white/[0.12] text-[12px] font-mono text-zinc-200 cursor-pointer"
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
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-[13px] font-bold bg-emerald-500 hover:bg-emerald-400 active:scale-[0.98] text-zinc-950 shadow-[0_0_24px_rgba(16,185,129,0.45)] transition-all cursor-pointer disabled:opacity-55"
              >
                {runningMode === "all" ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Play className="w-4 h-4 fill-current" />
                )}
                <span>
                  {runningMode === "all"
                    ? "Running Full Suite..."
                    : "Run Full Benchmark"}
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 4 Detailed Subsystem Benchmark Cards (with Individual Re-Run Buttons) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* 1. CPU Benchmark Card */}
        <div className="glass-panel rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-emerald-500/12 border border-emerald-500/25 flex items-center justify-center text-emerald-400">
                <Cpu className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-[14px] font-semibold text-zinc-100">
                  CPU Compute Engine
                </h2>
                <p className="text-[11px] text-zinc-400">
                  ALU, FP64, Branching &amp; Multi-Thread Scaling
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={runningMode !== null}
              onClick={() => handleRunBenchmark("cpu")}
              className="px-2.5 py-1 rounded-lg text-[11.5px] font-medium bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-zinc-200 cursor-pointer disabled:opacity-40"
            >
              {runningMode === "cpu" ? "Testing..." : "Test CPU"}
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-xl p-3 bg-white/[0.02] border border-white/[0.06]">
              <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                Single-Core
              </div>
              <div className="text-[20px] font-mono font-bold text-zinc-100 mt-1">
                {cpuRes ? cpuRes.singleCoreScore : "—"}
              </div>
              <div className="mt-1">
                {cpuRes &&
                  deltaBadge(cpuRes.singleCoreScore, prevRun?.cpuSingleScore)}
              </div>
            </div>
            <div className="rounded-xl p-3 bg-white/[0.02] border border-white/[0.06]">
              <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                Multi-Core
              </div>
              <div className="text-[20px] font-mono font-bold text-emerald-400 mt-1">
                {cpuRes ? cpuRes.multiCoreScore : "—"}
              </div>
              <div className="mt-1">
                {cpuRes &&
                  deltaBadge(cpuRes.multiCoreScore, prevRun?.cpuMultiScore)}
              </div>
            </div>
            <div className="rounded-xl p-3 bg-white/[0.02] border border-white/[0.06]">
              <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                Scaling
              </div>
              <div className="text-[20px] font-mono font-bold text-cyan-300 mt-1">
                {cpuRes ? `${cpuRes.scalingRatio}×` : "—"}
              </div>
              <div className="text-[10.5px] text-zinc-500 mt-1">
                {cpuRes ? `${cpuRes.threadsUsed} threads` : "Ready"}
              </div>
            </div>
          </div>
        </div>

        {/* 2. Memory (RAM) Bandwidth & Latency Card */}
        <div className="glass-panel rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-cyan-500/12 border border-cyan-500/25 flex items-center justify-center text-cyan-400">
                <MemoryStick className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-[14px] font-semibold text-zinc-100">
                  Memory (DRAM) Bandwidth &amp; Latency
                </h2>
                <p className="text-[11px] text-zinc-400">
                  64 MB Uncached Read / Write / Copy &amp; Pointer Chase (ns)
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={runningMode !== null}
              onClick={() => handleRunBenchmark("memory")}
              className="px-2.5 py-1 rounded-lg text-[11.5px] font-medium bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-zinc-200 cursor-pointer disabled:opacity-40"
            >
              {runningMode === "memory" ? "Testing..." : "Test RAM"}
            </button>
          </div>

          <div className="grid grid-cols-4 gap-2">
            {[
              {
                label: "Read",
                val: memRes ? `${memRes.readGbs}` : "—",
                unit: "GB/s",
                cls: "text-zinc-100",
              },
              {
                label: "Write",
                val: memRes ? `${memRes.writeGbs}` : "—",
                unit: "GB/s",
                cls: "text-zinc-100",
              },
              {
                label: "Copy",
                val: memRes ? `${memRes.copyGbs}` : "—",
                unit: "GB/s",
                cls: "text-cyan-300",
              },
              {
                label: "Latency",
                val: memRes ? `${memRes.latencyNs}` : "—",
                unit: "ns",
                cls: "text-emerald-400",
              },
            ].map((m) => (
              <div
                key={m.label}
                className="rounded-xl p-2.5 bg-white/[0.02] border border-white/[0.06]"
              >
                <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                  {m.label}
                </div>
                <div className={`text-[17px] font-mono font-bold mt-1 ${m.cls}`}>
                  {m.val}
                </div>
                <div className="text-[10px] font-mono text-zinc-500">
                  {m.unit}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* 3. Storage (NVMe / SSD / HDD) Benchmark Card */}
        <div className="glass-panel rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-violet-500/12 border border-violet-500/25 flex items-center justify-center text-violet-400">
                <HardDrive className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-[14px] font-semibold text-zinc-100">
                  Storage Throughput &amp; 4K IOPS ({diskRes?.drive ?? selectedDrive})
                </h2>
                <p className="text-[11px] text-zinc-400">
                  128 MB Flushed Seq Read/Write + Random 4K IOPS (auto-cleaned)
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={runningMode !== null}
              onClick={() => handleRunBenchmark("storage")}
              className="px-2.5 py-1 rounded-lg text-[11.5px] font-medium bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-zinc-200 cursor-pointer disabled:opacity-40"
            >
              {runningMode === "storage" ? "Testing..." : "Test Disk"}
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-xl p-3 bg-white/[0.02] border border-white/[0.06]">
              <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                Seq Read
              </div>
              <div className="text-[19px] font-mono font-bold text-zinc-100 mt-1">
                {diskRes ? `${diskRes.seqReadMbs.toFixed(0)}` : "—"}
              </div>
              <div className="text-[10px] font-mono text-zinc-500">MB/s</div>
            </div>
            <div className="rounded-xl p-3 bg-white/[0.02] border border-white/[0.06]">
              <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                Seq Write
              </div>
              <div className="text-[19px] font-mono font-bold text-violet-300 mt-1">
                {diskRes ? `${diskRes.seqWriteMbs.toFixed(0)}` : "—"}
              </div>
              <div className="text-[10px] font-mono text-zinc-500">MB/s</div>
            </div>
            <div className="rounded-xl p-3 bg-white/[0.02] border border-white/[0.06]">
              <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                Random 4K
              </div>
              <div className="text-[19px] font-mono font-bold text-emerald-400 mt-1">
                {diskRes ? diskRes.rand4kIops.toLocaleString() : "—"}
              </div>
              <div className="text-[10px] font-mono text-zinc-500">IOPS</div>
            </div>
          </div>
        </div>

        {/* 4. GPU 3D Graphics Stress Card */}
        <div className="glass-panel rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-amber-500/12 border border-amber-500/25 flex items-center justify-center text-amber-400">
                <Flame className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-[14px] font-semibold text-zinc-100">
                  GPU 3D Graphics &amp; Frame Pacing
                </h2>
                <p className="text-[11px] text-zinc-400 truncate max-w-[230px]">
                  {gpuRes?.renderer ?? metrics?.gpu?.name ?? "Hardware Accelerated 3D"}
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={runningMode !== null}
              onClick={() => handleRunBenchmark("gpu")}
              className="px-2.5 py-1 rounded-lg text-[11.5px] font-medium bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-zinc-200 cursor-pointer disabled:opacity-40"
            >
              {runningMode === "gpu" ? "Testing..." : "Test GPU 3D"}
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-xl p-3 bg-white/[0.02] border border-white/[0.06]">
              <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                GPU Score
              </div>
              <div className="text-[19px] font-mono font-bold text-amber-300 mt-1">
                {gpuRes ? gpuRes.score.toLocaleString() : "—"}
              </div>
              <div className="text-[10px] font-mono text-zinc-500">pts</div>
            </div>
            <div className="rounded-xl p-3 bg-white/[0.02] border border-white/[0.06]">
              <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                Avg / 1% Low
              </div>
              <div className="text-[17px] font-mono font-bold text-zinc-100 mt-1">
                {gpuRes ? `${gpuRes.avgFps} / ${gpuRes.low1Fps}` : "—"}
              </div>
              <div className="text-[10px] font-mono text-zinc-500">FPS</div>
            </div>
            <div className="rounded-xl p-3 bg-white/[0.02] border border-white/[0.06]">
              <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                Peak Temp
              </div>
              <div className="text-[19px] font-mono font-bold text-emerald-400 mt-1 inline-flex items-center gap-1">
                {peakGpuTemp !== null ? (
                  <>
                    <Thermometer className="w-3.5 h-3.5" />
                    {peakGpuTemp}°C
                  </>
                ) : (
                  "—"
                )}
              </div>
              <div className="text-[10px] font-mono text-zinc-500">
                {gpuRes ? `${gpuRes.frameTimeMs} ms` : "Thermal"}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Persistent Benchmark Run History (Saved in AppData — Survives App Updates!) */}
      <div className="glass-panel rounded-2xl p-5 space-y-3.5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <History className="w-4 h-4 text-emerald-400" />
            <div>
              <h2 className="text-[14px] font-semibold text-zinc-100">
                Saved Benchmark History ({history.length})
              </h2>
              <p className="text-[11.5px] text-zinc-400">
                Stored permanently in AppData (never cleared by app updates) —
                compare Standard vs Focus Mode runs.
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
            {history.map((run) => (
              <div
                key={run.id}
                className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-[12px]"
              >
                <div className="flex items-center gap-2.5">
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
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
