"use client";

import type { FaceLandmarker } from "@mediapipe/tasks-vision";

/**
 * Lazily loads Google's MediaPipe Face Landmarker (free, Apache-2.0). It runs
 * 100% in the browser on the GPU/CPU: video frames never leave the device.
 *
 * - WASM runtime: self-hosted from /public/mediapipe/wasm (copied on npm install)
 * - Model (~3.6 MB): self-hosted at /mediapipe/face_landmarker.task if present,
 *   otherwise Google's free public model bucket.
 */

const GOOGLE_MODEL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";
const LOCAL_MODEL = "/mediapipe/face_landmarker.task";

let instance: Promise<FaceLandmarker> | null = null;

async function modelUrl(): Promise<string> {
  try {
    const head = await fetch(LOCAL_MODEL, { method: "HEAD" });
    if (head.ok) return LOCAL_MODEL;
  } catch {
    /* fall through */
  }
  return GOOGLE_MODEL;
}

export function loadFaceLandmarker(): Promise<FaceLandmarker> {
  if (instance) return instance;
  instance = (async () => {
    const { FaceLandmarker, FilesetResolver } = await import("@mediapipe/tasks-vision");
    const fileset = await FilesetResolver.forVisionTasks("/mediapipe/wasm");
    const modelAssetPath = await modelUrl();
    const make = (delegate: "GPU" | "CPU") =>
      FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath, delegate },
        runningMode: "VIDEO",
        numFaces: 2, // detect 2 so we can reject "someone else in frame"
        outputFaceBlendshapes: true,
        outputFacialTransformationMatrixes: false,
      });
    try {
      return await make("GPU");
    } catch {
      return await make("CPU"); // older phones without WebGL2
    }
  })();
  instance.catch(() => (instance = null));
  return instance;
}
