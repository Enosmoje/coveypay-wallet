"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Play, ShieldAlert } from "lucide-react";
import { useFaceTracking } from "@/lib/vision/useFaceTracking";
import type { FaceSignals } from "@/lib/vision/signals";

const SCAN_MS = 4500;

/**
 * INVESTOR-DEMO ONLY. Zooms the real camera onto the user's real iris (found
 * by MediaPipe) and plays a scan animation. A webcam cannot capture iris
 * texture well enough for identification, so nothing here is used to verify
 * identity and nothing is stored or sent anywhere.
 */
export function IrisScanDemo() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const startRef = useRef(0);
  const doneRef = useRef(false);
  const lostRef = useRef(0);
  const [status, setStatus] = useState<"idle" | "scanning" | "done">("idle");
  const [pct, setPct] = useState(0);
  const [code, setCode] = useState<number[]>([]);

  const onFrame = useCallback((s: FaceSignals, video: HTMLVideoElement) => {
    const canvas = canvasRef.current;
    if (!canvas || doneRef.current) return;
    const iris = s.irises[0];
    if (!iris || s.blink > 0.5) {
      lostRef.current++;
      return;
    }
    const t = performance.now() - startRef.current;
    const p = Math.min(1, t / SCAN_MS);
    setPct(Math.round(p * 100));
    drawIris(canvas, video, iris, t, p);
    if (p >= 1) {
      doneRef.current = true;
      setCode(Array.from(crypto.getRandomValues(new Uint8Array(64)), (b) => b / 255));
      setStatus("done");
    }
  }, []);

  const tracking = useFaceTracking(onFrame);

  const begin = async () => {
    doneRef.current = false;
    lostRef.current = 0;
    setPct(0);
    setCode([]);
    setStatus("scanning");
    startRef.current = performance.now();
    const err = await tracking.start();
    if (err) setStatus("idle");
    startRef.current = performance.now();
  };

  const { stop } = tracking;
  useEffect(() => {
    if (status === "done") stop();
  }, [status, stop]);

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
        <p>
          <strong>Simulated iris scan for demos.</strong> It locks onto your real iris on camera, but phone and laptop
          cameras can&apos;t capture iris patterns well enough to identify anyone. Nothing is stored or used for sign-in.
        </p>
      </div>

      <div className="relative mx-auto aspect-square w-full max-w-[280px] overflow-hidden rounded-full bg-slate-950 ring-4 ring-slate-800">
        <video ref={tracking.videoRef} className="hidden" playsInline muted />
        <canvas ref={canvasRef} className="h-full w-full -scale-x-100" />
        {status === "idle" && (
          <div className="absolute inset-0 grid place-items-center text-sm text-slate-400">Iris scanner ready</div>
        )}
        {status === "scanning" && tracking.state === "loading" && (
          <div className="absolute inset-0 grid place-items-center text-white">
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
        )}
        {status === "scanning" && tracking.state === "running" && (
          <div className="absolute bottom-6 left-1/2 -translate-x-1/2 rounded-full bg-black/60 px-3 py-1 font-mono text-xs text-emerald-300">
            {pct}%
          </div>
        )}
      </div>

      {status === "done" && (
        <div className="space-y-2 text-center">
          <p className="font-semibold text-emerald-700">Iris captured (simulated)</p>
          <div className="mx-auto flex h-8 max-w-[280px] overflow-hidden rounded bg-slate-900 p-1" aria-label="Demo iris code">
            {code.map((v, i) => (
              <span key={i} className="h-full flex-1" style={{ background: v > 0.5 ? "#34d399" : "transparent" }} />
            ))}
          </div>
          <p className="text-[11px] uppercase tracking-wide text-slate-400">Demo pattern · random · not biometric data</p>
        </div>
      )}

      {tracking.error && <p className="text-center text-sm text-rose-600">{tracking.error}</p>}

      {status !== "scanning" && (
        <button
          onClick={begin}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-300 px-4 py-3 font-medium text-slate-800 hover:bg-slate-50"
        >
          <Play className="h-4 w-4" /> {status === "done" ? "Replay iris demo" : "Run iris scan demo"}
        </button>
      )}
    </div>
  );
}

function drawIris(
  canvas: HTMLCanvasElement,
  video: HTMLVideoElement,
  iris: { x: number; y: number; r: number },
  t: number,
  p: number,
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const dpr = window.devicePixelRatio || 1;
  const size = canvas.clientWidth;
  if (canvas.width !== Math.round(size * dpr)) {
    canvas.width = canvas.height = Math.round(size * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const vw = video.videoWidth, vh = video.videoHeight;
  const rPx = Math.max(6, iris.r * vw);
  const half = rPx * 2.6; // crop: iris plus surrounding eye
  const sx = iris.x * vw - half, sy = iris.y * vh - half;
  ctx.filter = "contrast(1.25) saturate(1.2)";
  ctx.drawImage(video, sx, sy, half * 2, half * 2, 0, 0, size, size);
  ctx.filter = "none";

  const c = size / 2;
  const ir = (rPx / half) * c; // iris radius on canvas

  // tint + vignette
  const g = ctx.createRadialGradient(c, c, ir * 0.9, c, c, c);
  g.addColorStop(0, "rgba(2,6,23,0)");
  g.addColorStop(1, "rgba(2,6,23,0.85)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = "rgba(52,211,153,0.9)";
  ctx.lineWidth = 1.5;
  // iris + pupil rings
  ctx.beginPath();
  ctx.arc(c, c, ir, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([4, 6]);
  ctx.beginPath();
  ctx.arc(c, c, ir * 0.42, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // rotating segmented outer ring
  const rot = t / 900;
  for (let i = 0; i < 24; i++) {
    const a = rot + (i / 24) * Math.PI * 2;
    ctx.globalAlpha = i / 24 < p ? 0.95 : 0.25;
    ctx.beginPath();
    ctx.arc(c, c, ir * 1.35, a, a + 0.18);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // radial sampling lines (the "unwrapping" look)
  ctx.strokeStyle = "rgba(52,211,153,0.35)";
  const n = Math.floor(36 * p);
  for (let i = 0; i < n; i++) {
    const a = (i / 36) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * ir * 0.45, c + Math.sin(a) * ir * 0.45);
    ctx.lineTo(c + Math.cos(a) * ir, c + Math.sin(a) * ir);
    ctx.stroke();
  }

  // sweeping scan line
  const y = ((t / 1200) % 1) * size;
  const lg = ctx.createLinearGradient(0, y - 20, 0, y);
  lg.addColorStop(0, "rgba(52,211,153,0)");
  lg.addColorStop(1, "rgba(52,211,153,0.5)");
  ctx.fillStyle = lg;
  ctx.fillRect(0, y - 20, size, 20);
}
