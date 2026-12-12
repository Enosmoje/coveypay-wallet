import "server-only";
import { after } from "next/server";
import { addContact, eraseOwner, listAlerts, listContacts, newInviteLink, raiseAlert, removeContact, type AlertKind } from "@/lib/safety/contacts";
import { ANOMALY_COOLDOWN_MS, detectFromHistory } from "@/lib/safety/anomaly";
import type { GeoPoint } from "@/lib/safety/location";
import { centsToZar } from "@/lib/money";
import { WalletError } from "@/lib/wallet/engine";
import { ApiError, bool, cents, oneOf, REF_RE, sha256, str, type Body, type Partner } from "./core";
import * as store from "./store";
import type { CustomerRow } from "./store";

/**
 * The Safety API's work for one partner customer: guardians, duress mode,
 * duress payment decisions and unusual-spending checks.
 */

export const DECOY_MIN = 200_00;
export const DECOY_MAX = 5_000_00;

const ownerKeyFor = (p: Partner, ref: string) => `p_${sha256(`${p.id}:${p.mode}:${ref}`).slice(0, 40)}`;

export function customerJson(c: CustomerRow) {
  const remaining = Math.max(0, c.decoy_balance_cents - c.duress_spent_cents);
  return {
    object: "customer",
    ref: c.ref,
    first_name: c.first_name,
    livemode: c.mode === "live",
    decoy_balance_cents: c.decoy_balance_cents,
    anomaly_alerts: c.anomaly_alerts,
    duress: {
      active: c.duress_active,
      started_at: c.duress_started_at,
      spent_cents: c.duress_active ? c.duress_spent_cents : 0,
      display_balance_cents: c.duress_active ? remaining : null,
    },
    created_at: c.created_at,
  };
}

// ---------- customers ----------

const findCustomer = (p: Partner, ref: string) => store.getCustomerRow(p.id, p.mode, ref);

export async function getCustomer(p: Partner, ref: string): Promise<CustomerRow> {
  if (!REF_RE.test(ref)) throw new ApiError(400, "invalid_request", "Customer refs are 1–64 letters, digits, `.`, `_`, `:` or `-`.");
  const c = await findCustomer(p, ref);
  if (!c) throw new ApiError(404, "customer_not_found", `No customer with ref \`${ref}\`. Create it with POST /v1/customers first.`);
  return c;
}

/** Create, or update the name / settings of an existing one (safe to repeat). */
export async function upsertCustomer(p: Partner, b: Body): Promise<{ customer: CustomerRow; created: boolean }> {
  const ref = str(b, "ref", { required: true, max: 64, pattern: REF_RE, hint: "`ref` is your own customer reference: 1–64 letters, digits, `.`, `_`, `:` or `-`. Don't use ID or account numbers." })!;
  const existing = await findCustomer(p, ref);
  const firstName = firstNameOf(b, !existing);
  const decoy = cents(b, "decoy_balance_cents", { min: DECOY_MIN, max: DECOY_MAX });
  const anomaly = bool(b, "anomaly_alerts");
  if (existing) {
    return { customer: await patchCustomer(p, existing, { firstName, decoy, anomaly }), created: false };
  }
  const row = await store.insertCustomerRow({
    partner_id: p.id,
    mode: p.mode,
    ref,
    owner_key: ownerKeyFor(p, ref),
    first_name: firstName!,
    ...(decoy !== undefined && { decoy_balance_cents: decoy }),
    ...(anomaly !== undefined && { anomaly_alerts: anomaly }),
  });
  if (!row) return { customer: (await findCustomer(p, ref))!, created: false };
  return { customer: row, created: true };
}

function firstNameOf(b: Body, required: boolean) {
  const n = str(b, "first_name", { required, max: 40, hint: "`first_name` is the customer's first name only (1–40 characters). Guardians see it in alerts." });
  return n?.split(/\s+/)[0];
}

export async function updateCustomer(p: Partner, ref: string, b: Body) {
  const c = await getCustomer(p, ref);
  return patchCustomer(p, c, {
    firstName: firstNameOf(b, false),
    decoy: cents(b, "decoy_balance_cents", { min: DECOY_MIN, max: DECOY_MAX }),
    anomaly: bool(b, "anomaly_alerts"),
  });
}

async function patchCustomer(p: Partner, c: CustomerRow, v: { firstName?: string; decoy?: number; anomaly?: boolean }): Promise<CustomerRow> {
  const patch: Partial<CustomerRow> = {};
  if (v.firstName !== undefined) patch.first_name = v.firstName;
  if (v.decoy !== undefined) patch.decoy_balance_cents = v.decoy;
  if (v.anomaly !== undefined) patch.anomaly_alerts = v.anomaly;
  if (!Object.keys(patch).length) return c;
  const row = await store.updateCustomerRow(p.id, p.mode, c.ref, patch);
  if (!row) throw new ApiError(404, "customer_not_found", `No customer with ref \`${c.ref}\`.`);
  return row;
}

/** Deletes the customer and everything stored about them (POPIA). */
export async function deleteCustomer(p: Partner, ref: string) {
  const c = await getCustomer(p, ref);
  await eraseOwner(c.owner_key);
  await store.deleteCustomerRow(p.id, p.mode, ref);
}

// ---------- guardians ----------

const contactJson = (c: Awaited<ReturnType<typeof listContacts>>[number]) => ({
  object: "contact",
  id: c.id,
  name: c.name,
  relation: c.relation,
  phone_last4: c.phone ? c.phone.slice(-4) : null,
  accepted: !!c.acceptedAt,
  devices: c.pushSubs.length,
  created_at: new Date(c.createdAt).toISOString(),
});

export async function listCustomerContacts(p: Partner, ref: string) {
  const c = await getCustomer(p, ref);
  return (await listContacts(c.owner_key)).map(contactJson);
}

export async function addCustomerContact(p: Partner, ref: string, b: Body, origin: string) {
  const c = await getCustomer(p, ref);
  try {
    const r = await addContact(c.owner_key, c.first_name, { name: b.name, relation: b.relation, phone: b.phone });
    return { ...contactJson(r.contact), invite_url: `${origin}/guardian/${r.token}` };
  } catch (e) {
    if (e instanceof WalletError) throw new ApiError(400, "invalid_request", e.message);
    throw e;
  }
}

export async function newContactInvite(p: Partner, ref: string, id: string, origin: string) {
  const c = await getCustomer(p, ref);
  try {
    const token = await newInviteLink(c.owner_key, id);
    return { object: "invite", contact_id: id, invite_url: `${origin}/guardian/${token}` };
  } catch (e) {
    if (e instanceof WalletError) throw new ApiError(404, "contact_not_found", "No contact with that id for this customer.");
    throw e;
  }
}

export async function deleteCustomerContact(p: Partner, ref: string, id: string) {
  const c = await getCustomer(p, ref);
  const before = await listContacts(c.owner_key);
  if (!before.some((x) => x.id === id)) throw new ApiError(404, "contact_not_found", "No contact with that id for this customer.");
  await removeContact(c.owner_key, id);
}

// ---------- alerts ----------

function locationOf(b: Body): GeoPoint | null {
  const l = b.location;
  if (l === undefined || l === null) return null;
  if (typeof l !== "object") throw new ApiError(400, "invalid_request", "`location` must be { lat, lng, accuracy_m? }.", { field: "location" });
  const { lat, lng, accuracy_m } = l as Record<string, unknown>;
  if (typeof lat !== "number" || typeof lng !== "number" || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    throw new ApiError(400, "invalid_request", "`location.lat` and `location.lng` must be numbers (degrees).", { field: "location" });
  }
  const acc = typeof accuracy_m === "number" && accuracy_m >= 0 ? Math.round(Math.min(accuracy_m, 100_000)) : null;
  return { lat: Math.round(lat * 1e5) / 1e5, lng: Math.round(lng * 1e5) / 1e5, accuracyM: acc };
}

type Sent = { alert_sent: boolean; contacts_notified: number };

/**
 * Alerts the customer's guardians. `defer`: answer first and deliver right
 * after the response (Vercel keeps the function alive for it). Used where the
 * partner is waiting on a decision under a time limit, e.g. card authorisation.
 */
async function send(
  p: Partner,
  c: CustomerRow,
  kind: AlertKind,
  title: string,
  body: string,
  location: GeoPoint | null,
  opts: { defer?: boolean } = {},
): Promise<Sent> {
  const contacts = await listContacts(c.owner_key);
  if (!contacts.length) return { alert_sent: false, contacts_notified: 0 };
  const sandbox = p.mode === "test";
  const run = async () => {
    const deliver = await raiseAlert({
      ownerKey: c.owner_key,
      ownerName: c.first_name,
      kind,
      title: sandbox ? `[Sandbox] ${title}` : title,
      body: sandbox ? `${body} (Sandbox test from ${p.name}: not a real emergency.)` : body,
      location,
      brand: p.name,
      sms: !sandbox,
    });
    await deliver();
  };
  if (opts.defer) {
    after(() => run().catch((e) => console.error("[partner-api] deferred alert failed:", e)));
  } else {
    // Sent before answering: serverless may stop once the response is out.
    await run();
  }
  return { alert_sent: true, contacts_notified: contacts.length };
}

export async function listCustomerAlerts(p: Partner, ref: string) {
  const c = await getCustomer(p, ref);
  return (await listAlerts(c.owner_key, 50)).map((a) => ({
    object: "alert",
    id: a.id,
    type: a.kind,
    title: a.title,
    body: a.body,
    location: a.location ? { lat: a.location.lat, lng: a.location.lng, accuracy_m: a.location.accuracyM } : null,
    created_at: new Date(a.createdAt).toISOString(),
  }));
}

export async function testAlert(p: Partner, ref: string) {
  const c = await getCustomer(p, ref);
  const n = c.first_name;
  return send(p, c, "TEST", `Test alert for ${n}`, `This is only a test. If ${n} is ever in danger, alerts will look like this.`, null);
}

// ---------- duress ----------

export async function duress(p: Partner, ref: string, b: Body) {
  const c = await getCustomer(p, ref);
  const action = oneOf(b, "action", ["start", "end"] as const, true)!;
  const context = oneOf(b, "context", ["login", "payment", "transfer", "atm"] as const) ?? "login";
  const location = locationOf(b);
  const n = c.first_name;

  if (action === "start") {
    if (c.duress_active) {
      // Already on: just pass on a fresh location if there is one.
      const sent = location
        ? await send(p, c, "DURESS", `📍 New location for ${n}`, `${n} is still in safety mode. Don't phone ${n}. Call SAPS on 10111 and share the location.`, location)
        : { alert_sent: false, contacts_notified: 0 };
      return { customer: customerJson(c), started: false, ...sent };
    }
    const data = await store.updateCustomerRow(
      p.id,
      p.mode,
      ref,
      { duress_active: true, duress_started_at: new Date().toISOString(), duress_spent_cents: 0 },
      { duress_active: false },
    );
    const now = data ?? (await getCustomer(p, ref));
    if (!data) return { customer: customerJson(now), started: false, alert_sent: false, contacts_notified: 0 };
    const doing = { login: "open their banking app", payment: "pay", transfer: "transfer money", atm: "withdraw cash" }[context];
    const sent = await send(
      p,
      now,
      "DURESS",
      `🚨 ${n} used the Safety PIN`,
      `${n} may be in danger or being forced to ${doing}. Safety mode is on: only ${centsToZar(now.decoy_balance_cents)} can be spent. Don't phone ${n}; it could make things worse. Call SAPS on 10111 and share the location.`,
      location,
    );
    return { customer: customerJson(now), started: true, ...sent };
  }

  if (!c.duress_active) return { customer: customerJson(c), ended: false, alert_sent: false, contacts_notified: 0 };
  const data = await store.updateCustomerRow(p.id, p.mode, ref, { duress_active: false, duress_started_at: null, duress_spent_cents: 0 }, { duress_active: true });
  if (!data) return { customer: customerJson(await getCustomer(p, ref)), ended: false, alert_sent: false, contacts_notified: 0 };
  const sent = await send(p, data, "SAFE", `${n} unlocked with the normal PIN`, `Safety mode is off. ${n}'s account is back to normal.`, location);
  return { customer: customerJson(data), ended: true, ...sent };
}

/**
 * Called by the partner before approving a payment. Outside safety mode the
 * answer is always APPROVE (the partner's own rules apply). In safety mode
 * only the decoy balance can be spent; anything more gets the same decline a
 * real empty account would, so an attacker sees nothing unusual.
 */
export async function authorize(p: Partner, ref: string, b: Body) {
  const amount = cents(b, "amount_cents", { required: true, min: 1, max: 100_000_000_00 })!;
  const merchant = str(b, "merchant", { max: 80 });
  const location = locationOf(b);

  for (let attempt = 0; attempt < 3; attempt++) {
    const c = await getCustomer(p, ref);
    if (!c.duress_active) return { object: "duress_decision", duress_active: false, decision: "APPROVE", decline_message: null, display_balance_cents: null };
    const left = Math.max(0, c.decoy_balance_cents - c.duress_spent_cents);
    const n = c.first_name;
    const where = merchant ? ` at ${merchant}` : "";

    if (amount > left) {
      const sent = await send(
        p,
        c,
        "DURESS",
        `${n}: tried to pay ${centsToZar(amount)}${where}`,
        `Declined as "Insufficient funds". Safety mode is still on: ${centsToZar(left)} of the safety balance left.`,
        location,
        { defer: true },
      );
      return { object: "duress_decision", duress_active: true, decision: "DECLINE", decline_message: "Insufficient funds", display_balance_cents: left, ...sent };
    }
    // Reserve the amount only if nobody else spent in between.
    const data = await store.updateCustomerRow(
      p.id,
      p.mode,
      ref,
      { duress_spent_cents: c.duress_spent_cents + amount },
      { duress_active: true, duress_spent_cents: c.duress_spent_cents },
    );
    if (!data) continue;
    const nowLeft = Math.max(0, data.decoy_balance_cents - data.duress_spent_cents);
    const sent = await send(
      p,
      data,
      "DURESS",
      `${n}: paid ${centsToZar(amount)}${where}`,
      `Approved from the safety balance. Safety mode is still on: ${centsToZar(nowLeft)} left.`,
      location,
      { defer: true },
    );
    return { object: "duress_decision", duress_active: true, decision: "APPROVE", decline_message: null, display_balance_cents: nowLeft, ...sent };
  }
  throw new ApiError(409, "conflict", "Too many payments at once for this customer. Retry the request.");
}

// ---------- unusual spending ----------

const CHANNELS = ["CARD_PRESENT", "ONLINE", "TRANSFER", "ATM", "OTHER"] as const;
const CHANNEL_TEXT: Record<(typeof CHANNELS)[number], string> = {
  CARD_PRESENT: "in a shop",
  ONLINE: "online",
  TRANSFER: "transfer",
  ATM: "ATM",
  OTHER: "",
};

export async function scoreTransaction(p: Partner, ref: string, b: Body) {
  const c = await getCustomer(p, ref);
  const id = str(b, "id", { required: true, max: 64, hint: "`id` is your transaction id (1–64 characters), used to ignore repeats." })!;
  const amount = cents(b, "amount_cents", { required: true, min: 1, max: 100_000_000_00 })!;
  const status = oneOf(b, "status", ["APPROVED", "DECLINED"] as const, true)!;
  const currency = oneOf(b, "currency", ["ZAR"] as const) ?? "ZAR";
  const merchant = str(b, "merchant", { max: 80 });
  const channel = oneOf(b, "channel", CHANNELS);
  const balanceAfter = cents(b, "balance_after_cents", { min: 0, max: 10_000_000_000_00 });
  let at = Date.now();
  if (b.occurred_at !== undefined) {
    const t = typeof b.occurred_at === "string" ? Date.parse(b.occurred_at) : NaN;
    if (!Number.isFinite(t) || t > Date.now() + 5 * 60_000 || t < Date.now() - 7 * 24 * 3600_000) {
      throw new ApiError(400, "invalid_request", "`occurred_at` must be an ISO 8601 time within the last 7 days.", { field: "occurred_at" });
    }
    at = t;
  }
  void currency;

  const seen = await store.findTxn(p.id, p.mode, id);
  if (seen) {
    return { object: "transaction_score", id, duplicate: true, duress_active: c.duress_active, flags: seen.flags.map((code) => ({ code })), alert_sent: false, contacts_notified: 0 };
  }
  const hist = await store.recentTxns(p.id, p.mode, ref, at - 30 * 24 * 3600_000);
  const history = hist.map((h) => ({ id: h.txn_id, amountCents: Number(h.amount_cents), approved: h.status === "APPROVED", at: Date.parse(h.occurred_at) }));
  const flags = c.duress_active ? [] : detectFromHistory(history, { id, amountCents: amount, approved: status === "APPROVED", at }, balanceAfter ?? null, Date.now());

  const inserted = await store.insertTxn({
    partner_id: p.id,
    mode: p.mode,
    customer_ref: ref,
    txn_id: id,
    amount_cents: amount,
    status,
    merchant: merchant ?? null,
    channel: channel ?? null,
    occurred_at: new Date(at).toISOString(),
    flags: flags.map((f) => f.code),
  });
  if (!inserted) return { object: "transaction_score", id, duplicate: true, duress_active: c.duress_active, flags: [], alert_sent: false, contacts_notified: 0 };

  let sent: Sent = { alert_sent: false, contacts_notified: 0 };
  if (flags.length && c.anomaly_alerts) {
    const now = Date.now();
    const lastAt = c.last_anomaly_at ? Date.parse(c.last_anomaly_at) : 0;
    const recent = now - lastAt < ANOMALY_COOLDOWN_MS;
    const fresh = flags.filter((f) => !c.last_anomaly_codes.includes(f.code));
    if (!recent || fresh.length) {
      const n = c.first_name;
      const how = channel ? CHANNEL_TEXT[channel] : "";
      sent = await send(
        p,
        c,
        "ANOMALY",
        `Unusual spending on ${n}'s account`,
        `${flags.map((f) => f.text).join("; ")}. Latest: ${centsToZar(amount)}${merchant ? ` at ${merchant}` : ""}${how ? ` (${how}, ` : " ("}${status === "APPROVED" ? "approved" : "declined"}). Check that ${n} is OK.`,
        locationOf(b),
      );
      const codes = recent ? [...new Set([...c.last_anomaly_codes, ...flags.map((f) => f.code)])] : flags.map((f) => f.code);
      await store.updateCustomerRow(p.id, p.mode, ref, { last_anomaly_at: new Date(now).toISOString(), last_anomaly_codes: codes });
    }
  }
  return {
    object: "transaction_score",
    id,
    duplicate: false,
    duress_active: c.duress_active,
    flags: flags.map((f) => ({ code: f.code, text: f.text })),
    ...sent,
  };
}
