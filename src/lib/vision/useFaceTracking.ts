"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { loadFaceLandmarker } from "./faceLandmarker";
import { readSignals, type FaceSignals } from "./signals";

export type CameraState = "idle" | "loading" | "running" | "denied" | "error";

/**
 * Opens the front camera, runs the face model on every frame and calls
 * `onFrame` with the signals. Stops the camera on unmount or `stop()`.
 */
export function useFaceTracking(onFrame: (s: FaceSignals, video: HTMLVideoElement) => void) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number>(0);
  const onFrameRef = useRef(onFrame);
  const [state, setState] = useState<CameraState>("idle");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    onFrameRef.current = onFrame;
  }, [onFrame]);

  const stop = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setState((s) => (s === "running" || s === "loading" ? "idle" : s));
  }, []);

  /** Resolves to null on success, or an error message. */
  const start = useCallback(async (): Promise<string | null> => {
    setError(null);
    setState("loading");
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("This browser can't open the camera. Use Chrome or Safari over HTTPS.");
      }
      const [landmarker, stream] = await Promise.all([
        loadFaceLandmarker(),
        navigator.mediaDevices.getUserMedia({
          video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        }),
      ]);
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) throw new Error("Video element missing");
      video.srcObject = stream;
      video.muted = true;
      video.playsInline = true;
      await video.play();
      setState("running");

      let lastTime = -1;
      const loop = () => {
        if (!streamRef.current) return;
        if (video.readyState >= 2 && video.currentTime !== lastTime) {
          lastTime = video.currentTime;
          const res = landmarker.detectForVideo(video, performance.now());
          onFrameRef.current(readSignals(res), video);
        }
        rafRef.current = requestAnimationFrame(loop);
      };
      rafRef.current = requestAnimationFrame(loop);
      return null;
    } catch (e) {
      stop();
      const err = e as DOMException;
      if (err?.name === "NotAllowedError" || err?.name === "SecurityError") {
        setState("denied");
        const m = "Camera permission was blocked. Allow camera access in your browser settings and try again.";
        setError(m);
        return m;
      }
      setState("error");
      const m =
        err?.message === "Failed to fetch"
          ? "Couldn't download the face model. Check your internet connection and try again."
          : err?.message || "Could not start the scanner.";
      setError(m);
      return m;
    }
  }, [stop]);

  useEffect(() => stop, [stop]);

  return { videoRef, state, error, start, stop };
}
