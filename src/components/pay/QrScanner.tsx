"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";

type Detector = { detect: (src: CanvasImageSource) => Promise<{ rawValue: string }[]> };

/**
 * Reads QR codes with the back camera. Uses the browser's built-in
 * BarcodeDetector (Chrome on Android) when there is one, otherwise jsQR (free,
 * runs in the page). Frames never leave the phone.
 */
export function QrScanner({ onResult, onError }: { onResult: (text: string) => void; onError?: (msg: string) => void }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [ready, setReady] = useState(false);
  const doneRef = useRef(false);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout>;
    let cancelled = false;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });

    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        if (cancelled) return;
        const video = videoRef.current!;
        video.srcObject = stream;
        await video.play();
        setReady(true);

        let detector: Detector | null = null;
        const BD = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => Detector }).BarcodeDetector;
        if (BD) {
          try {
            detector = new BD({ formats: ["qr_code"] });
          } catch {
            detector = null;
          }
        }
        const jsQR = detector ? null : (await import("jsqr")).default;

        const tick = async () => {
          if (cancelled || doneRef.current) return;
          if (video.readyState >= 2) {
            let text: string | null = null;
            if (detector) {
              const codes = await detector.detect(video).catch(() => []);
              text = codes[0]?.rawValue ?? null;
            } else if (jsQR && ctx) {
              const w = 640;
              const h = Math.round((video.videoHeight / video.videoWidth) * w) || 480;
              canvas.width = w;
              canvas.height = h;
              ctx.drawImage(video, 0, 0, w, h);
              const img = ctx.getImageData(0, 0, w, h);
              text = jsQR(img.data, w, h, { inversionAttempts: "dontInvert" })?.data ?? null;
            }
            if (text) {
              doneRef.current = true;
              navigator.vibrate?.(40);
              onResult(text);
              return;
            }
          }
          timer = setTimeout(tick, 180);
        };
        void tick();
      } catch (e) {
        const n = (e as DOMException).name;
        onError?.(
          n === "NotAllowedError"
            ? "Camera permission was blocked. Allow it in your browser settings, or scan the till's QR with your phone's normal camera app."
            : "Couldn't open the camera.",
        );
      }
    })();

    return () => {
      cancelled = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="relative mx-auto aspect-square w-full max-w-[320px] overflow-hidden rounded-3xl bg-navy-950">
      <video ref={videoRef} className="h-full w-full object-cover" playsInline muted />
      {/* viewfinder corners */}
      <div className="pointer-events-none absolute inset-8">
        {["left-0 top-0 border-l-4 border-t-4 rounded-tl-xl", "right-0 top-0 border-r-4 border-t-4 rounded-tr-xl", "left-0 bottom-0 border-l-4 border-b-4 rounded-bl-xl", "right-0 bottom-0 border-r-4 border-b-4 rounded-br-xl"].map((c) => (
          <span key={c} className={`absolute h-10 w-10 border-lagoon-400 ${c}`} />
        ))}
        <span className="absolute inset-x-0 top-1/2 h-0.5 animate-pulse bg-lagoon-400/70" />
      </div>
      {!ready && (
        <div className="absolute inset-0 grid place-items-center text-white">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      )}
    </div>
  );
}

/** Pulls the payment request out of whatever the QR contained (our pay link, or the bare token). */
export function extractPosToken(text: string): string | null {
  const t = text.trim();
  try {
    const u = new URL(t);
    const r = u.searchParams.get("r");
    if (r) return r;
  } catch {
    /* not a URL */
  }
  return /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(t) ? t : null;
}
