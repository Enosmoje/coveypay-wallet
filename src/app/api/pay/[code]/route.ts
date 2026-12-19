import { after, NextRequest, NextResponse } from "next/server";
import { createIncoming, linkByCode, RECEIVE_MAX_CENTS, RECEIVE_MIN_CENTS } from "@/lib/receive/store";
import { WalletError } from "@/lib/wallet/engine";
import { clientKey, rateLimit } from "@/lib/rateLimit";
import { shortCode } from "@/lib/security/signed";
import { notifyRecipient } from "@/lib/receive/notify";
import { publicGate } from "@/lib/security/traps";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Public: pay someone's CoveyPay wallet from any bank, no account needed.
 * In the prototype the bank payment is simulated: the money is "received" as
 * soon as the payer confirms. In production this is replaced by the sponsor
 * bank's notice that a PayShap or EFT payment arrived with this reference.
 */

type Ctx = { params: Promise<{ code: string }> };

export async function GET(req: NextRequest, { params }: Ctx) {
  const blocked = await publicGate(req);
  if (blocked) return blocked;
  if (!(await rateLimit(`payget:${clientKey(req)}`, 60, 60_000))) return NextResponse.json({ error: "Too many requests." }, { status: 429 });
  const link = await linkByCode((await params).code);
  if (!link) return NextResponse.json({ error: "This pay link doesn't exist. Check it with the person you're paying." }, { status: 404 });
  return NextResponse.json({ displayName: link.displayName, minCents: RECEIVE_MIN_CENTS, maxCents: RECEIVE_MAX_CENTS });
}

export async function POST(req: NextRequest, { params }: Ctx) {
  const blocked = await publicGate(req);
  if (blocked) return blocked;
  if (!(await rateLimit(`paypost:${clientKey(req)}`, 10, 60_000))) return NextResponse.json({ error: "Too many payments. Wait a minute." }, { status: 429 });
  const link = await linkByCode((await params).code);
  if (!link) return NextResponse.json({ error: "This pay link doesn't exist." }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  try {
    const inc = await createIncoming(link, { amountCents: body.amountCents, payerName: body.payerName, reference: body.reference, method: body.method });
    after(() => notifyRecipient(link.ownerKey, inc.amountCents, inc.payerName).catch((e) => console.warn("[receive] push:", e.message)));
    return NextResponse.json({
      ok: true,
      to: link.displayName,
      amountCents: inc.amountCents,
      method: inc.method,
      receipt: shortCode(inc.id),
      at: inc.createdAt,
    });
  } catch (e) {
    if (e instanceof WalletError) return NextResponse.json({ error: e.message }, { status: 400 });
    console.error("[pay]", e);
    return NextResponse.json({ error: "Something went wrong. Nothing was paid." }, { status: 500 });
  }
}
