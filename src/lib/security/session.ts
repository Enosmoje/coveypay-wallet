import "server-only";
import { cookies } from "next/headers";
import { randomId, sign, verify } from "./signed";
import { currentAccount } from "@/lib/supabase/server";

/**
 * Demo-mode session. Everything lives in signed, httpOnly cookies so the app
 * runs on free serverless hosting with zero setup. When Supabase is wired in
 * (Phase 4) the same shapes move into tables; see supabase/schema.sql.
 */

export type DemoUser = { id: string; name: string };

export type StoredPasskey = {
  id: string; // credential ID (base64url)
  publicKey: string; // COSE public key (base64url) - not secret, but signed so it can't be swapped
  counter: number;
  transports?: string[];
  deviceType: "singleDevice" | "multiDevice";
  backedUp: boolean;
  label: string;
  createdAt: number;
};

/** Timestamps (ms) of the last successful check of each factor. */
export type SecurityState = {
  passkeyAt?: number;
  faceAt?: number;
  eyeAt?: number;
};

const YEAR = 60 * 60 * 24 * 365;
/** How long a completed check counts as "fresh" for step-up auth. */
export const STEP_UP_WINDOW_MS = 15 * 60 * 1000;

const C = {
  user: "zw_user",
  passkeys: "zw_passkeys",
  challenge: "zw_chal",
  security: "zw_sec",
} as const;

const cookieOpts = (maxAge: number) => ({
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge,
});

export async function getOrCreateUser(): Promise<DemoUser> {
  // Signed-in Supabase account takes priority over the demo identity.
  const account = await currentAccount();
  if (account) return { id: account.id, name: account.name };
  const jar = await cookies();
  const existing = verify<DemoUser>(jar.get(C.user)?.value);
  if (existing) return existing;
  const user = { id: randomId(16), name: "Thandi Mokoena" };
  jar.set(C.user, sign(user, YEAR), cookieOpts(YEAR));
  return user;
}

export async function getPasskeys(): Promise<StoredPasskey[]> {
  const jar = await cookies();
  return verify<StoredPasskey[]>(jar.get(C.passkeys)?.value) ?? [];
}

export async function savePasskeys(list: StoredPasskey[]) {
  const jar = await cookies();
  // Keep the newest 4 so the cookie stays well under the 4 KB browser limit.
  const trimmed = list.slice(-4);
  jar.set(C.passkeys, sign(trimmed, YEAR), cookieOpts(YEAR));
}

type ChallengeCookie = { challenge: string; purpose: "register" | "login" };

export async function setChallenge(c: ChallengeCookie) {
  const jar = await cookies();
  jar.set(C.challenge, sign(c, 300), cookieOpts(300));
}

/** Reads and deletes the challenge so it can only be used once. */
export async function takeChallenge(purpose: ChallengeCookie["purpose"]): Promise<string | null> {
  const jar = await cookies();
  const c = verify<ChallengeCookie>(jar.get(C.challenge)?.value);
  jar.delete(C.challenge);
  return c && c.purpose === purpose ? c.challenge : null;
}

export async function getSecurityState(): Promise<SecurityState> {
  const jar = await cookies();
  return verify<SecurityState>(jar.get(C.security)?.value) ?? {};
}

export async function markVerified(factor: keyof SecurityState) {
  const jar = await cookies();
  const state = verify<SecurityState>(jar.get(C.security)?.value) ?? {};
  state[factor] = Date.now();
  jar.set(C.security, sign(state, 60 * 60 * 24), cookieOpts(60 * 60 * 24));
}

export function isFresh(ts?: number) {
  return typeof ts === "number" && Date.now() - ts < STEP_UP_WINDOW_MS;
}
