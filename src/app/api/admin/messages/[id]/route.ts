import { NextResponse, type NextRequest } from "next/server";
import { adminAccess } from "@/lib/admin/auth";
import { deleteMessage, getMessage, saveReply, setStatus, STATUSES, type Status } from "@/lib/contact/admin";
import { sendReplyEmail } from "@/lib/contact/store";
import { topicLabel } from "@/lib/contact/topics";

/** Admin actions on one enquiry: change status, reply by email, delete. */
export const runtime = "nodejs";

const err = (status: number, error: string) => NextResponse.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  // Same-site requests only (on top of SameSite cookies).
  const origin = req.headers.get("origin");
  if (origin && new URL(origin).host !== req.nextUrl.host) return err(403, "Not allowed.");

  const access = await adminAccess();
  if (!access.ok) {
    if (access.reason === "verify") return err(423, "Verify it's you again to continue.");
    return err(access.reason === "signin" ? 401 : 403, "Not allowed.");
  }

  const { id } = await ctx.params;
  const found = await getMessage(id);
  if (!found) return err(404, "That message no longer exists.");
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;

  switch (b.action) {
    case "status": {
      if (!STATUSES.includes(b.status as Status)) return err(400, "Unknown status.");
      await setStatus(id, b.status as Status);
      return NextResponse.json({ ok: true });
    }
    case "delete": {
      await deleteMessage(id);
      return NextResponse.json({ ok: true });
    }
    case "reply": {
      const body = typeof b.body === "string" ? b.body.replace(/\r\n/g, "\n").trim() : "";
      if (body.length < 2) return err(400, "Write a reply first.");
      if (body.length > 10_000) return err(400, "Please keep the reply under 10,000 characters.");
      const m = found.message;
      const sent = await sendReplyEmail({
        to: m.email,
        name: m.name,
        body,
        original: m.message,
        topic: topicLabel(m.topic),
        sentAt: m.created_at,
        subject: m.source === "EMAIL" ? m.subject : null,
        inReplyTo: m.email_message_id,
      });
      const reply = await saveReply({ message_id: id, body, sent_by: access.email, email_status: sent.status, email_error: sent.error });
      return NextResponse.json({ ok: true, reply }, { status: sent.status === "SENT" ? 201 : 200 });
    }
    default:
      return err(400, "Unknown action.");
  }
}
