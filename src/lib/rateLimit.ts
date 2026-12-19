import "server-only";
import { createHmac } from "node:crypto";
import { adminClient, supabaseConfigured } from "@/lib/supabase/server";

/**
 * Rate limits shared by every server instance.
 *
 * Counts live in the database (`rate_hit`, a sliding window over two fixed
 * buckets, updated atomically), so a limit of 10 a minute is 10 a minute
 * across all of Vercel's instances, not 10 per instance.
 *
 * Keys are hashed before they're stored: an IP address is personal
 * information (POPIA), and the limit only needs to recognise it.
 *
 * If the database can't be reached, each instance falls back to its own
 * memory: weaker, but never "no limit at all".
 */

// ---------- per-instance fallback (and demo mode without a database) ----------
const hits = new Map<string, number[]>();
function memoryLimit(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const arr = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (arr.length >= limit) {
    hits.set(key, arr);
    return false;
  }
  arr.push(now);
  hits.set(key, arr);
  if (hits.size > 5000) hits.delete(hits.keys().next().value!);
  return true;
}

/**
 * Keys are stored as HMACs with a salt of their own (RATE_LIMIT_SALT, set on
 * Vercel). No fallback: without it nothing is stored and each instance counts
 * in memory instead (see rateLimit below).
 */
const salt = () => {
  const v = process.env.RATE_LIMIT_SALT?.trim();
  return v && v.length >= 32 ? v : null;
};

/** "scan:203.0.113.7" → "scan:3f9a…" (the part before the first colon stays readable). */
function storedKey(key: string, secret: string): string {
  const i = key.indexOf(":");
  const name = i > 0 ? key.slice(0, i) : "rl";
  const rest = i > 0 ? key.slice(i + 1) : key;
  return `${name.slice(0, 40)}:${createHmac("sha256", secret).update(rest).digest("base64url").slice(0, 32)}`;
}

let warned = 0;
function warnOnce(msg: string) {
  if (Date.now() - warned > 60_000) {
    warned = Date.now();
    console.warn(`[rateLimit] using per-instance limits: ${msg}`);
  }
}

/** true = allowed (and counted), false = over the limit. */
export async function rateLimit(key: string, limit: number, windowMs: number): Promise<boolean> {
  const secret = salt();
  if (!supabaseConfigured()) return memoryLimit(key, limit, windowMs);
  if (!secret) {
    warnOnce("RATE_LIMIT_SALT is not set (32+ characters)");
    return memoryLimit(key, limit, windowMs);
  }
  try {
    const { data, error } = await adminClient().rpc("rate_hit", { p_key: storedKey(key, secret), p_window_seconds: Math.max(1, Math.round(windowMs / 1000)) });
    if (error) throw new Error(error.message);
    return Number(data) <= limit;
  } catch (e) {
    warnOnce((e as Error).message);
    return memoryLimit(key, limit, windowMs);
  }
}

/** One-time tokens: true the first time `key` is seen, false on any reuse (on any instance) until `ttlMs` passes. */
const usedHere = new Map<string, number>();
export async function firstUse(key: string, ttlMs: number): Promise<boolean> {
  const now = Date.now();
  for (const [k, exp] of usedHere) if (exp < now) usedHere.delete(k);
  if (usedHere.has(key)) return false;
  usedHere.set(key, now + ttlMs);
  const secret = salt();
  if (!supabaseConfigured()) return true;
  if (!secret) {
    warnOnce("RATE_LIMIT_SALT is not set (32+ characters)");
    return true; // this instance already refuses repeats (usedHere)
  }
  try {
    const { data, error } = await adminClient().rpc("use_token_once", { p_key: storedKey(key, secret), p_ttl_seconds: Math.max(1, Math.round(ttlMs / 1000)) });
    if (error) throw new Error(error.message);
    return data === true;
  } catch (e) {
    warnOnce((e as Error).message);
    return true; // this instance already refuses repeats (usedHere)
  }
}

/** The caller's IP. On Vercel these headers are set by Vercel's edge, not by the caller. */
export function clientKey(req: Request): string {
  return (
    req.headers.get("x-vercel-forwarded-for")?.split(",")[0].trim() ||
    req.headers.get("x-real-ip") ||
    req.headers.get("x-forwarded-for")?.split(",")[0].trim() ||
    "local"
  );
}
