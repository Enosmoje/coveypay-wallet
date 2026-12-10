import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Tamper-proof tokens (HMAC-SHA256). Used for cookies and liveness challenges
 * so the prototype works on free serverless hosting with no database.
 */

const DEV_SECRET = "dev-only-secret-change-me-in-production-please-32b";

function secret(): string {
  const s = process.env.SESSION_SECRET;
  if (s && s.length >= 32) return s;
  if (process.env.NODE_ENV === "production" && process.env.VERCEL) {
    console.warn("[security] SESSION_SECRET missing or < 32 chars; using dev secret");
  }
  return DEV_SECRET;
}

const b64u = (buf: Buffer) => buf.toString("base64url");

export function sign<T>(payload: T, ttlSeconds: number): string {
  const body = b64u(Buffer.from(JSON.stringify({ p: payload, exp: Date.now() + ttlSeconds * 1000 })));
  const mac = b64u(createHmac("sha256", secret()).update(body).digest());
  return `${body}.${mac}`;
}

export function verify<T>(token: string | undefined | null): T | null {
  if (!token) return null;
  const [body, mac] = token.split(".");
  if (!body || !mac) return null;
  const expected = createHmac("sha256", secret()).update(body).digest();
  const given = Buffer.from(mac, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const { p, exp } = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (typeof exp !== "number" || Date.now() > exp) return null;
    return p as T;
  } catch {
    return null;
  }
}

export const randomId = (bytes = 16) => b64u(randomBytes(bytes));
