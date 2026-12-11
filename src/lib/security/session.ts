import "server-only";
import { cookies } from "next/headers";
import { randomId, sign, verify } from "./signed";
import { adminClient, currentAccount } from "@/lib/supabase/server";

/**
 * Session + security state. Demo users live in signed, httpOnly cookies.
 * Signed-in Supabase users keep their passkeys in the passkey_credentials
 * table. Every verification is tied to the user ID it was done for, so one
 * person's fingerprint or face scan can never unlock another person's account
 * on a shared phone.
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
  /** Whose verification this is. */
  uid?: string;
  passkeyAt?: number;
  faceAt?: number;
  eyeAt?: number;
  /** Last correct app PIN (normal or Safety PIN: they look the same here). */
  pinAt?: number;
};

const YEAR = 60 * 60 * 24 * 365;
/** How long a completed check counts as "fresh" for step-up auth. */
export const STEP_UP_WINDOW_MS = 15 * 60 * 1000;
/** Signed-in accounts stay unlocked this long after a fingerprint / face / eye check. */
export const APP_UNLOCK_MS = 30 * 60 * 1000;
/** Sensitive card actions (unfreeze, new single-use card) need a scan this recent, i.e. "just now". */
export const SENSITIVE_WINDOW_MS = 2 * 60 * 1000;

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

type PasskeyCookie = { uid: string; list: StoredPasskey[] };

type PasskeyRow = {
  id: string;
  public_key: string; // bytea comes back as "\\x<hex>"
  counter: number;
  transports: string[] | null;
  device_type: StoredPasskey["deviceType"];
  backed_up: boolean;
  label: string;
  created_at: string;
};

const hexToB64u = (hex: string) => Buffer.from(hex.replace(/^\\x/, ""), "hex").toString("base64url");
const b64uToHex = (b: string) => `\\x${Buffer.from(b, "base64url").toString("hex")}`;

export async function getPasskeys(): Promise<StoredPasskey[]> {
  const account = await currentAccount();
  if (account) {
    const { data, error } = await adminClient()
      .from("passkey_credentials")
      .select("*")
      .eq("user_id", account.id)
      .order("created_at", { ascending: true })
      .returns<PasskeyRow[]>();
    if (error) throw new Error(`Couldn't load passkeys: ${error.message}`);
    return (data ?? []).map((r) => ({
      id: r.id,
      publicKey: hexToB64u(r.public_key),
      counter: Number(r.counter),
      transports: r.transports ?? undefined,
      deviceType: r.device_type,
      backedUp: r.backed_up,
      label: r.label,
      createdAt: Date.parse(r.created_at),
    }));
  }
  const jar = await cookies();
  const user = await getOrCreateUser();
  const c = verify<PasskeyCookie | StoredPasskey[]>(jar.get(C.passkeys)?.value);
  // Old cookies (a bare list) weren't tied to a user: ignore them.
  return c && !Array.isArray(c) && c.uid === user.id ? c.list : [];
}

export async function savePasskeys(list: StoredPasskey[]) {
  const account = await currentAccount();
  if (account) {
    const db = adminClient();
    const keep = list.map((p) => p.id);
    if (list.length) {
      const { error } = await db.from("passkey_credentials").upsert(
        list.map((p) => ({
          id: p.id,
          user_id: account.id,
          public_key: b64uToHex(p.publicKey),
          counter: p.counter,
          transports: p.transports ?? null,
          device_type: p.deviceType,
          backed_up: p.backedUp,
          label: p.label,
          created_at: new Date(p.createdAt).toISOString(),
          last_used_at: new Date().toISOString(),
        })),
        { onConflict: "id" },
      );
      if (error) throw new Error(`Couldn't save passkey: ${error.message}`);
    }
    const del = db.from("passkey_credentials").delete().eq("user_id", account.id);
    const { error } = keep.length ? await del.not("id", "in", `(${keep.map((k) => `"${k}"`).join(",")})`) : await del;
    if (error) throw new Error(`Couldn't update passkeys: ${error.message}`);
    return;
  }
  const jar = await cookies();
  const user = await getOrCreateUser();
  // Keep the newest 4 so the cookie stays well under the 4 KB browser limit.
  jar.set(C.passkeys, sign<PasskeyCookie>({ uid: user.id, list: list.slice(-4) }, YEAR), cookieOpts(YEAR));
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
  const state = verify<SecurityState>(jar.get(C.security)?.value);
  if (!state) return {};
  const user = await getOrCreateUser();
  return state.uid === user.id ? state : {};
}

export async function markVerified(factor: Exclude<keyof SecurityState, "uid">) {
  const jar = await cookies();
  const user = await getOrCreateUser();
  const prev = verify<SecurityState>(jar.get(C.security)?.value);
  const state: SecurityState = prev && prev.uid === user.id ? prev : { uid: user.id };
  state[factor] = Date.now();
  jar.set(C.security, sign(state, 60 * 60 * 24), cookieOpts(60 * 60 * 24));
}

/** Forget all verifications (sign-out). */
export async function clearSecurityState() {
  const jar = await cookies();
  jar.delete(C.security);
}

/** Has this user passed fingerprint / face / eye recently enough to use the app? */
export async function isUnlocked(): Promise<boolean> {
  const s = await getSecurityState();
  const t = Math.max(s.passkeyAt ?? 0, s.faceAt ?? 0, s.eyeAt ?? 0);
  return t > 0 && Date.now() - t < APP_UNLOCK_MS;
}

export function isFresh(ts?: number, windowMs = STEP_UP_WINDOW_MS) {
  return typeof ts === "number" && Date.now() - ts < windowMs;
}
