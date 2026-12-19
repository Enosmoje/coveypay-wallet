import "server-only";
import { adminClient, supabaseConfigured } from "@/lib/supabase/server";
import { clientKey } from "@/lib/rateLimit";
import { sha256 } from "@/lib/partner/core";

/**
 * Honeypots, tripwires and the "shadow block".
 *
 * Decoys (database functions and a fake credentials table, plus a few fake API
 * routes here) are things no real user or CoveyPay code ever touches. When one
 * is tripped we record it, block the IP for 24 hours (mobile networks share
 * IPs, so never longer) and, if someone is signed in, block their account
 * until an admin lifts it. A blocked caller isn't told: requests slow down and
 * fail with a believable "try again" error.
 *
 * NEVER gated: Safety PIN / duress, guardian alerts, check-in, partner Safety
 * API calls and sign-in. A false positive must not silence a real emergency.
 */

export type TripKind = "decoy_route" | "honeytoken_used" | "decoy_function" | "honeytoken";

const on = () => supabaseConfigured();
type Mem = { events: { at: string; source: string; kind: string; detail: string; actor: string | null; ip: string | null }[]; actors: Map<string, number | null>; ips: Map<string, number> };
const mem: Mem = ((globalThis as { __cpTraps?: Mem }).__cpTraps ??= { events: [], actors: new Map(), ips: new Map() });

const IP_BLOCK_MS = 24 * 3600_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const jitter = () => 1000 + Math.random() * 1000; // ~1–2 s, like a slow server

/** Records a trip from an app decoy and blocks the IP (and the account, if signed in). Never throws. */
export async function recordTrip(req: Request, kind: TripKind, detail: string, actor: string | null = null) {
  const ip = clientKey(req);
  const ua = req.headers.get("user-agent")?.slice(0, 300) ?? null;
  try {
    if (!on()) {
      mem.events.unshift({ at: new Date().toISOString(), source: "app", kind, detail, actor, ip });
      mem.events.length = Math.min(mem.events.length, 500);
      if (ip !== "local") mem.ips.set(ip, Date.now() + IP_BLOCK_MS);
      if (actor) mem.actors.set(actor, null);
      cache.clear();
      return;
    }
    const db = adminClient();
    // At most 30 rows per IP per 10 minutes (one prober can't flood the log).
    const { count } = await db
      .from("security_events")
      .select("id", { count: "exact", head: true })
      .eq("ip", ip)
      .gte("at", new Date(Date.now() - 600_000).toISOString());
    if ((count ?? 0) < 30) {
      await db.from("security_events").insert({ source: "app", kind, detail: detail.slice(0, 300), actor, ip: ip.slice(0, 64), user_agent: ua });
    }
    if (ip !== "local") {
      const until = new Date(Date.now() + IP_BLOCK_MS).toISOString();
      await db.from("blocked_ips").upsert({ ip: ip.slice(0, 64), reason: `${kind}: ${detail}`.slice(0, 300), expires_at: until, at: new Date().toISOString() }, { onConflict: "ip" });
    }
    if (actor) {
      await db.from("blocked_actors").upsert({ actor, reason: `${kind}: ${detail}`.slice(0, 300) }, { onConflict: "actor", ignoreDuplicates: true });
    }
    cache.clear();
  } catch (e) {
    console.error("[traps] record failed:", (e as Error).message);
  }
}

// ---------- checks (cached 30 s per instance so pages stay fast) ----------

const cache = new Map<string, { blocked: boolean; until: number }>();
async function lookup(kind: "ip" | "actor", value: string): Promise<boolean> {
  const k = `${kind}:${value}`;
  const hit = cache.get(k);
  if (hit && hit.until > Date.now()) return hit.blocked;
  let blocked = false;
  try {
    if (!on()) {
      const exp = kind === "ip" ? mem.ips.get(value) : mem.actors.get(value);
      blocked = kind === "ip" ? !!exp && exp > Date.now() : mem.actors.has(value) && (exp === null || (exp ?? 0) > Date.now());
    } else {
      const table = kind === "ip" ? "blocked_ips" : "blocked_actors";
      const { data } = await adminClient().from(table).select("expires_at").eq(kind === "ip" ? "ip" : "actor", value).maybeSingle<{ expires_at: string | null }>();
      blocked = !!data && (data.expires_at === null || Date.parse(data.expires_at) > Date.now());
    }
  } catch (e) {
    console.error("[traps] check failed:", (e as Error).message); // fail open: never lock out real users on an outage
  }
  cache.set(k, { blocked, until: Date.now() + 30_000 });
  if (cache.size > 5000) cache.delete(cache.keys().next().value!);
  return blocked;
}

/** The believable failure a blocked caller gets. */
export async function shadowResponse(): Promise<Response> {
  await sleep(jitter());
  return Response.json({ error: "Something went wrong. Please try again in a moment." }, { status: 503, headers: { "Retry-After": "30" } });
}

/** For public endpoints (no account): blocks by IP. Returns a response to send, or null to carry on. */
export async function publicGate(req: Request): Promise<Response | null> {
  const ip = clientKey(req);
  if (ip === "local") return null;
  return (await lookup("ip", ip)) ? shadowResponse() : null;
}

/** For signed-in endpoints: blocks by account only (never by a shared mobile IP). */
export async function accountGate(actor: string | null | undefined): Promise<Response | null> {
  if (!actor) return null;
  return (await lookup("actor", actor)) ? shadowResponse() : null;
}

// ---------- the canary partner key ----------

/** true if the presented key is the canary from the fake credentials table. */
export function isCanaryKey(authorization: string | null): boolean {
  const want = process.env.HONEYTOKEN_KEY_SHA256?.trim();
  const m = authorization?.match(/^Bearer\s+(\S+)$/i);
  return !!want && !!m && sha256(m[1]) === want;
}

// ---------- admin ----------

export type SecurityEvent = { id: number; at: string; source: string; kind: string; detail: string | null; actor: string | null; ip: string | null; user_agent: string | null };

export async function securityOverview() {
  if (!on()) {
    return {
      events: mem.events.map((e, i) => ({ id: i, user_agent: null, ...e })) as SecurityEvent[],
      actors: [...mem.actors.entries()].map(([actor]) => ({ actor, at: "", reason: "", expires_at: null })),
      ips: [...mem.ips.entries()].filter(([, exp]) => exp > Date.now()).map(([ip, exp]) => ({ ip, at: "", reason: "", expires_at: new Date(exp).toISOString() })),
    };
  }
  const db = adminClient();
  const [ev, ac, ips] = await Promise.all([
    db.from("security_events").select("id, at, source, kind, detail, actor, ip, user_agent").order("at", { ascending: false }).limit(100),
    db.from("blocked_actors").select("actor, at, reason, expires_at").order("at", { ascending: false }).limit(100),
    db.from("blocked_ips").select("ip, at, reason, expires_at").gt("expires_at", new Date().toISOString()).order("at", { ascending: false }).limit(100),
  ]);
  return { events: (ev.data ?? []) as SecurityEvent[], actors: ac.data ?? [], ips: ips.data ?? [] };
}

export async function unblock(kind: "ip" | "actor", value: string) {
  cache.clear();
  if (!on()) {
    if (kind === "ip") mem.ips.delete(value);
    else mem.actors.delete(value);
    return;
  }
  await adminClient().from(kind === "ip" ? "blocked_ips" : "blocked_actors").delete().eq(kind === "ip" ? "ip" : "actor", value);
}

// ---------- alerts to the admin (from the minute sweep) ----------

const SIGNAL: Record<string, string> = {
  decoy_function: "Someone called a decoy database function",
  honeytoken: "Someone read the fake credentials table",
  honeytoken_used: "Someone USED the canary API key (it can only come from the fake credentials table)",
  decoy_route: "A decoy API route was called",
};

/**
 * Emails a digest of new trips, at most every 15 minutes. Anonymous hits on
 * decoy routes (internet scanners) are logged but don't trigger an email on
 * their own; database traps, the canary key and signed-in users do.
 */
export async function notifySecurityEvents(): Promise<number> {
  if (!on()) return 0;
  const db = adminClient();
  const { data } = await db.from("security_events").select("id, at, source, kind, detail, actor, ip, user_agent").is("notified_at", null).order("at").limit(200);
  const rows = (data ?? []) as SecurityEvent[];
  if (!rows.length) return 0;
  const urgent = rows.filter((r) => r.kind !== "decoy_route" || r.actor);
  const key = process.env.RESEND_API_KEY;
  const to = process.env.CONTACT_TO_EMAIL;
  if (urgent.length && key && to) {
    const { firstUse } = await import("@/lib/rateLimit");
    if (!(await firstUse("security-email", 15 * 60_000))) return 0; // next digest in a few minutes
    const site = `https://${process.env.CANONICAL_HOST?.trim() || "coveypay.co.za"}`;
    const esc = (s: string | null) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
    const list = rows
      .slice(0, 30)
      .map((r) => `<li><b>${esc(SIGNAL[r.kind] ?? r.kind)}</b>: ${esc(r.detail)}<br><small>${esc(r.at)} · IP ${esc(r.ip)}${r.actor ? ` · account ${esc(r.actor)} (blocked)` : ""}</small></li>`)
      .join("");
    try {
      const res = await fetch(`${process.env.RESEND_API_BASE || "https://api.resend.com"}/emails`, {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from: process.env.CONTACT_FROM_EMAIL || "CoveyPay <onboarding@resend.dev>",
          to: to.split(",").map((s) => s.trim()),
          subject: `CoveyPay security: ${rows.length} tripwire hit${rows.length === 1 ? "" : "s"}`,
          html: `<p style="font-family:sans-serif">Tripwires were hit. The IPs are blocked for 24 hours${rows.some((r) => r.actor) ? " and the signed-in accounts until you lift the block" : ""}. Safety features are never blocked.</p><ul style="font-family:sans-serif;font-size:14px">${list}</ul><p style="font-family:sans-serif"><a href="${site}/admin/security">Open Security in the admin</a></p>`,
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) {
        console.error("[traps] alert email failed:", res.status);
        return 0;
      }
    } catch (e) {
      console.error("[traps] alert email failed:", (e as Error).message);
      return 0;
    }
  }
  await db.from("security_events").update({ notified_at: new Date().toISOString() }).in("id", rows.map((r) => r.id));
  // Housekeeping: old events and expired IP blocks.
  await db.from("security_events").delete().lt("at", new Date(Date.now() - 90 * 86_400_000).toISOString());
  await db.from("blocked_ips").delete().lt("expires_at", new Date().toISOString());
  return rows.length;
}
