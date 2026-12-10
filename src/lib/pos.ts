import "server-only";
import { randomId, shortCode, sign, verify } from "@/lib/security/signed";

/**
 * In-store "scan to pay" (SnapScan / Zapper style). The till creates a signed
 * payment request and shows it as a QR code; the customer scans it with
 * CoveyPay and approves on their own phone. Nothing about the customer is
 * needed by the till, so it works with no shared database.
 */

export const POS_TTL_SEC = 5 * 60;

export type PosRequest = { t: "pos"; jti: string; merchant: string; amountCents: number; iat: number };

export function createPosRequest(merchant: string, amountCents: number) {
  const m = merchant.trim().slice(0, 40);
  const amt = Math.trunc(amountCents);
  if (!m) throw new Error("Enter the shop name.");
  if (!Number.isSafeInteger(amt) || amt < 1_00 || amt > 100_000_00) throw new Error("Amount must be between R 1.00 and R 100,000.00.");
  const req: PosRequest = { t: "pos", jti: randomId(10), merchant: m, amountCents: amt, iat: Date.now() };
  return { token: sign(req, POS_TTL_SEC), request: req, expiresAt: req.iat + POS_TTL_SEC * 1000 };
}

export function readPosRequest(token: string): PosRequest | null {
  const r = verify<PosRequest>(token);
  return r && r.t === "pos" ? r : null;
}

// Best-effort live status for the till screen (per server instance).
// The receipt code is the reliable, stateless confirmation.
const paid = new Map<string, number>();

export function markPosPaid(jti: string) {
  paid.set(jti, Date.now());
  if (paid.size > 2000) paid.delete(paid.keys().next().value!);
}

export const isPosPaid = (jti: string) => paid.has(jti);

export const receiptFor = (jti: string) => shortCode(jti);
