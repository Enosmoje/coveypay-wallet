import { NextResponse } from "next/server";
import { APP_UNLOCK_MS, getOrCreateUser, getPasskeys, getSecurityState, isFresh, isUnlocked, STEP_UP_WINDOW_MS } from "@/lib/security/session";
import { currentAccount } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const [user, passkeys, sec, account, unlocked] = await Promise.all([
    getOrCreateUser(),
    getPasskeys(),
    getSecurityState(),
    currentAccount(),
    isUnlocked(),
  ]);
  return NextResponse.json({
    user: { name: user.name },
    passkeys: passkeys.map((p) => ({ label: p.label, createdAt: p.createdAt, backedUp: p.backedUp })),
    factors: {
      passkey: { lastAt: sec.passkeyAt ?? null, fresh: isFresh(sec.passkeyAt) },
      face: { lastAt: sec.faceAt ?? null, fresh: isFresh(sec.faceAt) },
      eye: { lastAt: sec.eyeAt ?? null, fresh: isFresh(sec.eyeAt) },
    },
    stepUpWindowMin: STEP_UP_WINDOW_MS / 60000,
    mode: account ? "account" : "demo",
    email: account?.email ?? null,
    // Demo wallets are never locked; accounts are until a scan passes.
    unlocked: account ? unlocked : true,
    unlockWindowMin: APP_UNLOCK_MS / 60000,
  });
}
