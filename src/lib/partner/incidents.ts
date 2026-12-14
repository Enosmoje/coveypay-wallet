import "server-only";
import { randomBytes } from "node:crypto";
import { adminClient, supabaseConfigured } from "@/lib/supabase/server";
import type { GeoPoint } from "@/lib/safety/location";
import { ApiError, str, type Body, type Mode, type Partner } from "./core";
import type { CustomerRow } from "./store";
import { emit } from "./webhooks";

/**
 * Incidents: one record per emergency, for the partner's control room.
 *
 * CoveyPay opens an incident when a silent trigger fires (Safety PIN, missed
 * check-in, unusual spending) and adds to it as things happen (payments tried
 * in safety mode, new locations, the customer unlocking normally). A customer
 * has at most one open incident; news goes onto it. The control room moves it
 * forward (acknowledged → dispatched → on_scene → closed) and the customer's
 * guardians hear about each step. CoveyPay never dispatches anyone itself.
 */

export const INCIDENT_TYPES = ["DURESS", "CHECKIN_MISSED", "ANOMALY"] as const;
export type IncidentType = (typeof INCIDENT_TYPES)[number];
export const STATUSES = ["open", "acknowledged", "dispatched", "on_scene", "closed"] as const;
export type IncidentStatus = (typeof STATUSES)[number];
export const OUTCOMES = ["safe", "false_alarm", "referred_to_saps", "other"] as const;
export type Outcome = (typeof OUTCOMES)[number];

export type TimelineEntry = { at: string; event: string; text: string; by: "coveypay" | "partner" };
export type TrailPoint = { lat: number; lng: number; accuracy_m: number | null; at: string };

export type IncidentRow = {
  id: string;
  partner_id: string;
  mode: Mode;
  customer_ref: string;
  owner_key: string;
  first_name: string;
  type: IncidentType;
  status: IncidentStatus;
  title: string;
  timeline: TimelineEntry[];
  locations: TrailPoint[];
  responder: { name: string | null; reference: string | null } | null;
  outcome: Outcome | null;
  version: number;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
};

const MAX_TIMELINE = 200;
const MAX_TRAIL = 100;
const on = () => supabaseConfigured();
const db = () => adminClient();
const fail = (e: { message: string } | null) => {
  if (e) throw new Error(e.message);
};
type Mem = { incidents: IncidentRow[] };
const mem: Mem = ((globalThis as { __cpIncidents?: Mem }).__cpIncidents ??= { incidents: [] });

export function incidentJson(i: IncidentRow) {
  const last = i.locations.at(-1) ?? null;
  return {
    object: "incident",
    id: i.id,
    type: i.type,
    status: i.status,
    title: i.title,
    livemode: i.mode === "live",
    customer: { ref: i.customer_ref, first_name: i.first_name },
    last_location: last,
    location_trail: i.locations,
    timeline: i.timeline,
    responder: i.responder,
    outcome: i.outcome,
    created_at: i.created_at,
    updated_at: i.updated_at,
    closed_at: i.closed_at,
  };
}

// ---------- storage ----------

async function openFor(partnerId: string, mode: Mode, ref: string): Promise<IncidentRow | null> {
  if (!on()) return mem.incidents.find((i) => i.partner_id === partnerId && i.mode === mode && i.customer_ref === ref && i.status !== "closed") ?? null;
  const { data, error } = await db()
    .from("partner_incidents")
    .select("*")
    .eq("partner_id", partnerId)
    .eq("mode", mode)
    .eq("customer_ref", ref)
    .neq("status", "closed")
    .maybeSingle<IncidentRow>();
  fail(error);
  return data;
}

/** null if another incident is already open for this customer. */
async function insert(row: IncidentRow): Promise<IncidentRow | null> {
  if (!on()) {
    if (mem.incidents.some((i) => i.partner_id === row.partner_id && i.mode === row.mode && i.customer_ref === row.customer_ref && i.status !== "closed")) return null;
    mem.incidents.push(row);
    return { ...row };
  }
  const { data, error } = await db().from("partner_incidents").insert(row).select("*").single<IncidentRow>();
  if (error?.code === "23505") return null;
  fail(error);
  return data;
}

/** Compare-and-set on `version`: null if someone else changed it first. */
async function save(i: IncidentRow, patch: Partial<IncidentRow>): Promise<IncidentRow | null> {
  const next = { ...patch, version: i.version + 1, updated_at: new Date().toISOString() };
  if (!on()) {
    const m = mem.incidents.find((x) => x.id === i.id);
    if (!m || m.version !== i.version) return null;
    Object.assign(m, next);
    return { ...m };
  }
  const { data, error } = await db().from("partner_incidents").update(next).eq("id", i.id).eq("version", i.version).select("*").maybeSingle<IncidentRow>();
  fail(error);
  return data;
}

async function byId(p: Partner, id: string): Promise<IncidentRow> {
  if (!/^inc_[a-f0-9]{20}$/.test(id)) throw new ApiError(404, "incident_not_found", "No incident with that id.");
  let row: IncidentRow | null;
  if (!on()) row = mem.incidents.find((i) => i.id === id && i.partner_id === p.id && i.mode === p.mode) ?? null;
  else {
    const { data, error } = await db().from("partner_incidents").select("*").eq("id", id).eq("partner_id", p.id).eq("mode", p.mode).maybeSingle<IncidentRow>();
    fail(error);
    row = data;
  }
  if (!row) throw new ApiError(404, "incident_not_found", "No incident with that id.");
  return row;
}

// ---------- CoveyPay side: open / add news ----------

const point = (l: GeoPoint, at: string): TrailPoint => ({ lat: l.lat, lng: l.lng, accuracy_m: l.accuracyM, at });
const capped = <T>(a: T[], n: number) => (a.length > n ? a.slice(a.length - n) : a);

/**
 * Records something that happened to a customer. Opens an incident of `type`
 * unless one is already open (then the news goes onto it). `onlyIfOpen`: add
 * to an open incident but never start one (e.g. "unlocked normally").
 * Emits incident.created or incident.updated. Never throws.
 */
export async function recordIncidentEvent(
  p: Pick<Partner, "id" | "mode">,
  c: Pick<CustomerRow, "ref" | "owner_key" | "first_name">,
  e: { type: IncidentType; title: string; event: string; text: string; location?: GeoPoint | null; onlyIfOpen?: boolean },
): Promise<IncidentRow | null> {
  try {
    const at = new Date().toISOString();
    const entry: TimelineEntry = { at, event: e.event, text: e.text, by: "coveypay" };
    for (let tries = 0; tries < 4; tries++) {
      const open = await openFor(p.id, p.mode, c.ref);
      if (open) {
        const saved = await save(open, {
          timeline: capped([...open.timeline, entry], MAX_TIMELINE),
          ...(e.location && { locations: capped([...open.locations, point(e.location, at)], MAX_TRAIL) }),
        });
        if (!saved) continue;
        await emit(p, "incident.updated", { incident: incidentJson(saved), change: entry });
        return saved;
      }
      if (e.onlyIfOpen) return null;
      const row: IncidentRow = {
        id: `inc_${randomBytes(10).toString("hex")}`,
        partner_id: p.id,
        mode: p.mode,
        customer_ref: c.ref,
        owner_key: c.owner_key,
        first_name: c.first_name,
        type: e.type,
        status: "open",
        title: e.title.slice(0, 160),
        timeline: [entry],
        locations: e.location ? [point(e.location, at)] : [],
        responder: null,
        outcome: null,
        version: 1,
        created_at: at,
        updated_at: at,
        closed_at: null,
      };
      const made = await insert(row);
      if (!made) continue;
      await emit(p, "incident.created", { incident: incidentJson(made) });
      return made;
    }
    console.error("[incidents] gave up recording an event after retries");
    return null;
  } catch (err) {
    console.error("[incidents] record failed:", (err as Error).message);
    return null;
  }
}

// ---------- partner side: read and move forward ----------

export async function listIncidents(p: Partner, q: URLSearchParams) {
  const status = q.get("status") ?? "open";
  if (!["open", "closed", "all"].includes(status)) throw new ApiError(400, "invalid_request", "`status` is open (not closed yet), closed or all.", { field: "status" });
  const ref = q.get("customer_ref");
  const limit = Math.min(100, Math.max(1, Number(q.get("limit") ?? 50) || 50));
  let rows: IncidentRow[];
  if (!on()) {
    rows = mem.incidents
      .filter((i) => i.partner_id === p.id && i.mode === p.mode && (!ref || i.customer_ref === ref))
      .filter((i) => status === "all" || (status === "closed" ? i.status === "closed" : i.status !== "closed"))
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
      .slice(0, limit);
  } else {
    let query = db().from("partner_incidents").select("*").eq("partner_id", p.id).eq("mode", p.mode);
    if (ref) query = query.eq("customer_ref", ref);
    if (status === "open") query = query.neq("status", "closed");
    if (status === "closed") query = query.eq("status", "closed");
    const { data, error } = await query.order("updated_at", { ascending: false }).limit(limit).returns<IncidentRow[]>();
    fail(error);
    rows = data ?? [];
  }
  return rows.map(incidentJson);
}

export async function getIncident(p: Partner, id: string) {
  return incidentJson(await byId(p, id));
}

const STEP_TEXT: Record<Exclude<IncidentStatus, "open">, string> = {
  acknowledged: "Control room received the alert",
  dispatched: "Responders dispatched",
  on_scene: "Responders on scene",
  closed: "Incident closed",
};
export const OUTCOME_TEXT: Record<Outcome, string> = {
  safe: "the person is safe",
  false_alarm: "it was a false alarm",
  referred_to_saps: "it was handed to SAPS",
  other: "see the notes",
};

/**
 * The control room's update: a new status (forward only), a note, the
 * responder's name and reference, and an outcome when closing.
 * Returns the incident and what changed, for the guardian message.
 */
export async function updateIncident(p: Partner, id: string, b: Body) {
  const statusRaw = b.status;
  if (statusRaw !== undefined && (typeof statusRaw !== "string" || !(STATUSES as readonly string[]).includes(statusRaw) || statusRaw === "open")) {
    throw new ApiError(400, "invalid_request", "`status` is acknowledged, dispatched, on_scene or closed.", { field: "status" });
  }
  const status = statusRaw as Exclude<IncidentStatus, "open"> | undefined;
  const note = str(b, "note", { max: 500 });
  let responder: { name: string | null; reference: string | null } | undefined;
  if (b.responder !== undefined) {
    if (!b.responder || typeof b.responder !== "object" || Array.isArray(b.responder)) {
      throw new ApiError(400, "invalid_request", "`responder` is { name?, reference? }.", { field: "responder" });
    }
    const r = b.responder as Body;
    responder = { name: str(r, "name", { max: 80 }) ?? null, reference: str(r, "reference", { max: 64 }) ?? null };
  }
  const outcomeRaw = b.outcome;
  if (outcomeRaw !== undefined && (typeof outcomeRaw !== "string" || !(OUTCOMES as readonly string[]).includes(outcomeRaw))) {
    throw new ApiError(400, "invalid_request", `\`outcome\` is one of ${OUTCOMES.join(", ")}.`, { field: "outcome" });
  }
  const outcome = outcomeRaw as Outcome | undefined;
  if (status === "closed" && !outcome) throw new ApiError(400, "invalid_request", "Closing needs an `outcome`: " + OUTCOMES.join(", ") + ".", { field: "outcome" });
  if (outcome && status !== "closed") throw new ApiError(400, "invalid_request", "`outcome` goes with `status: \"closed\"`.", { field: "outcome" });
  if (!status && !note && !responder) throw new ApiError(400, "invalid_request", "Send at least one of `status`, `note` or `responder`.");

  for (let tries = 0; tries < 4; tries++) {
    const i = await byId(p, id);
    if (i.status === "closed") throw new ApiError(409, "incident_closed", "This incident is closed. A new trigger opens a new one.");
    let changed: Exclude<IncidentStatus, "open"> | null = null;
    if (status && status !== i.status) {
      if (STATUSES.indexOf(status) < STATUSES.indexOf(i.status)) {
        throw new ApiError(409, "invalid_transition", `The incident is already ${i.status}; statuses only move forward (open → acknowledged → dispatched → on_scene → closed).`);
      }
      changed = status;
    }
    const at = new Date().toISOString();
    const entries: TimelineEntry[] = [];
    const who = responder?.name ?? i.responder?.name;
    if (changed) {
      const extra = changed === "closed" ? `: ${OUTCOME_TEXT[outcome!]}` : who && changed === "dispatched" ? ` (${who})` : "";
      entries.push({ at, event: `status.${changed}`, text: STEP_TEXT[changed] + extra, by: "partner" });
    }
    if (note) entries.push({ at, event: "note", text: note, by: "partner" });
    if (responder && !changed) entries.push({ at, event: "responder", text: `Responder: ${[responder.name, responder.reference].filter(Boolean).join(", ref ") || "updated"}`, by: "partner" });
    const saved = await save(i, {
      timeline: capped([...i.timeline, ...entries], MAX_TIMELINE),
      ...(changed && { status: changed }),
      ...(responder && { responder: { ...(i.responder ?? { name: null, reference: null }), ...Object.fromEntries(Object.entries(responder).filter(([, v]) => v !== null)) } }),
      ...(changed === "closed" && { outcome: outcome!, closed_at: at }),
    });
    if (!saved) continue;
    await emit(p, "incident.status_changed", { incident: incidentJson(saved), changes: entries });
    return { incident: saved, changed };
  }
  throw new ApiError(409, "conflict", "The incident changed while you were updating it. Retry.");
}

/** Memory mode only: the database removes incidents with the customer (foreign key). */
export function forgetIncidents(p: Pick<Partner, "id" | "mode">, ref: string) {
  if (on()) return;
  mem.incidents = mem.incidents.filter((i) => !(i.partner_id === p.id && i.mode === p.mode && i.customer_ref === ref));
}
