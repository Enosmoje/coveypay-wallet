import "server-only";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { adminClient, supabaseConfigured } from "@/lib/supabase/server";
import { contactMem, resendApi } from "./store";

/**
 * Enquiries that arrive by email. The hello@ mailbox (HostAfrica) forwards a
 * copy to a private Resend inbound address; Resend calls our webhook with the
 * email's id, and we fetch the full email from Resend's API.
 */

export class InboundError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Resend signs webhooks the Svix way: HMAC-SHA256 of "id.timestamp.body" with
 * the secret after "whsec_" (base64), sent as "v1,<base64 signature>".
 */
export function verifyWebhook(body: string, headers: Headers, secret: string | undefined, now = Date.now()) {
  if (!secret) throw new InboundError(503, "Email receiving isn't set up (RESEND_WEBHOOK_SECRET missing).");
  const id = headers.get("svix-id") ?? headers.get("webhook-id");
  const ts = headers.get("svix-timestamp") ?? headers.get("webhook-timestamp");
  const sigs = headers.get("svix-signature") ?? headers.get("webhook-signature");
  if (!id || !ts || !sigs) throw new InboundError(401, "Missing signature.");
  const t = Number(ts);
  if (!Number.isFinite(t) || Math.abs(now / 1000 - t) > 5 * 60) throw new InboundError(401, "Stale signature.");
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const expected = createHmac("sha256", key).update(`${id}.${ts}.${body}`).digest();
  const ok = sigs.split(" ").some((part) => {
    const [v, sig] = part.split(",");
    if (v !== "v1" || !sig) return false;
    const got = Buffer.from(sig, "base64");
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
  if (!ok) throw new InboundError(401, "Bad signature.");
}

type Received = {
  id: string;
  from: string;
  to?: string[];
  subject?: string | null;
  text?: string | null;
  html?: string | null;
  headers?: Record<string, string> | null;
  message_id?: string | null;
  created_at?: string;
};

async function fetchReceived(emailId: string): Promise<Received> {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new InboundError(503, "RESEND_API_KEY missing.");
  const r = await fetch(`${resendApi()}/emails/receiving/${encodeURIComponent(emailId)}`, {
    headers: { Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (!r.ok) throw new InboundError(502, `Resend said ${r.status} when fetching the email.`);
  return (await r.json()) as Received;
}

const decode = (s: string) =>
  s
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");

export function htmlToText(html: string) {
  return decode(
    html
      .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, "")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|li|tr|h\d)>/gi, "\n")
      .replace(/<[^>]+>/g, ""),
  );
}

/** Drops the quoted earlier conversation ("On … wrote:" and "> " lines), keeps the new text. */
export function newPart(text: string) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  for (const line of lines) {
    if (/^On .{5,200} wrote:\s*$/.test(line.trim()) || /^-{2,}\s*(Original Message|Forwarded message)/i.test(line.trim())) break;
    if (/^>/.test(line)) continue;
    out.push(line);
  }
  const s = out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return s || text.trim();
}

/** "Naledi Dube <naledi@bank.co.za>" → name + email */
export function parseFrom(header: string | undefined, fallbackEmail: string) {
  const h = (header ?? "").trim();
  const m = h.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  const email = (m?.[2] ?? fallbackEmail).trim().toLowerCase();
  let name = (m?.[1] ?? "").trim();
  if (!name) name = email.split("@")[0].replace(/[._-]+/g, " ");
  return { name: name.slice(0, 80) || "Unknown sender", email };
}

const OWN_DOMAIN = () => (process.env.CONTACT_TO_EMAIL?.split("@")[1] ?? "coveypay.co.za").toLowerCase();
const SKIP_SENDERS = /^(mailer-daemon|postmaster|no-?reply|do-?not-?reply|bounce[s]?)@/i;

export type InboundResult = { saved: boolean; reason?: string; id?: string };

export async function saveInbound(emailId: string): Promise<InboundResult> {
  if (!/^[\w-]{6,100}$/.test(emailId)) return { saved: false, reason: "bad id" };
  const e = await fetchReceived(emailId);
  const { name, email } = parseFrom(e.headers?.from ?? e.headers?.From, e.from);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return { saved: false, reason: "no sender" };
  // Never our own mail (the app's alerts, our replies) and never bounces: avoids loops.
  if (email.endsWith(`@${OWN_DOMAIN()}`) || SKIP_SENDERS.test(email)) return { saved: false, reason: "own or automatic" };
  const auto = e.headers?.["auto-submitted"] ?? e.headers?.["Auto-Submitted"];
  if (auto && auto !== "no") return { saved: false, reason: "auto reply" };

  const raw = e.text?.trim() ? e.text : e.html ? htmlToText(e.html) : "";
  const message = newPart(raw).slice(0, 20_000) || "(No text in this email)";
  const subject = (e.subject ?? "").trim().slice(0, 300) || null;
  const messageId = (e.message_id ?? e.headers?.["message-id"] ?? e.headers?.["Message-ID"] ?? "").slice(0, 500) || null;

  const row = {
    topic: "OTHER" as const,
    name,
    email: email.slice(0, 120),
    company: null,
    role: null,
    phone: null,
    message,
    source: "EMAIL" as const,
    subject,
    external_id: `resend:${emailId}`,
    email_message_id: messageId,
    ip_hash: "email",
    emailed: true, // it's already in your mailbox
  };

  if (!supabaseConfigured()) {
    const mem = contactMem();
    const dup = mem.messages.find((m) => (m as { external_id?: string }).external_id === row.external_id);
    if (dup) return { saved: false, reason: "duplicate", id: dup.id };
    const id = randomUUID();
    mem.messages.push({ ...row, id, ipHash: "email", status: "NEW", read_at: null, replied_at: null, created_at: new Date().toISOString() });
    return { saved: true, id };
  }
  const { data, error } = await adminClient().from("contact_messages").insert(row).select("id").single<{ id: string }>();
  if (error?.code === "23505") return { saved: false, reason: "duplicate" };
  if (error) throw new Error(error.message);
  return { saved: true, id: data.id };
}
