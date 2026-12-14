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
import { forgetIncidents, OUTCOME_TEXT, recordIncidentEvent, updateIncident } from "./incidents";
import { emit } from "./webhooks";
import { eraseCheckin, getCheckin, markCheckinAlerted, recordCheckin, setCheckinSettings, toPublicCheckin, validDays, type Checkin } from "@/lib/safety/checkin";

/**
 * The Safety API's work for one partner customer: guardians, duress mode,
 * duress payment decisions and unusual-spending checks.
 */

export const DECOY_MIN = 200_00;
export const DECOY_MAX = 5_000_00;

const ownerKeyFor = (p: Partner, ref: string) => `p_${sha256(`${p.id}:${p.mode}:${ref}`).slice(0, 40)}`;

function checkinJson(ci: Checkin | null) {
  const pub = toPublicCheckin(ci);
  const on = !!ci && ci.enabled;
  return {
    enabled: on,
    days: on ? pub.days : null,
    last_checkin_at: pub.lastSeenAt ? new Date(pub.lastSeenAt).toISOString() : null,
    deadline: on && pub.deadline ? new Date(pub.deadline).toISOString() : null,
  };
}

export function customerJson(c: CustomerRow, ci?: Checkin | null) {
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
    ...(ci !== undefined && { checkin: checkinJson(ci) }),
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

export async function customerWithCheckin(c: CustomerRow) {
  return customerJson(c, await getCheckin(c.owner_key));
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
  if (b.checkin_days !== undefined) {
    if (b.checkin_days === null) {
      if (await getCheckin(c.owner_key)) await setCheckinSettings(c.owner_key, c.first_name, { enabled: false });
    } else {
      let days: number;
      try {
        days = validDays(b.checkin_days);
      } catch {
        throw new ApiError(400, "invalid_request", "`checkin_days` is 3–7, or null to turn the check-in alert off.", { field: "checkin_days" });
      }
      await setCheckinSettings(c.owner_key, c.first_name, { enabled: true, days });
    }
  }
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
  await eraseCheckin(c.owner_key);
  await store.deleteCustomerRow(p.id, p.mode, ref); // incidents go with it
  forgetIncidents(p, ref);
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
      if (location) {
        await recordIncidentEvent(p, c, { type: "DURESS", title: `${n} used the Safety PIN`, event: "location.updated", text: "New location from the customer's phone", location });
      }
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
    await recordIncidentEvent(p, now, {
      type: "DURESS",
      title: `${n} used the Safety PIN`,
      event: "duress.started",
      text: `Safety PIN used to ${doing}. Safety mode on: ${centsToZar(now.decoy_balance_cents)} can be spent.`,
      location,
    });
    return { customer: customerJson(now), started: true, ...sent };
  }

  if (!c.duress_active) return { customer: customerJson(c), ended: false, alert_sent: false, contacts_notified: 0 };
  const data = await store.updateCustomerRow(p.id, p.mode, ref, { duress_active: false, duress_started_at: null, duress_spent_cents: 0 }, { duress_active: true });
  if (!data) return { customer: customerJson(await getCustomer(p, ref)), ended: false, alert_sent: false, contacts_notified: 0 };
  const sent = await send(p, data, "SAFE", `${n} unlocked with the normal PIN`, `Safety mode is off. ${n}'s account is back to normal.`, location);
  await recordIncidentEvent(p, data, {
    type: "DURESS",
    title: `${n} used the Safety PIN`,
    event: "duress.ended",
    text: "Unlocked with the normal PIN: safety mode off. (Could still be under pressure: the control room decides when to close.)",
    location,
    onlyIfOpen: true,
  });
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
      after(() =>
        recordIncidentEvent(p, c, { type: "DURESS", title: `${n} used the Safety PIN`, event: "duress.payment_declined", text: `Tried to pay ${centsToZar(amount)}${where}: declined ("Insufficient funds")`, location }),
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
    after(() =>
      recordIncidentEvent(p, data, { type: "DURESS", title: `${n} used the Safety PIN`, event: "duress.payment_approved", text: `Paid ${centsToZar(amount)}${where} from the safety balance (${centsToZar(nowLeft)} left)`, location }),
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
      await recordIncidentEvent(p, c, {
        type: "ANOMALY",
        title: `Unusual spending on ${n}'s account`,
        event: "anomaly.flagged",
        text: `${flags.map((f) => f.text).join("; ")}. Latest: ${centsToZar(amount)}${merchant ? ` at ${merchant}` : ""}.`,
        location: locationOf(b),
      });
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

// ---------- incidents (control room updates) ----------

const hhmm = (iso: string) => new Intl.DateTimeFormat("en-ZA", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Johannesburg" }).format(Date.parse(iso));

/** The control room moves an incident on; the customer's guardians hear each step (never the customer's phone). */
export async function updateIncidentAndNotify(p: Partner, id: string, b: Body) {
  const { incident, changed } = await updateIncident(p, id, b);
  if (changed) {
    const c = await store.getCustomerRow(p.id, p.mode, incident.customer_ref);
    if (c) {
      const n = c.first_name;
      const who = incident.responder?.name ?? "Responders";
      const ref = incident.responder?.reference ? ` (ref ${incident.responder.reference})` : "";
      const msg = {
        acknowledged: [`${p.name}'s control room has ${n}'s alert`, `They received it at ${hhmm(incident.updated_at)} and are handling it.`],
        dispatched: [`🚓 Help is on the way to ${n}`, `${who}${ref} dispatched at ${hhmm(incident.updated_at)}. We'll tell you when they arrive.`],
        on_scene: [`Responders have reached ${n}`, `${who} arrived at ${hhmm(incident.updated_at)}.`],
        closed: [`${n}'s incident is closed`, `${p.name}'s control room closed it at ${hhmm(incident.updated_at)}: ${OUTCOME_TEXT[incident.outcome ?? "other"]}.`],
      }[changed];
      await send(p, c, "RESPONSE", msg[0], msg[1], null);
    }
  }
  return incident;
}

// ---------- check-in alert for partner customers ----------

/** The customer opened the partner's app: resets their countdown. */
export async function partnerCheckin(p: Partner, ref: string) {
  const c = await getCustomer(p, ref);
  const before = await recordCheckin(c.owner_key, c.first_name, Date.now(), { defaultEnabled: false });
  if (before?.alertedAt && before.enabled) {
    const n = c.first_name;
    await send(p, c, "SAFE", `${n} opened ${p.name} again`, `${n} checked in at ${hhmm(new Date().toISOString())}. Check in with them to be sure they're OK.`, null);
    await recordIncidentEvent(p, c, { type: "CHECKIN_MISSED", title: "", event: "checkin.resumed", text: `${n} opened the app again`, onlyIfOpen: true });
  }
  return { object: "checkin", customer_ref: ref, ...checkinJson(await getCheckin(c.owner_key)) };
}

export async function partnerCheckinStatus(p: Partner, ref: string) {
  const c = await getCustomer(p, ref);
  return { object: "checkin", customer_ref: ref, ...checkinJson(await getCheckin(c.owner_key)) };
}

async function partnerFor(ownerKey: string): Promise<{ p: Partner; c: CustomerRow } | null> {
  const found = await store.customerByOwnerKey(ownerKey);
  if (!found) return null;
  return { p: { id: found.customer.partner_id, name: found.partnerName, mode: found.customer.mode, keyId: "" }, c: found.customer };
}

/** Called by the check-in sweep for a partner customer whose time ran out. */
export async function partnerCheckinMissed(ci: Checkin, text: { title: string; body: string }) {
  const x = await partnerFor(ci.ownerKey);
  if (!x) return;
  const loc = ci.lastLocation;
  await send(x.p, x.c, "CHECKIN", text.title, text.body, loc ? { lat: loc.lat, lng: loc.lng, accuracyM: loc.accuracyM } : null);
  await recordIncidentEvent(x.p, x.c, {
    type: "CHECKIN_MISSED",
    title: `${x.c.first_name} missed their check-in`,
    event: "checkin.missed",
    text: `No check-in for ${ci.days} days (last: ${new Date(ci.lastSeenAt).toISOString()})${loc ? "; last known location attached" : ""}`,
    location: loc ? { lat: loc.lat, lng: loc.lng, accuracyM: loc.accuracyM } : null,
  });
}

/** A day before the deadline: the partner's app should remind the customer to open it. */
export async function partnerCheckinReminder(ci: Checkin, deadline: number) {
  const x = await partnerFor(ci.ownerKey);
  if (!x) return;
  await emit(x.p, "checkin.reminder_due", { customer: { ref: x.c.ref, first_name: x.c.first_name }, deadline: new Date(deadline).toISOString(), days: ci.days });
}

/** Sandbox only: act as if the customer's check-in just ran out (nobody waits 3 days in a demo). */
export async function simulateMissedCheckin(p: Partner, ref: string) {
  if (p.mode !== "test") throw new ApiError(403, "sandbox_only", "Only sandbox keys can simulate a missed check-in.");
  const c = await getCustomer(p, ref);
  let ci = await getCheckin(c.owner_key);
  if (!ci?.enabled) {
    await setCheckinSettings(c.owner_key, c.first_name, { enabled: true, days: ci?.days ?? 3 });
    ci = await getCheckin(c.owner_key);
  }
  const n = c.first_name;
  const days = ci!.days;
  await markCheckinAlerted(c.owner_key);
  await partnerCheckinMissed(ci!, {
    title: `${n} hasn't checked in for ${days} days`,
    body: `${n} asked us to tell you if ${days} days passed without a check-in. It may be nothing (a lost or flat phone), but please try to reach ${n}. If you can't, report it to SAPS on 10111.`,
  });
  return { object: "checkin", customer_ref: ref, simulated: true, ...checkinJson(await getCheckin(c.owner_key)) };
}
