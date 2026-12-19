import { NextResponse, type NextRequest } from "next/server";
import { clientKey, rateLimit } from "@/lib/rateLimit";
import { ContactError, emailEnquiry, ipHashOf, recentFromIp, saveEnquiry, validate } from "@/lib/contact/store";
import { publicGate } from "@/lib/security/traps";

/** Website contact form. */
export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const blocked = await publicGate(req);
  if (blocked) return blocked;
  try {
    const raw = await req.text();
    if (raw.length > 12_000) throw new ContactError(413, "That message is too long.");
    let b: Record<string, unknown>;
    try {
      b = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      throw new ContactError(400, "Something went wrong sending the form. Please try again.");
    }

    // Bots: the hidden "website" field gets filled, or the form is sent within 3 seconds.
    // They get a normal-looking success so they don't adapt.
    const started = typeof b.startedAt === "number" ? b.startedAt : 0;
    if ((typeof b.website === "string" && b.website.trim()) || !started || Date.now() - started < 3000) {
      return NextResponse.json({ ok: true });
    }

    const enquiry = validate(b); // mistakes don't count towards the limits below
    const ip = clientKey(req);
    if (!(await rateLimit(`contact:${ip}`, 3, 10 * 60_000))) throw new ContactError(429, "You've sent a few messages already. Please wait a few minutes.");
    const ipHash = ipHashOf(ip);
    if ((await recentFromIp(ipHash, Date.now() - 24 * 3600_000)) >= 5) {
      throw new ContactError(429, "We've received several messages from your network today. Please email us instead.");
    }
    const id = await saveEnquiry(enquiry, ipHash);
    await emailEnquiry(id, enquiry);
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (e) {
    if (e instanceof ContactError) return NextResponse.json({ error: e.message, field: e.field }, { status: e.status });
    console.error("[contact]", e);
    return NextResponse.json({ error: "We couldn't send your message just now. Please try again in a minute." }, { status: 500 });
  }
}
