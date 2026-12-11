import "server-only";
import { NextResponse } from "next/server";
import { APP_UNLOCK_MS, getSecurityState } from "./session";
import { currentAccount } from "@/lib/supabase/server";
import { pinIsSet } from "@/lib/safety/pin";
import type { WalletState } from "@/lib/wallet/types";

/**
 * Who has to unlock, and how:
 *  - signed-in accounts, and any wallet with an app PIN, are locked until a
 *    fingerprint / face / eye check passes;
 *  - with an app PIN set, the PIN is asked straight after that check.
 */
export async function lockStatus(state: WalletState): Promise<{ locked: boolean; needPin: boolean }> {
  const pin = pinIsSet(state);
  const account = await currentAccount();
  if (!account && !pin) return { locked: false, needPin: false };
  const s = await getSecurityState();
  const now = Date.now();
  const bio = Math.max(s.passkeyAt ?? 0, s.faceAt ?? 0, s.eyeAt ?? 0);
  if (!bio || now - bio >= APP_UNLOCK_MS) return { locked: true, needPin: false };
  if (pin && !(s.pinAt && now - s.pinAt < APP_UNLOCK_MS)) return { locked: true, needPin: true };
  return { locked: false, needPin: false };
}

export async function lockedResponse(state: WalletState) {
  const l = await lockStatus(state);
  if (!l.locked) return null;
  return NextResponse.json(
    { locked: true, needPin: l.needPin, error: l.needPin ? "Enter your PIN to open your wallet." : "Verify it's you to open your wallet." },
    { status: 423 },
  );
}
