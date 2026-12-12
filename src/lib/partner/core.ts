import "server-only";
import { createHash } from "node:crypto";
import * as store from "./store";
import { randomId } from "@/lib/security/signed";

/**
 * CoveyPay Safety API — shared pieces: errors, API keys, request checks.
 * Partners (banks, wallets, insurers) call it with a secret key:
 *   cps_test_…  sandbox: alerts are marked "Sandbox", no SMS is ever sent
 *   cps_live_…  live: only issued after due diligence
 */

export type Mode = store.Mode;
export type Partner = { id: string; name: string; mode: Mode; keyId: string };

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export const DAILY_LIMIT: Record<Mode, number> = { test: 2_000, live: 200_000 };
export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
export function newKey(mode: Mode): { key: string; prefix: string; hash: string } {
  const key = `cps_${mode}_${randomId(24)}`;
  return { key, prefix: key.slice(0, 13), hash: sha256(key) };
}

const KEY_RE = /^cps_(test|live)_[A-Za-z0-9_-]{30,40}$/;

export async function authenticate(header: string | null): Promise<Partner> {
  const m = header?.match(/^Bearer\s+(\S+)$/i);
  if (!m) throw new ApiError(401, "missing_api_key", "Send your secret key as: Authorization: Bearer cps_test_…");
  const key = m[1];
  if (!KEY_RE.test(key)) throw new ApiError(401, "invalid_api_key", "That API key isn't valid.");
  const data = await store.findKey(sha256(key));
  if (!data || data.revoked) throw new ApiError(401, "invalid_api_key", "That API key isn't valid or was revoked.");
  if (data.mode === "live" && !data.partner.liveEnabled) throw new ApiError(403, "live_not_enabled", "Live access isn't switched on for this account yet.");

  const calls = await store.hit(data.id);
  if (calls > DAILY_LIMIT[data.mode]) {
    throw new ApiError(429, "rate_limited", `Daily limit of ${DAILY_LIMIT[data.mode].toLocaleString("en-ZA")} requests reached for this key. It resets at midnight (SAST).`);
  }
  store.touchKey(data.id);
  return { id: data.partner.id, name: data.partner.name, mode: data.mode, keyId: data.id };
}

/** Self-serve sandbox sign-up: a partner account with one test key. */
export async function createSandboxPartner(input: { company: unknown; email: unknown; ip: string }) {
  const company = typeof input.company === "string" ? input.company.trim().replace(/\s+/g, " ").slice(0, 80) : "";
  const email = typeof input.email === "string" ? input.email.trim().toLowerCase().slice(0, 120) : "";
  if (company.length < 2) throw new ApiError(400, "invalid_request", "Enter your company's name.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw new ApiError(400, "invalid_request", "Enter a valid work email.");
  const ipHash = sha256(`partner-signup:${input.ip}`);
  if ((await store.signupsSince(ipHash, Date.now() - 24 * 3600_000)) >= 3) {
    throw new ApiError(429, "rate_limited", "Too many sandbox sign-ups from this network today. Try again tomorrow.");
  }
  const k = newKey("test");
  const partnerId = await store.createPartnerWithKey({ name: company, email, ipHash, mode: "test", keyPrefix: k.prefix, keyHash: k.hash });
  return { partnerId, company, key: k.key };
}

// ---------- input checks ----------

export type Body = Record<string, unknown>;

export function str(b: Body, field: string, opts: { required?: boolean; max: number; pattern?: RegExp; hint?: string }): string | undefined {
  const v = b[field];
  if (v === undefined || v === null || v === "") {
    if (opts.required) throw new ApiError(400, "invalid_request", `\`${field}\` is required.`, { field });
    return undefined;
  }
  if (typeof v !== "string") throw new ApiError(400, "invalid_request", `\`${field}\` must be a string.`, { field });
  const s = v.trim();
  if (!s || s.length > opts.max || (opts.pattern && !opts.pattern.test(s))) {
    throw new ApiError(400, "invalid_request", opts.hint ?? `\`${field}\` must be 1–${opts.max} characters.`, { field });
  }
  return s;
}

export function cents(b: Body, field: string, opts: { required?: boolean; min: number; max: number }): number | undefined {
  const v = b[field];
  if (v === undefined || v === null) {
    if (opts.required) throw new ApiError(400, "invalid_request", `\`${field}\` is required (integer cents, e.g. 25000 for R 250.00).`, { field });
    return undefined;
  }
  if (typeof v !== "number" || !Number.isSafeInteger(v) || v < opts.min || v > opts.max) {
    throw new ApiError(400, "invalid_request", `\`${field}\` must be whole cents between ${opts.min} and ${opts.max}.`, { field });
  }
  return v;
}

export function bool(b: Body, field: string): boolean | undefined {
  const v = b[field];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== "boolean") throw new ApiError(400, "invalid_request", `\`${field}\` must be true or false.`, { field });
  return v;
}

export function oneOf<T extends string>(b: Body, field: string, values: readonly T[], required = false): T | undefined {
  const v = b[field];
  if (v === undefined || v === null) {
    if (required) throw new ApiError(400, "invalid_request", `\`${field}\` is required: one of ${values.join(", ")}.`, { field });
    return undefined;
  }
  if (typeof v !== "string" || !values.includes(v as T)) {
    throw new ApiError(400, "invalid_request", `\`${field}\` must be one of ${values.join(", ")}.`, { field });
  }
  return v as T;
}

export const REF_RE = /^[A-Za-z0-9._:-]{1,64}$/;
