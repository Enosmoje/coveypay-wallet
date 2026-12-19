import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { adminClient, supabaseConfigured } from "@/lib/supabase/server";
import { TOPICS, topicLabel, type Topic } from "./topics";
import type { Message, Reply } from "./types";

/**
 * Business enquiries. Saved in Supabase (in memory without a database), and
 * emailed to you when RESEND_API_KEY + CONTACT_TO_EMAIL are set.
 */

export class ContactError extends Error {
  constructor(
    public status: number,
    message: string,
    public field?: string,
  ) {
    super(message);
  }
}

export type Enquiry = {
  topic: Topic;
  name: string;
  email: string;
  company: string | null;
  role: string | null;
  phone: string | null;
  message: string;
};

type MemMessage = Message & { ipHash: string };
type Mem = { messages: MemMessage[]; replies: Reply[] };
/** In-memory store for local demo mode (no database). */
export const contactMem = (): Mem => ((globalThis as { __cpContact?: Mem }).__cpContact ??= { messages: [], replies: [] });

const clean = (v: unknown, max: number) =>
  typeof v === "string"
    ? v
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
        .trim()
        .slice(0, max + 1)
    : "";

export function validate(b: Record<string, unknown>): Enquiry {
  const topic = TOPICS.find((t) => t.value === b.topic)?.value;
  if (!topic) throw new ContactError(400, "Choose what you'd like to talk about.", "topic");
  const name = clean(b.name, 80).replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 80) throw new ContactError(400, "Enter your name.", "name");
  const email = clean(b.email, 120).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 120) throw new ContactError(400, "Enter a valid email address.", "email");
  const company = clean(b.company, 120).replace(/\s+/g, " ") || null;
  if (company && company.length > 120) throw new ContactError(400, "Company name is too long.", "company");
  const role = clean(b.role, 80).replace(/\s+/g, " ") || null;
  if (role && role.length > 80) throw new ContactError(400, "Role is too long.", "role");
  const phoneRaw = clean(b.phone, 30);
  const phone = phoneRaw ? phoneRaw.replace(/[^\d+]/g, "") : null;
  if (phone && !/^\+?\d{9,15}$/.test(phone)) throw new ContactError(400, "Enter a valid phone number, or leave it empty.", "phone");
  const message = clean(b.message, 4000);
  if (message.length < 10) throw new ContactError(400, "Tell us a little more (at least 10 characters).", "message");
  if (message.length > 4000) throw new ContactError(400, "Please keep the message under 4,000 characters.", "message");
  if ((message.match(/https?:\/\//g) ?? []).length > 3) throw new ContactError(400, "Please include no more than 3 links.", "message");
  return { topic, name, email, company, role, phone, message };
}

export const ipHashOf = (ip: string) => createHash("sha256").update(`contact:${ip}`).digest("hex");

export async function recentFromIp(ipHash: string, sinceMs: number): Promise<number> {
  if (!supabaseConfigured()) return contactMem().messages.filter((r) => r.ipHash === ipHash && Date.parse(r.created_at) > sinceMs).length;
  const { count, error } = await adminClient()
    .from("contact_messages")
    .select("id", { count: "exact", head: true })
    .eq("ip_hash", ipHash)
    .gt("created_at", new Date(sinceMs).toISOString());
  if (error) throw new Error(error.message);
  return count ?? 0;
}

export async function saveEnquiry(e: Enquiry, ipHash: string): Promise<string> {
  if (!supabaseConfigured()) {
    const id = randomUUID();
    contactMem().messages.push({
      ...e,
      id,
      ipHash,
      status: "NEW",
      emailed: false,
      read_at: null,
      replied_at: null,
      created_at: new Date().toISOString(),
      source: "FORM",
      subject: null,
      email_message_id: null,
    });
    return id;
  }
  const { data, error } = await adminClient()
    .from("contact_messages")
    .insert({ ...e, ip_hash: ipHash })
    .select("id")
    .single<{ id: string }>();
  if (error) throw new Error(error.message);
  return data.id;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Email the enquiry to you (optional). Never throws: the message is already saved. */
export async function emailEnquiry(id: string, e: Enquiry): Promise<boolean> {
  const key = process.env.RESEND_API_KEY;
  const to = process.env.CONTACT_TO_EMAIL;
  if (!key || !to) return false;
  const from = fromAddress();
  const rows: [string, string | null][] = [
    ["Topic", topicLabel(e.topic)],
    ["Name", e.name],
    ["Email", e.email],
    ["Company", e.company],
    ["Role", e.role],
    ["Phone", e.phone],
  ];
  const html = `<h2 style="font-family:sans-serif">New enquiry: ${esc(topicLabel(e.topic))}</h2>
<table style="font-family:sans-serif;font-size:14px">${rows
    .filter(([, v]) => v)
    .map(([k, v]) => `<tr><td style="padding:4px 12px 4px 0;color:#64748b">${k}</td><td>${esc(v!)}</td></tr>`)
    .join("")}</table>
<p style="font-family:sans-serif;font-size:14px;white-space:pre-wrap;border-left:3px solid #3f95a2;padding-left:12px">${esc(e.message)}</p>
<p style="font-family:sans-serif;font-size:14px"><a href="${siteUrl()}/admin/messages/${id}">Open in the CoveyPay admin inbox</a></p>
<p style="font-family:sans-serif;font-size:12px;color:#64748b">Or reply to this email to answer ${esc(e.name)} directly. Ref ${id}</p>`;
  try {
    const r = await fetch(`${resendApi()}/emails`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from,
        to: to.split(",").map((s) => s.trim()),
        reply_to: e.email,
        subject: `CoveyPay enquiry: ${topicLabel(e.topic)} from ${e.name}${e.company ? ` (${e.company})` : ""}`,
        html,
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) {
      console.error("[contact] email failed:", r.status, (await r.text()).slice(0, 200));
      return false;
    }
    if (supabaseConfigured()) await adminClient().from("contact_messages").update({ emailed: true }).eq("id", id);
    else {
      const m = contactMem().messages.find((x) => x.id === id);
      if (m) m.emailed = true;
    }
    return true;
  } catch (err) {
    console.error("[contact] email failed:", err);
    return false;
  }
}

export const emailConfigured = () => !!process.env.RESEND_API_KEY;
const fromAddress = () => process.env.CONTACT_FROM_EMAIL || "CoveyPay <onboarding@resend.dev>";
export const siteUrl = () => `https://${process.env.CANONICAL_HOST?.trim() || "coveypay.co.za"}`;

/**
 * Sends your reply to the person who wrote in. Replies to it come back to
 * CONTACT_TO_EMAIL (your mailbox). Returns the delivery result; never throws.
 */
export async function sendReplyEmail(input: {
  to: string;
  name: string;
  body: string;
  original: string;
  topic: string;
  sentAt: string;
  /** For enquiries that came in by email: keeps the reply in the same thread. */
  subject?: string | null;
  inReplyTo?: string | null;
}): Promise<{ status: "SENT" | "FAILED" | "NOT_CONFIGURED"; error: string | null }> {
  const key = process.env.RESEND_API_KEY;
  if (!key) return { status: "NOT_CONFIGURED", error: null };
  const replyTo = process.env.CONTACT_TO_EMAIL?.split(",")[0]?.trim();
  const when = new Date(input.sentAt).toLocaleDateString("en-ZA", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Johannesburg" });
  const quoted = input.original
    .split("\n")
    .map((l) => `> ${l}`)
    .join("\n");
  const text = `${input.body}\n\n--\nCoveyPay · ${siteUrl().replace("https://", "")}\n\nOn ${when}, ${input.name} wrote:\n${quoted}`;
  const html = `<div style="font-family:sans-serif;font-size:15px;line-height:1.5;white-space:pre-wrap">${esc(input.body)}</div>
<p style="font-family:sans-serif;font-size:13px;color:#64748b;margin-top:24px">CoveyPay · <a href="${siteUrl()}">${siteUrl().replace("https://", "")}</a></p>
<p style="font-family:sans-serif;font-size:13px;color:#64748b">On ${esc(when)}, ${esc(input.name)} wrote:</p>
<blockquote style="font-family:sans-serif;font-size:13px;color:#475569;border-left:3px solid #cbd5e1;margin:0;padding-left:12px;white-space:pre-wrap">${esc(input.original)}</blockquote>`;
  try {
    const r = await fetch(`${resendApi()}/emails`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: fromAddress(),
        to: [input.to],
        ...(replyTo && { reply_to: replyTo }),
        subject: input.subject ? (/^re:/i.test(input.subject) ? input.subject : `Re: ${input.subject}`) : `Re: your CoveyPay enquiry (${input.topic})`,
        ...(input.inReplyTo && { headers: { "In-Reply-To": input.inReplyTo, References: input.inReplyTo } }),
        text,
        html,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!r.ok) {
      const detail = (await r.text()).slice(0, 300);
      console.error("[contact] reply email failed:", r.status, detail);
      let msg = `Email service said ${r.status}.`;
      try {
        const j = JSON.parse(detail) as { message?: string };
        if (j.message) msg = j.message;
      } catch {
        /* not JSON: keep the status-code message */
      }
      return { status: "FAILED", error: msg.slice(0, 300) };
    }
    return { status: "SENT", error: null };
  } catch (err) {
    return { status: "FAILED", error: (err as Error).message.slice(0, 300) };
  }
}

/** Resend's API (overridable for local tests). */
export const resendApi = () => process.env.RESEND_API_BASE || "https://api.resend.com";
