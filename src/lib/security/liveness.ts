// Shared between client and server: the liveness challenge vocabulary.

export type FaceStep = "BLINK" | "TURN_LEFT" | "TURN_RIGHT" | "SMILE" | "OPEN_MOUTH";
export type EyeStep = "BLINK_TWICE" | "LOOK_LEFT" | "LOOK_RIGHT" | "LOOK_CENTER";
export type LivenessStep = FaceStep | EyeStep;
export type LivenessKind = "face" | "eye";

export type LivenessChallenge = {
  token: string;
  kind: LivenessKind;
  steps: LivenessStep[];
  expiresInSec: number;
};

export type LivenessEvent = { step: LivenessStep; at: number };

export type LivenessResult = {
  token: string;
  events: LivenessEvent[];
  /** Frames where exactly one face was visible / total frames processed. */
  faceFrames: number;
  totalFrames: number;
};

export const STEP_COPY: Record<LivenessStep, { title: string; hint: string }> = {
  BLINK: { title: "Blink", hint: "Blink both eyes once" },
  TURN_LEFT: { title: "Turn left", hint: "Slowly turn your head to your left" },
  TURN_RIGHT: { title: "Turn right", hint: "Slowly turn your head to your right" },
  SMILE: { title: "Smile", hint: "Give us a big smile" },
  OPEN_MOUTH: { title: "Open your mouth", hint: "Open wide, like saying \"aah\", and hold for a second" },
  BLINK_TWICE: { title: "Blink twice", hint: "Blink both eyes two times" },
  LOOK_LEFT: { title: "Eyes left", hint: "Move only your eyes to the dot. Keep your head still" },
  LOOK_RIGHT: { title: "Eyes right", hint: "Move only your eyes to the dot. Keep your head still" },
  LOOK_CENTER: { title: "Eyes centre", hint: "Bring your eyes back to the middle dot" },
};
