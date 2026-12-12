import { NextResponse, type NextRequest } from "next/server";
import { InboundError, saveInbound, verifyWebhook } from "@/lib/contact/inbound";

/**
 * Resend "email.received" webhook: a copy of an email sent to hello@ that the
 * mailbox forwarded. Signed with RESEND_WEBHOOK_SECRET; anything unsigned is refused.
 */
export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const body = await req.text();
    if (body.length > 200_000) throw new InboundError(413, "Too large.");
    verifyWebhook(body, req.headers, process.env.RESEND_WEBHOOK_SECRET);
    const event = JSON.parse(body) as { type?: string; data?: { email_id?: string } };
    if (event.type !== "email.received" || !event.data?.email_id) return NextResponse.json({ ok: true, ignored: true });
    const r = await saveInbound(event.data.email_id);
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    if (e instanceof InboundError) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error("[inbound-email]", e);
    // 500 makes Resend retry later.
    return NextResponse.json({ error: "Couldn't save the email." }, { status: 500 });
  }
}
