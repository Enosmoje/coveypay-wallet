"use client";

import type { FaceLandmarkerResult, NormalizedLandmark } from "@mediapipe/tasks-vision";
import type { LivenessStep } from "@/lib/security/liveness";

/**
 * Turns raw face landmarks into simple numbers we can reason about.
 * Sign convention for yaw and gaze: POSITIVE = towards the user's own LEFT.
 * (Camera frames are un-mirrored, so the user's left is the image's right.)
 */
export type FaceSignals = {
  faces: number;
  blink: number; // 0..1
  smile: number; // 0..1
  jawOpen: number; // 0..1 (model's own estimate; weak for many faces)
  mouthGap: number; // lip gap / mouth width, measured from landmarks (~0 closed, 0.4+ wide open)
  yaw: number; // ~ -1..1 head turn
  gaze: number; // ~ -1..1 iris position inside the eye
  faceWidth: number; // fraction of frame width
  centerX: number;
  centerY: number;
  landmarks: NormalizedLandmark[] | null;
  irises: { x: number; y: number; r: number }[];
};

const EMPTY: FaceSignals = {
  faces: 0, blink: 0, smile: 0, jawOpen: 0, mouthGap: 0, yaw: 0, gaze: 0,
  faceWidth: 0, centerX: 0.5, centerY: 0.5, landmarks: null, irises: [],
};

// MediaPipe 478-point mesh indices
const NOSE_TIP = 1;
const CHEEK_A = 234;
const CHEEK_B = 454;
const EYE_A = [33, 133] as const; // corners of one eye
const EYE_B = [362, 263] as const; // corners of the other eye
const IRIS_CENTERS = [468, 473] as const;
const LIP_INNER_TOP = 13;
const LIP_INNER_BOTTOM = 14;
const MOUTH_CORNERS = [78, 308] as const; // inner corners
const IRIS_RING_A = [469, 470, 471, 472];
const IRIS_RING_B = [474, 475, 476, 477];

export function readSignals(res: FaceLandmarkerResult): FaceSignals {
  const faces = res.faceLandmarks?.length ?? 0;
  if (faces === 0) return EMPTY;
  const lm = res.faceLandmarks[0];
  const bs = new Map((res.faceBlendshapes?.[0]?.categories ?? []).map((c) => [c.categoryName, c.score]));
  const g = (k: string) => bs.get(k) ?? 0;

  let minX = 1, maxX = 0, minY = 1, maxY = 0;
  for (const p of lm) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }

  // Head yaw from where the nose sits between the cheeks.
  const l = Math.min(lm[CHEEK_A].x, lm[CHEEK_B].x);
  const r = Math.max(lm[CHEEK_A].x, lm[CHEEK_B].x);
  const yaw = r - l > 0.01 ? ((lm[NOSE_TIP].x - l) / (r - l) - 0.5) * 2 : 0;

  // Gaze from where each iris sits between its eye corners (geometry only,
  // so it doesn't depend on blendshape left/right naming).
  const irisPts = lm.length >= 478 ? IRIS_CENTERS.map((i) => lm[i]) : [];
  const eyeGaze = (corners: readonly [number, number]) => {
    if (!irisPts.length) return null;
    const a = lm[corners[0]], b = lm[corners[1]];
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const iris = irisPts.reduce((best, p) =>
      Math.hypot(p.x - mid.x, p.y - mid.y) < Math.hypot(best.x - mid.x, best.y - mid.y) ? p : best);
    const lo = Math.min(a.x, b.x), hi = Math.max(a.x, b.x);
    return hi - lo > 0.005 ? ((iris.x - lo) / (hi - lo) - 0.5) * 2 : null;
  };
  const ga = eyeGaze(EYE_A), gb = eyeGaze(EYE_B);
  const gazeVals = [ga, gb].filter((v): v is number => v !== null);
  const gaze = gazeVals.length ? gazeVals.reduce((s, v) => s + v, 0) / gazeVals.length : 0;

  const irises =
    lm.length >= 478
      ? [IRIS_RING_A, IRIS_RING_B].map((ring, i) => {
          const c = lm[IRIS_CENTERS[i]];
          const rad = ring.reduce((s, j) => s + Math.hypot(lm[j].x - c.x, lm[j].y - c.y), 0) / ring.length;
          return { x: c.x, y: c.y, r: rad };
        })
      : [];

  // Lip gap relative to mouth width: works even when the jawOpen score stays low.
  const top = lm[LIP_INNER_TOP], bottom = lm[LIP_INNER_BOTTOM];
  const cA = lm[MOUTH_CORNERS[0]], cB = lm[MOUTH_CORNERS[1]];
  const width = Math.hypot(cA.x - cB.x, cA.y - cB.y);
  const mouthGap = width > 0.005 ? Math.hypot(top.x - bottom.x, top.y - bottom.y) / width : 0;

  return {
    faces,
    mouthGap,
    blink: (g("eyeBlinkLeft") + g("eyeBlinkRight")) / 2,
    smile: (g("mouthSmileLeft") + g("mouthSmileRight")) / 2,
    jawOpen: g("jawOpen"),
    yaw,
    gaze,
    faceWidth: maxX - minX,
    centerX: (minX + maxX) / 2,
    centerY: (minY + maxY) / 2,
    landmarks: lm,
    irises,
  };
}

/** Problems with framing that should pause the challenge. */
export function framingIssue(s: FaceSignals): string | null {
  if (s.faces === 0) return "No face found. Look at the camera.";
  if (s.faces > 1) return "Only one person in the frame, please.";
  if (s.faceWidth < 0.22) return "Move a little closer.";
  if (s.faceWidth > 0.85) return "Move back a little.";
  if (Math.abs(s.centerX - 0.5) > 0.22 || Math.abs(s.centerY - 0.5) > 0.25) return "Centre your face in the circle.";
  return null;
}

/**
 * Detects each requested move with hysteresis: the user must first be in a
 * neutral pose, then hold the move for a few frames. Baselines are learnt
 * from the first frames so different faces and camera angles still work.
 */
export class StepTracker {
  private baseYaw = 0;
  private baseGaze = 0;
  private calib: { yaw: number; gaze: number }[] = [];
  private armed = false; // saw a neutral pose since the last step
  private hold = 0;
  private blinkCount = 0;
  private eyesClosed = false;

  readonly HOLD_FRAMES = 3;

  get calibrated() {
    return this.calib.length >= 12;
  }

  /** Feed calibration frames while the user looks straight ahead. */
  calibrate(s: FaceSignals) {
    if (this.calibrated || s.blink > 0.4) return;
    this.calib.push({ yaw: s.yaw, gaze: s.gaze });
    if (this.calibrated) {
      this.baseYaw = median(this.calib.map((c) => c.yaw));
      this.baseGaze = median(this.calib.map((c) => c.gaze));
    }
  }

  reset() {
    this.armed = false;
    this.hold = 0;
    this.blinkCount = 0;
    this.eyesClosed = false;
  }

  /** Relative values, for the debug read-out. */
  rel(s: FaceSignals) {
    return { yaw: s.yaw - this.baseYaw, gaze: s.gaze - this.baseGaze };
  }

  /** Returns true on the frame the step is completed. */
  update(step: LivenessStep, s: FaceSignals): boolean {
    const { yaw, gaze } = this.rel(s);

    // Blinks are counted as closed->open transitions.
    if (step === "BLINK" || step === "BLINK_TWICE") {
      if (!this.eyesClosed && s.blink > 0.5) this.eyesClosed = true;
      else if (this.eyesClosed && s.blink < 0.25) {
        this.eyesClosed = false;
        this.blinkCount++;
      }
      return this.blinkCount >= (step === "BLINK" ? 1 : 2);
    }

    let neutral = false;
    let active = false;
    switch (step) {
      case "TURN_LEFT":
        neutral = Math.abs(yaw) < 0.15;
        active = yaw > 0.35;
        break;
      case "TURN_RIGHT":
        neutral = Math.abs(yaw) < 0.15;
        active = yaw < -0.35;
        break;
      case "SMILE":
        neutral = s.smile < 0.3;
        active = s.smile > 0.6;
        break;
      case "OPEN_MOUTH":
        // Either signal is enough: the model's jawOpen score OR the measured lip gap.
        neutral = s.jawOpen < 0.2 && s.mouthGap < 0.18;
        active = s.jawOpen > 0.3 || s.mouthGap > 0.32;
        break;
      case "LOOK_LEFT":
        neutral = gaze < 0.08;
        active = gaze > 0.2 && Math.abs(yaw) < 0.35;
        break;
      case "LOOK_RIGHT":
        neutral = gaze > -0.08;
        active = gaze < -0.2 && Math.abs(yaw) < 0.35;
        break;
      case "LOOK_CENTER":
        neutral = Math.abs(gaze) > 0.15;
        active = Math.abs(gaze) < 0.08 && Math.abs(yaw) < 0.35;
        break;
    }
    if (!this.armed) {
      if (neutral) this.armed = true;
      return false;
    }
    this.hold = active ? this.hold + 1 : 0;
    return this.hold >= this.HOLD_FRAMES;
  }
}

function median(xs: number[]) {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}
