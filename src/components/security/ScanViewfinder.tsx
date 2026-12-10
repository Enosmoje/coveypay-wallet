"use client";

import type { RefObject } from "react";
import { cn } from "@/lib/cn";

/**
 * Circular, mirrored camera view with a progress ring. Shared by the face
 * and eye scanners. The overlay canvas is drawn by the parent.
 */
export function ScanViewfinder({
  videoRef,
  canvasRef,
  progress,
  tone,
  children,
}: {
  videoRef: RefObject<HTMLVideoElement | null>;
  canvasRef?: RefObject<HTMLCanvasElement | null>;
  progress: number; // 0..1
  tone: "idle" | "active" | "warn" | "success" | "fail";
  children?: React.ReactNode;
}) {
  const R = 47;
  const C = 2 * Math.PI * R;
  const color = {
    idle: "stroke-slate-300",
    active: "stroke-emerald-500",
    warn: "stroke-amber-500",
    success: "stroke-emerald-500",
    fail: "stroke-rose-500",
  }[tone];

  return (
    <div className="relative mx-auto aspect-square w-full max-w-[320px]">
      <div className="absolute inset-[6%] overflow-hidden rounded-full bg-slate-900">
        <video
          ref={videoRef}
          className="h-full w-full -scale-x-100 object-cover"
          playsInline
          muted
          aria-label="Camera preview"
        />
        {canvasRef && (
          <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 h-full w-full -scale-x-100" />
        )}
        {children}
      </div>
      <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full -rotate-90" aria-hidden>
        <circle cx="50" cy="50" r={R} fill="none" strokeWidth="2.5" className="stroke-slate-200" />
        <circle
          cx="50"
          cy="50"
          r={R}
          fill="none"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeDasharray={C}
          strokeDashoffset={C * (1 - Math.max(0, Math.min(1, progress)))}
          className={cn("transition-[stroke-dashoffset] duration-300", color)}
        />
      </svg>
    </div>
  );
}

/** Draws the video frame region as the canvas sees it (object-cover maths). */
export function coverTransform(video: HTMLVideoElement, canvas: HTMLCanvasElement) {
  const vw = video.videoWidth || 640;
  const vh = video.videoHeight || 480;
  const cw = canvas.clientWidth;
  const ch = canvas.clientHeight;
  const dpr = window.devicePixelRatio || 1;
  if (canvas.width !== Math.round(cw * dpr)) {
    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);
  }
  const scale = Math.max(cw / vw, ch / vh);
  const dx = (cw - vw * scale) / 2;
  const dy = (ch - vh * scale) / 2;
  /** normalised landmark -> canvas CSS px */
  const map = (x: number, y: number) => ({ x: x * vw * scale + dx, y: y * vh * scale + dy });
  return { map, scale: scale * vw, dpr, cw, ch };
}
