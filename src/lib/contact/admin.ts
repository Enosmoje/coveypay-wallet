import "server-only";
import { randomUUID } from "node:crypto";
import { adminClient, supabaseConfigured } from "@/lib/supabase/server";
import { contactMem } from "./store";
import type { Topic } from "./topics";

/** Reading and answering business enquiries (admin only: callers check access). */

export const STATUSES = ["NEW", "REPLIED", "CLOSED", "SPAM"] as const;
export type Status = (typeof STATUSES)[number];

export type Message = {
  id: string;
  topic: Topic;
  name: string;
  email: string;
  company: string | null;
  role: string | null;
  phone: string | null;
  message: string;
  status: Status;
  emailed: boolean;
  read_at: string | null;
  replied_at: string | null;
  created_at: string;
  source: "FORM" | "EMAIL";
  subject: string | null;
  email_message_id: string | null;
};

export type Reply = {
  id: string;
  message_id: string;
  body: string;
  sent_by: string;
  email_status: "SENT" | "FAILED" | "NOT_CONFIGURED";
  email_error: string | null;
  created_at: string;
};

const COLS = "id, topic, name, email, company, role, phone, message, status, emailed, read_at, replied_at, created_at, source, subject, email_message_id";
const on = () => supabaseConfigured();
const fail = (e: { message: string } | null) => {
  if (e) throw new Error(e.message);
};

export async function listMessages(status: Status | "ALL"): Promise<{ rows: Message[]; counts: Record<Status | "UNREAD", number> }> {
  let rows: Message[];
  let all: { status: Status; read_at: string | null }[];
  if (!on()) {
    const mem = contactMem().messages;
    all = mem;
    rows = mem.filter((m) => status === "ALL" || m.status === status);
  } else {
    let q = adminClient().from("contact_messages").select(COLS).order("created_at", { ascending: false }).limit(200);
    if (status !== "ALL") q = q.eq("status", status);
    const [r, c] = await Promise.all([q.returns<Message[]>(), adminClient().from("contact_messages").select("status, read_at").limit(5000)]);
    fail(r.error);
    fail(c.error);
    rows = r.data ?? [];
    all = (c.data ?? []) as { status: Status; read_at: string | null }[];
  }
  const counts = { NEW: 0, REPLIED: 0, CLOSED: 0, SPAM: 0, UNREAD: 0 };
  for (const m of all) {
    counts[m.status]++;
    if (!m.read_at && m.status !== "SPAM") counts.UNREAD++;
  }
  rows.sort((a, b) => b.created_at.localeCompare(a.created_at));
  return { rows, counts };
}

export async function getMessage(id: string): Promise<{ message: Message; replies: Reply[] } | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  if (!on()) {
    const mem = contactMem();
    const message = mem.messages.find((m) => m.id === id);
    return message ? { message, replies: mem.replies.filter((r) => r.message_id === id) } : null;
  }
  const [m, r] = await Promise.all([
    adminClient().from("contact_messages").select(COLS).eq("id", id).maybeSingle<Message>(),
    adminClient().from("contact_replies").select("*").eq("message_id", id).order("created_at").returns<Reply[]>(),
  ]);
  fail(m.error);
  fail(r.error);
  return m.data ? { message: m.data, replies: r.data ?? [] } : null;
}

export async function markRead(id: string) {
  const now = new Date().toISOString();
  if (!on()) {
    const m = contactMem().messages.find((x) => x.id === id);
    if (m && !m.read_at) m.read_at = now;
    return;
  }
  await adminClient().from("contact_messages").update({ read_at: now }).eq("id", id).is("read_at", null);
}

export async function setStatus(id: string, status: Status) {
  if (!on()) {
    const m = contactMem().messages.find((x) => x.id === id);
    if (m) m.status = status;
    return !!m;
  }
  const { data, error } = await adminClient().from("contact_messages").update({ status }).eq("id", id).select("id");
  fail(error);
  return !!data?.length;
}

export async function deleteMessage(id: string) {
  if (!on()) {
    const mem = contactMem();
    mem.messages = mem.messages.filter((m) => m.id !== id);
    mem.replies = mem.replies.filter((r) => r.message_id !== id);
    return;
  }
  fail((await adminClient().from("contact_messages").delete().eq("id", id)).error);
}

export async function saveReply(r: Omit<Reply, "id" | "created_at">): Promise<Reply> {
  const now = new Date().toISOString();
  const markReplied = r.email_status === "SENT";
  if (!on()) {
    const mem = contactMem();
    const row = { ...r, id: randomUUID(), created_at: now };
    mem.replies.push(row);
    const m = mem.messages.find((x) => x.id === r.message_id);
    if (m && markReplied) Object.assign(m, { status: "REPLIED", replied_at: now, read_at: m.read_at ?? now });
    return row;
  }
  const { data, error } = await adminClient().from("contact_replies").insert(r).select("*").single<Reply>();
  fail(error);
  if (markReplied) await adminClient().from("contact_messages").update({ status: "REPLIED", replied_at: now }).eq("id", r.message_id);
  return data!;
}

export async function unreadCount(): Promise<number> {
  if (!on()) return contactMem().messages.filter((m) => !m.read_at && m.status !== "SPAM").length;
  const { count, error } = await adminClient()
    .from("contact_messages")
    .select("id", { count: "exact", head: true })
    .is("read_at", null)
    .neq("status", "SPAM");
  fail(error);
  return count ?? 0;
}

/** Other messages from the same address (newest first), to see the whole conversation. */
export async function otherFrom(email: string, excludeId: string): Promise<Pick<Message, "id" | "subject" | "message" | "created_at" | "status" | "source">[]> {
  if (!on()) {
    return contactMem()
      .messages.filter((m) => m.email.toLowerCase() === email.toLowerCase() && m.id !== excludeId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, 10);
  }
  const { data, error } = await adminClient()
    .from("contact_messages")
    .select("id, subject, message, created_at, status, source")
    .ilike("email", email.replace(/[%_\\]/g, (c) => "\\" + c))
    .neq("id", excludeId)
    .order("created_at", { ascending: false })
    .limit(10);
  fail(error);
  return (data ?? []) as Pick<Message, "id" | "subject" | "message" | "created_at" | "status" | "source">[];
}
