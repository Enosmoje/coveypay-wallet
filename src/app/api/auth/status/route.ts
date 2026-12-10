import { NextResponse } from "next/server";
import { getOrCreateUser, getPasskeys, getSecurityState, isFresh, STEP_UP_WINDOW_MS } from "@/lib/security/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const [user, passkeys, sec] = await Promise.all([getOrCreateUser(), getPasskeys(), getSecurityState()]);
  return NextResponse.json({
    user: { name: user.name },
    passkeys: passkeys.map((p) => ({ label: p.label, createdAt: p.createdAt, backedUp: p.backedUp })),
    factors: {
      passkey: { lastAt: sec.passkeyAt ?? null, fresh: isFresh(sec.passkeyAt) },
      face: { lastAt: sec.faceAt ?? null, fresh: isFresh(sec.faceAt) },
      eye: { lastAt: sec.eyeAt ?? null, fresh: isFresh(sec.eyeAt) },
    },
    stepUpWindowMin: STEP_UP_WINDOW_MS / 60000,
  });
}
