import { NextResponse } from "next/server";
import { APP_UNLOCK_MS, getOrCreateUser, getPasskeys, getSecurityState, isFresh, STEP_UP_WINDOW_MS } from "@/lib/security/session";
import { currentAccount } from "@/lib/supabase/server";
import { loadState } from "@/lib/wallet/store";
import { lockStatus } from "@/lib/security/lock";
import { pinIsSet } from "@/lib/safety/pin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const [user, passkeys, sec, account, state] = await Promise.all([
    getOrCreateUser(),
    getPasskeys(),
    getSecurityState(),
    currentAccount(),
    loadState(),
  ]);
  const lock = await lockStatus(state);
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
    // Accounts (and any wallet with an app PIN) are locked until a scan passes, then the PIN if one is set.
    unlocked: !lock.locked,
    needPin: lock.needPin,
    pinSet: pinIsSet(state),
    unlockWindowMin: APP_UNLOCK_MS / 60000,
  });
}
