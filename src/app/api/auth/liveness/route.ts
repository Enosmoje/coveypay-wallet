import { NextRequest, NextResponse } from "next/server";
import { randomInt } from "node:crypto";
import { randomId, sign, verify } from "@/lib/security/signed";
import { getOrCreateUser, markVerified } from "@/lib/security/session";
import type {
  EyeStep,
  FaceStep,
  LivenessChallenge,
  LivenessKind,
  LivenessResult,
  LivenessStep,
} from "@/lib/security/liveness";

export const runtime = "nodejs";

/**
 * Server-issued, randomised liveness challenges. The server picks the moves
 * (so a pre-recorded video can't know them), signs them with the user's ID
 * and a short expiry, then checks the order and timing of what came back.
 *
 *   POST /api/auth/liveness { op: "challenge", kind: "face" | "eye" }
 *   POST /api/auth/liveness { op: "verify", result: LivenessResult }
 */

const TTL_SEC = 120;
const MIN_GAP_MS = 250; // faster than this between moves is not human
const MIN_FACE_RATIO = 0.8; // a face must be on camera for most of the scan
const usedTokens = new Map<string, number>(); // best-effort replay guard per server instance

type TokenPayload = { jti: string; uid: string; kind: LivenessKind; steps: LivenessStep[]; iat: number };

function shuffle<T>(a: T[]): T[] {
  const arr = [...a];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function pickFaceSteps(): FaceStep[] {
  const turn: FaceStep = randomInt(2) ? "TURN_LEFT" : "TURN_RIGHT";
  const others = shuffle<FaceStep>(["BLINK", "SMILE", "OPEN_MOUTH", turn === "TURN_LEFT" ? "TURN_RIGHT" : "TURN_LEFT"]);
  return shuffle([turn, ...others.slice(0, 2)]);
}

function pickEyeSteps(): EyeStep[] {
  const looks: EyeStep[] = [];
  let side: EyeStep = randomInt(2) ? "LOOK_LEFT" : "LOOK_RIGHT";
  for (let i = 0; i < 3; i++) {
    looks.push(side, "LOOK_CENTER");
    side = randomInt(2) ? "LOOK_LEFT" : "LOOK_RIGHT";
  }
  return ["BLINK_TWICE", ...looks.slice(0, 4)];
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const user = await getOrCreateUser();

  if (body.op === "challenge") {
    const kind: LivenessKind = body.kind === "eye" ? "eye" : "face";
    const steps = kind === "face" ? pickFaceSteps() : pickEyeSteps();
    const payload: TokenPayload = { jti: randomId(12), uid: user.id, kind, steps, iat: Date.now() };
    const challenge: LivenessChallenge = { token: sign(payload, TTL_SEC), kind, steps, expiresInSec: TTL_SEC };
    return NextResponse.json(challenge);
  }

  if (body.op === "verify") {
    const result = body.result as LivenessResult | undefined;
    const t = verify<TokenPayload>(result?.token);
    const reasons: string[] = [];

    if (!result || !t) return NextResponse.json({ passed: false, reasons: ["Challenge expired. Start again."] }, { status: 400 });
    if (t.uid !== user.id) reasons.push("Challenge belongs to a different session.");

    purgeUsed();
    if (usedTokens.has(t.jti)) reasons.push("This challenge was already used.");
    usedTokens.set(t.jti, Date.now());

    const events = Array.isArray(result.events) ? result.events : [];
    if (events.length !== t.steps.length) {
      reasons.push(`Expected ${t.steps.length} moves, got ${events.length}.`);
    } else {
      let last = 0;
      t.steps.forEach((step, i) => {
        const ev = events[i];
        if (ev.step !== step) reasons.push(`Move ${i + 1} should have been ${step}.`);
        if (typeof ev.at !== "number" || ev.at < last + (i === 0 ? 0 : MIN_GAP_MS)) {
          reasons.push(`Move ${i + 1} came too fast to be a live person.`);
        }
        last = ev.at;
      });
      const elapsedSinceIssue = Date.now() - t.iat;
      if (last > elapsedSinceIssue + 1000) reasons.push("Timings don't line up with the challenge.");
    }

    const ratio = result.totalFrames > 0 ? result.faceFrames / result.totalFrames : 0;
    if (result.totalFrames < 20) reasons.push("Too few camera frames analysed.");
    if (ratio < MIN_FACE_RATIO) reasons.push("Face left the frame (or a second face appeared) too often.");

    const passed = reasons.length === 0;
    if (passed) await markVerified(t.kind === "face" ? "faceAt" : "eyeAt");
    return NextResponse.json({ passed, reasons, faceRatio: Math.round(ratio * 100) / 100 });
  }

  return NextResponse.json({ error: "op must be 'challenge' or 'verify'" }, { status: 400 });
}

function purgeUsed() {
  const cutoff = Date.now() - TTL_SEC * 1000 * 2;
  for (const [k, v] of usedTokens) if (v < cutoff) usedTokens.delete(k);
}
