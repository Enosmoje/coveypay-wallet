import "server-only";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { after } from "next/server";
import { adminClient, supabaseConfigured } from "@/lib/supabase/server";
import { ApiError, type Body, type Mode } from "./core";

/**
 * Outgoing alerts to partners ("webhooks").
 *
 * When something happens (an incident opens, gets news, or changes status;
 * a customer's check-in is about to run out) CoveyPay POSTs a JSON event to
 * every URL the partner registered for it. Signed the Standard Webhooks way
 * (the same scheme as Svix and Resend), so partners can verify with an
 * off-the-shelf library:
 *
 *   webhook-id:        evt_…            (same on every retry: use it to ignore repeats)
 *   webhook-timestamp: 1765612800       (seconds; reject if more than 5 minutes off)
 *   webhook-signature: v1,<base64 HMAC-SHA256 of "{id}.{timestamp}.{body}">
 *
 * The HMAC key is the base64 part of the secret after "whsec_".
 * Delivery: at once, again after 5 s, then by the minute sweep after
 * 1 min, 5 min, 30 min, 2 h, 6 h and 24 h. Any 2xx counts as delivered.
 */

export const EVENT_TYPES = ["incident.created", "incident.updated", "incident.status_changed", "checkin.reminder_due", "ping"] as const;
export type EventType = (typeof EVENT_TYPES)[number];
const SUBSCRIBABLE = EVENT_TYPES.filter((t) => t !== "ping");

const MAX_WEBHOOKS = 5;
const TIMEOUT_MS = 5_000;
const RETRY_AFTER_S = [5, 60, 300, 1_800, 7_200, 21_600, 86_400];
const MAX_ATTEMPTS = RETRY_AFTER_S.length + 1;

export type WebhookRow = {
  id: string;
  partner_id: string;
  mode: Mode;
  url: string;
  events: string[];
  secret: string;
  enabled: boolean;
  failures: number;
  last_success_at: string | null;
  last_failure_at: string | null;
  created_at: string;
};

type DeliveryRow = {
  id: string;
  webhook_id: string;
  partner_id: string;
  mode: Mode;
  event_id: string;
  event_type: string;
  payload: Record<string, unknown>;
  status: "pending" | "delivered" | "failed";
  attempts: number;
  next_attempt_at: string | null;
  last_status: number | null;
  last_error: string | null;
  created_at: string;
  delivered_at: string | null;
};

type PartnerRef = { id: string; mode: Mode };

// ---------------------------------------------------------------------------
// storage (Supabase, or memory for local demo mode)
// ---------------------------------------------------------------------------

const on = () => supabaseConfigured();
const db = () => adminClient();
const fail = (e: { message: string } | null) => {
  if (e) throw new Error(e.message);
};
type Mem = { hooks: WebhookRow[]; deliveries: DeliveryRow[] };
const mem: Mem = ((globalThis as { __cpHooks?: Mem }).__cpHooks ??= { hooks: [], deliveries: [] });

async function hooksFor(p: PartnerRef): Promise<WebhookRow[]> {
  if (!on()) return mem.hooks.filter((h) => h.partner_id === p.id && h.mode === p.mode);
  const { data, error } = await db().from("partner_webhooks").select("*").eq("partner_id", p.id).eq("mode", p.mode).order("created_at").returns<WebhookRow[]>();
  fail(error);
  return data ?? [];
}

async function hookById(p: PartnerRef, id: string): Promise<WebhookRow> {
  const h = (await hooksFor(p)).find((x) => x.id === id);
  if (!h) throw new ApiError(404, "webhook_not_found", "No webhook with that id.");
  return h;
}

async function insertDeliveries(rows: DeliveryRow[]) {
  if (!rows.length) return;
  if (!on()) {
    mem.deliveries.push(...rows);
    if (mem.deliveries.length > 5_000) mem.deliveries.splice(0, 1_000);
    return;
  }
  const { error } = await db().from("partner_webhook_deliveries").insert(rows);
  fail(error);
}

async function saveDelivery(d: DeliveryRow, hook: WebhookRow, ok: boolean) {
  const nowIso = new Date().toISOString();
  const hookPatch = ok ? { failures: 0, last_success_at: nowIso } : { failures: hook.failures + 1, last_failure_at: nowIso };
  if (!on()) {
    const m = mem.deliveries.find((x) => x.id === d.id);
    if (m) Object.assign(m, d);
    const h = mem.hooks.find((x) => x.id === hook.id);
    if (h) Object.assign(h, hookPatch);
    return;
  }
  const { id, ...rest } = d;
  await db().from("partner_webhook_deliveries").update(rest).eq("id", id);
  await db().from("partner_webhooks").update(hookPatch).eq("id", hook.id);
}

// ---------------------------------------------------------------------------
// URL safety: only public HTTPS endpoints (no internal addresses)
// ---------------------------------------------------------------------------

// Local tests only; never set on Vercel.
const allowInsecure = () => process.env.WEBHOOK_ALLOW_INSECURE === "1";

function privateIp(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) {
    const [a, b] = ip.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224;
  }
  if (v === 6) {
    const s = ip.toLowerCase();
    if (s.startsWith("::ffff:")) return privateIp(s.slice(7));
    return s === "::" || s === "::1" || s.startsWith("fc") || s.startsWith("fd") || s.startsWith("fe80");
  }
  return true;
}

function parseUrl(raw: unknown): URL {
  if (typeof raw !== "string" || raw.length > 500) throw new ApiError(400, "invalid_request", "`url` must be an https:// address (up to 500 characters).", { field: "url" });
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new ApiError(400, "invalid_request", "`url` is not a valid address.", { field: "url" });
  }
  if (!allowInsecure()) {
    if (u.protocol !== "https:") throw new ApiError(400, "invalid_request", "Webhook URLs must use https://.", { field: "url" });
    if (u.port && u.port !== "443") throw new ApiError(400, "invalid_request", "Webhook URLs must use the standard https port (443).", { field: "url" });
    if (u.username || u.password) throw new ApiError(400, "invalid_request", "Don't put credentials in the URL; verify our signature instead.", { field: "url" });
    const host = u.hostname.replace(/^\[|\]$/g, "");
    if (isIP(host) ? privateIp(host) : /(^|\.)(localhost|local|internal|lan)$/i.test(host)) {
      throw new ApiError(400, "invalid_request", "Webhook URLs must be public internet addresses.", { field: "url" });
    }
  }
  return u;
}

/** Checked again at delivery time: the name could now point somewhere internal. */
async function resolvesPublic(u: URL): Promise<boolean> {
  if (allowInsecure()) return true;
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host)) return !privateIp(host);
  try {
    const addrs = await lookup(host, { all: true });
    return addrs.length > 0 && addrs.every((a) => !privateIp(a.address));
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// API: manage endpoints
// ---------------------------------------------------------------------------

export function webhookJson(h: WebhookRow, opts: { withSecret?: boolean } = {}) {
  return {
    object: "webhook",
    id: h.id,
    url: h.url,
    events: h.events,
    enabled: h.enabled,
    livemode: h.mode === "live",
    consecutive_failures: h.failures,
    last_success_at: h.last_success_at,
    last_failure_at: h.last_failure_at,
    created_at: h.created_at,
    ...(opts.withSecret && { secret: h.secret }),
  };
}

function parseEvents(raw: unknown): string[] {
  if (raw === undefined) return ["*"];
  if (!Array.isArray(raw) || !raw.length || raw.some((e) => typeof e !== "string")) {
    throw new ApiError(400, "invalid_request", `\`events\` is a list of event types: ${SUBSCRIBABLE.join(", ")}, or ["*"] for all.`, { field: "events" });
  }
  const list = [...new Set(raw as string[])];
  if (list.includes("*")) return ["*"];
  const bad = list.find((e) => !(SUBSCRIBABLE as readonly string[]).includes(e));
  if (bad) throw new ApiError(400, "invalid_request", `Unknown event type \`${bad}\`. Use: ${SUBSCRIBABLE.join(", ")}.`, { field: "events" });
  return list;
}

export async function createWebhook(p: PartnerRef, b: Body) {
  const url = parseUrl(b.url).toString();
  const events = parseEvents(b.events);
  const existing = await hooksFor(p);
  if (existing.length >= MAX_WEBHOOKS) throw new ApiError(400, "invalid_request", `Up to ${MAX_WEBHOOKS} webhooks per key mode. Delete one first.`);
  if (existing.some((h) => h.url === url)) throw new ApiError(409, "conflict", "That URL is already registered.");
  const row: WebhookRow = {
    id: `wh_${randomBytes(10).toString("hex")}`,
    partner_id: p.id,
    mode: p.mode,
    url,
    events,
    secret: `whsec_${randomBytes(24).toString("base64")}`,
    enabled: true,
    failures: 0,
    last_success_at: null,
    last_failure_at: null,
    created_at: new Date().toISOString(),
  };
  if (!on()) mem.hooks.push(row);
  else {
    const { error } = await db().from("partner_webhooks").insert(row);
    fail(error);
  }
  return webhookJson(row, { withSecret: true });
}

export async function listWebhooks(p: PartnerRef) {
  return (await hooksFor(p)).map((h) => webhookJson(h));
}

export async function deleteWebhook(p: PartnerRef, id: string) {
  await hookById(p, id);
  if (!on()) {
    mem.hooks = mem.hooks.filter((h) => h.id !== id);
    mem.deliveries = mem.deliveries.filter((d) => d.webhook_id !== id);
    return;
  }
  const { error } = await db().from("partner_webhooks").delete().eq("id", id).eq("partner_id", p.id);
  fail(error);
}

export async function listDeliveries(p: PartnerRef, id: string) {
  await hookById(p, id);
  let rows: DeliveryRow[];
  if (!on()) rows = mem.deliveries.filter((d) => d.webhook_id === id).sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 25);
  else {
    const { data, error } = await db().from("partner_webhook_deliveries").select("*").eq("webhook_id", id).order("created_at", { ascending: false }).limit(25).returns<DeliveryRow[]>();
    fail(error);
    rows = data ?? [];
  }
  return rows.map((d) => ({
    object: "webhook_delivery",
    id: d.id,
    event_id: d.event_id,
    event_type: d.event_type,
    status: d.status,
    attempts: d.attempts,
    last_status_code: d.last_status,
    last_error: d.last_error,
    next_attempt_at: d.status === "pending" ? d.next_attempt_at : null,
    created_at: d.created_at,
    delivered_at: d.delivered_at,
  }));
}

/** Sends a ping to one endpoint now and reports what happened. */
export async function testWebhook(p: PartnerRef, id: string) {
  const hook = await hookById(p, id);
  const ev = event(p, "ping", { message: "Test event from CoveyPay. If you can read this, your endpoint works." });
  const d = deliveryFor(hook, ev);
  await insertDeliveries([d]);
  const r = await attempt(d, hook);
  return { object: "webhook_test", webhook_id: id, event_id: ev.id, delivered: r.ok, status_code: r.status, error: r.error };
}

// ---------------------------------------------------------------------------
// emitting and delivering
// ---------------------------------------------------------------------------

type Event = { id: string; type: EventType; created_at: string; livemode: boolean; data: Record<string, unknown> };

const event = (p: PartnerRef, type: EventType, data: Record<string, unknown>): Event => ({
  id: `evt_${randomBytes(12).toString("hex")}`,
  type,
  created_at: new Date().toISOString(),
  livemode: p.mode === "live",
  data,
});

const deliveryFor = (h: WebhookRow, ev: Event): DeliveryRow => ({
  id: randomUUID(),
  webhook_id: h.id,
  partner_id: h.partner_id,
  mode: h.mode,
  event_id: ev.id,
  event_type: ev.type,
  payload: ev as unknown as Record<string, unknown>,
  status: "pending",
  attempts: 0,
  next_attempt_at: new Date().toISOString(),
  last_status: null,
  last_error: null,
  created_at: ev.created_at,
  delivered_at: null,
});

export function sign(secret: string, id: string, timestamp: number, body: string) {
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  return `v1,${createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest("base64")}`;
}

/** One delivery attempt; updates the row with the outcome and the next retry. */
async function attempt(d: DeliveryRow, hook: WebhookRow): Promise<{ ok: boolean; status: number | null; error: string | null }> {
  const body = JSON.stringify(d.payload);
  const ts = Math.floor(Date.now() / 1000);
  let status: number | null = null;
  let error: string | null = null;
  try {
    const u = new URL(hook.url);
    if (!(await resolvesPublic(u))) throw new Error("URL no longer points to a public address");
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
      const r = await fetch(u, {
        method: "POST",
        redirect: "manual",
        signal: ctrl.signal,
        headers: {
          "content-type": "application/json",
          "user-agent": "CoveyPay-Webhooks/1.0 (+https://coveypay.co.za/developers/reference)",
          "webhook-id": d.event_id,
          "webhook-timestamp": String(ts),
          "webhook-signature": sign(hook.secret, d.event_id, ts, body),
        },
        body,
      });
      status = r.status;
      await r.body?.cancel().catch(() => {});
      if (status < 200 || status > 299) error = `HTTP ${status}`;
    } finally {
      clearTimeout(t);
    }
  } catch (e) {
    error = (e as Error).name === "AbortError" ? `No answer within ${TIMEOUT_MS / 1000} s` : (e as Error).message.slice(0, 200);
  }
  const ok = error === null;
  d.attempts += 1;
  d.last_status = status;
  d.last_error = error;
  if (ok) {
    d.status = "delivered";
    d.delivered_at = new Date().toISOString();
    d.next_attempt_at = null;
  } else if (d.attempts >= MAX_ATTEMPTS) {
    d.status = "failed";
    d.next_attempt_at = null;
  } else {
    d.next_attempt_at = new Date(Date.now() + RETRY_AFTER_S[d.attempts - 1] * 1000).toISOString();
  }
  await saveDelivery(d, hook, ok).catch((e) => console.error("[webhooks] save failed:", (e as Error).message));
  return { ok, status, error };
}

/**
 * Queues an event for every endpoint that wants it and starts delivering
 * right after the response (first try, then one quick retry after 5 s).
 * Never throws: alerts to guardians must not depend on a partner's server.
 */
export async function emit(p: PartnerRef, type: Exclude<EventType, "ping">, data: Record<string, unknown>): Promise<string | null> {
  try {
    const hooks = (await hooksFor(p)).filter((h) => h.enabled && (h.events.includes("*") || h.events.includes(type)));
    if (!hooks.length) return null;
    const ev = event(p, type, data);
    const pairs = hooks.map((h) => ({ h, d: deliveryFor(h, ev) }));
    await insertDeliveries(pairs.map((x) => x.d));
    after(async () => {
      await Promise.all(
        pairs.map(async ({ h, d }) => {
          const r = await attempt(d, h);
          if (!r.ok && d.status === "pending") {
            await new Promise((res) => setTimeout(res, RETRY_AFTER_S[0] * 1000));
            await attempt(d, h);
          }
        }),
      );
    });
    return ev.id;
  } catch (e) {
    console.error("[webhooks] emit failed:", (e as Error).message);
    return null;
  }
}

/** Retries due deliveries (called every minute by pg_cron). */
export async function runWebhookSweep(limit = 100): Promise<{ due: number; delivered: number; failed: number }> {
  const nowIso = new Date().toISOString();
  // A first try that never ran (the function stopped early) is picked up after 2 minutes.
  const stale = new Date(Date.now() - 120_000).toISOString();
  let due: DeliveryRow[];
  if (!on()) due = mem.deliveries.filter((d) => d.status === "pending" && d.next_attempt_at! <= nowIso && (d.attempts > 0 || d.created_at < stale)).slice(0, limit);
  else {
    const { data, error } = await db()
      .from("partner_webhook_deliveries")
      .select("*")
      .eq("status", "pending")
      .lte("next_attempt_at", nowIso)
      .or(`attempts.gt.0,created_at.lt.${stale}`)
      .order("next_attempt_at")
      .limit(limit)
      .returns<DeliveryRow[]>();
    fail(error);
    due = data ?? [];
    // Old history goes after 30 days.
    await db().from("partner_webhook_deliveries").delete().lt("created_at", new Date(Date.now() - 30 * 86_400_000).toISOString()).neq("status", "pending");
  }
  let delivered = 0,
    failed = 0;
  for (const d of due) {
    // Claim it: push the next try out so an overlapping sweep skips it.
    if (on()) {
      const { data } = await db()
        .from("partner_webhook_deliveries")
        .update({ next_attempt_at: new Date(Date.now() + 120_000).toISOString() })
        .eq("id", d.id)
        .eq("attempts", d.attempts)
        .eq("status", "pending")
        .select("id");
      if (!data?.length) continue;
    }
    const hook = on()
      ? (await db().from("partner_webhooks").select("*").eq("id", d.webhook_id).maybeSingle<WebhookRow>()).data
      : (mem.hooks.find((h) => h.id === d.webhook_id) ?? null);
    if (!hook) continue;
    const r = await attempt(d, hook);
    if (r.ok) delivered++;
    else if (d.status === "failed") failed++;
  }
  return { due: due.length, delivered, failed };
}
