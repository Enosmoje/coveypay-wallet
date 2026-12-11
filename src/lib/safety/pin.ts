import "server-only";
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { WalletError } from "@/lib/wallet/engine";
import type { SafetyState, WalletState } from "@/lib/wallet/types";

/**
 * App PIN + Safety PIN.
 *
 * Both PINs open the app and approve payments in exactly the same way, so
 * someone watching can't tell them apart. The Safety PIN also silently turns
 * on safety mode (see duress.ts). PINs are stored only as salted scrypt hashes.
 */

export const PIN_MAX_FAILS = 5;
export const PIN_LOCK_MS = 15 * 60 * 1000;
export const DEFAULT_DECOY_CENTS = 1_500_00;
export const MIN_DECOY_CENTS = 200_00;
export const MAX_DECOY_CENTS = 5_000_00;

const N = 16384;

export function hashPin(pin: string): string {
  const salt = randomBytes(16);
  const h = scryptSync(pin, salt, 32, { N });
  return `s1$${salt.toString("base64url")}$${h.toString("base64url")}`;
}

function matches(pin: string, stored?: string): boolean {
  if (!stored) return false;
  const [v, salt, hash] = stored.split("$");
  if (v !== "s1" || !salt || !hash) return false;
  const want = Buffer.from(hash, "base64url");
  const got = scryptSync(pin, Buffer.from(salt, "base64url"), want.length, { N });
  return timingSafeEqual(got, want);
}

export const safetyOf = (s: WalletState): SafetyState => s.wallet.settings?.safety ?? {};
export const pinIsSet = (s: WalletState) => !!safetyOf(s).pinHash;

export function withSafety(s: WalletState, patch: Partial<SafetyState>): WalletState {
  const settings = { confirmOnline: true, ...(s.wallet.settings ?? {}) };
  return { ...s, wallet: { ...s.wallet, settings: { ...settings, safety: { ...safetyOf(s), ...patch } } } };
}

/** Rejects PINs that are too easy to guess. */
export function validatePin(pin: unknown, label = "PIN"): string {
  if (typeof pin !== "string" || !/^\d{4,6}$/.test(pin)) throw new WalletError(`Your ${label} must be 4 to 6 digits.`);
  if (/^(\d)\1+$/.test(pin)) throw new WalletError(`Your ${label} can't be the same digit repeated.`);
  const up = "0123456789012345";
  const down = "9876543210987654";
  if (up.includes(pin) || down.includes(pin)) throw new WalletError(`Your ${label} can't be a simple sequence like 1234.`);
  return pin;
}

export function setPins(s: WalletState, pin: string, safetyPin: string, decoyCents?: number): WalletState {
  validatePin(pin, "PIN");
  validatePin(safetyPin, "Safety PIN");
  if (pin === safetyPin) throw new WalletError("Your Safety PIN must be different from your normal PIN.");
  const decoy = clampDecoy(decoyCents ?? safetyOf(s).decoyCents ?? DEFAULT_DECOY_CENTS);
  return withSafety(s, {
    pinHash: hashPin(pin),
    safetyPinHash: hashPin(safetyPin),
    decoyCents: decoy,
    pinFails: 0,
    pinLockedUntil: undefined,
    anomalyAlerts: safetyOf(s).anomalyAlerts ?? true,
  });
}

export function clampDecoy(c: number): number {
  if (!Number.isSafeInteger(c)) throw new WalletError("Enter a whole rand amount.");
  if (c < MIN_DECOY_CENTS || c > MAX_DECOY_CENTS) throw new WalletError("Choose a safety balance between R 200 and R 5,000.");
  return c;
}

export type PinCheck =
  | { result: "normal" | "duress"; state: WalletState }
  | { result: "wrong"; state: WalletState; triesLeft: number; lockedNow: boolean }
  | { result: "locked"; state: WalletState; minutes: number };

/** Checks a PIN and updates the wrong-PIN counter. The caller must save the returned state. */
export function checkPin(s: WalletState, pin: unknown, now = Date.now()): PinCheck {
  const sf = safetyOf(s);
  if (sf.pinLockedUntil && sf.pinLockedUntil > now) {
    return { result: "locked", state: s, minutes: Math.ceil((sf.pinLockedUntil - now) / 60000) };
  }
  const p = typeof pin === "string" ? pin : "";
  // Always run both comparisons so timing doesn't reveal which PIN matched.
  const isNormal = /^\d{4,6}$/.test(p) && matches(p, sf.pinHash);
  const isSafety = /^\d{4,6}$/.test(p) && matches(p, sf.safetyPinHash);
  if (isNormal || isSafety) {
    return { result: isSafety ? "duress" : "normal", state: withSafety(s, { pinFails: 0, pinLockedUntil: undefined }) };
  }
  const fails = (sf.pinFails ?? 0) + 1;
  if (fails >= PIN_MAX_FAILS) {
    return { result: "wrong", state: withSafety(s, { pinFails: 0, pinLockedUntil: now + PIN_LOCK_MS }), triesLeft: 0, lockedNow: true };
  }
  return { result: "wrong", state: withSafety(s, { pinFails: fails }), triesLeft: PIN_MAX_FAILS - fails, lockedNow: false };
}

/** What the browser may know about safety settings. Never whether safety mode is on. */
export function publicSafety(s: WalletState) {
  const sf = safetyOf(s);
  return {
    pinSet: !!sf.pinHash,
    decoyCents: sf.decoyCents ?? DEFAULT_DECOY_CENTS,
    locationOptIn: !!sf.locationOptIn,
    anomalyAlerts: sf.anomalyAlerts ?? true,
  };
}
