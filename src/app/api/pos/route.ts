import { NextRequest, NextResponse } from "next/server";
import { createPosRequest, isPosPaid, POS_TTL_SEC, readPosRequest, receiptFor } from "@/lib/pos";
import { clientKey, rateLimit } from "@/lib/rateLimit";
import { publicGate } from "@/lib/security/traps";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Till (point-of-sale) simulator API.
 *   { op: "create", merchant, amountCents } -> { token, expiresAt }
 *   { op: "peek",   token }                 -> what the customer will pay (used by the app)
 *   { op: "status", token }                 -> { paid } best-effort
 *   { op: "verify", token, receipt }        -> { valid } checks the customer's receipt code
 */
export async function POST(req: NextRequest) {
  const blocked = await publicGate(req);
  if (blocked) return blocked;
  if (!(await rateLimit(`pos:${clientKey(req)}`, 120, 60_000))) {
    return NextResponse.json({ error: "Too many requests." }, { status: 429 });
  }
  const body = await req.json().catch(() => ({}));

  if (body.op === "create") {
    try {
      const r = createPosRequest(String(body.merchant ?? ""), Number(body.amountCents));
      return NextResponse.json({ token: r.token, expiresAt: r.expiresAt, ttlSec: POS_TTL_SEC, merchant: r.request.merchant, amountCents: r.request.amountCents });
    } catch (e) {
      return NextResponse.json({ error: (e as Error).message }, { status: 400 });
    }
  }

  const r = readPosRequest(String(body.token ?? ""));
  if (!r) return NextResponse.json({ error: "This payment code has expired." }, { status: 410 });

  switch (body.op) {
    case "peek":
      return NextResponse.json({ merchant: r.merchant, amountCents: r.amountCents, expiresAt: r.iat + POS_TTL_SEC * 1000 });
    case "status":
      return NextResponse.json({ paid: isPosPaid(r.jti) });
    case "verify": {
      const given = String(body.receipt ?? "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
      return NextResponse.json({ valid: given.length === 6 && given === receiptFor(r.jti) });
    }
    default:
      return NextResponse.json({ error: "Unknown op" }, { status: 400 });
  }
}
