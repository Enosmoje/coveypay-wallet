/**
 * One description of every endpoint, used for the OpenAPI file and the
 * /developers page so the two never disagree.
 */

export type Endpoint = {
  id: string;
  group: "Customers" | "Guardians" | "Duress" | "Spending" | "Alerts" | "Check-in" | "Incidents" | "Webhooks" | "Utility";
  method: "GET" | "POST" | "PATCH" | "DELETE";
  path: string;
  summary: string;
  description: string;
  body?: Record<string, unknown>;
  fields?: { name: string; type: string; required?: boolean; text: string }[];
  query?: { name: string; type: string; text: string }[];
  response: Record<string, unknown>;
  idempotent?: boolean;
};

const customerExample = {
  object: "customer",
  ref: "cus_8841",
  first_name: "Thandi",
  livemode: false,
  decoy_balance_cents: 150000,
  anomaly_alerts: true,
  duress: { active: false, started_at: null, spent_cents: 0, display_balance_cents: null },
  created_at: "2026-12-12T08:00:00.000Z",
};

const checkinExample = { enabled: true, days: 3, last_checkin_at: "2026-12-14T07:30:00.000Z", deadline: "2026-12-17T07:30:00.000Z" };
const customerWithCheckin = { ...customerExample, checkin: checkinExample };

const incidentExample = {
  object: "incident",
  id: "inc_4f1c9a2b7d3e8f6a0b5c",
  type: "DURESS",
  status: "dispatched",
  title: "Thandi used the Safety PIN",
  livemode: false,
  customer: { ref: "cus_8841", first_name: "Thandi" },
  last_location: { lat: -26.1952, lng: 28.0341, accuracy_m: 25, at: "2026-12-14T21:16:40.000Z" },
  location_trail: [
    { lat: -26.2041, lng: 28.0473, accuracy_m: 30, at: "2026-12-14T21:14:03.000Z" },
    { lat: -26.1952, lng: 28.0341, accuracy_m: 25, at: "2026-12-14T21:16:40.000Z" },
  ],
  timeline: [
    { at: "2026-12-14T21:14:03.000Z", event: "duress.started", text: "Safety PIN used to open their banking app. Safety mode on: R 1,500.00 can be spent.", by: "coveypay" },
    { at: "2026-12-14T21:15:10.000Z", event: "duress.payment_declined", text: "Tried to pay R 5,000.00 at Shell Sandton: declined (\"Insufficient funds\")", by: "coveypay" },
    { at: "2026-12-14T21:15:30.000Z", event: "status.acknowledged", text: "Control room received the alert", by: "partner" },
    { at: "2026-12-14T21:16:02.000Z", event: "status.dispatched", text: "Responders dispatched (Unit 12)", by: "partner" },
    { at: "2026-12-14T21:16:40.000Z", event: "location.updated", text: "New location from the customer's phone", by: "coveypay" },
  ],
  responder: { name: "Unit 12", reference: "JHB-4471" },
  outcome: null,
  created_at: "2026-12-14T21:14:03.000Z",
  updated_at: "2026-12-14T21:16:40.000Z",
  closed_at: null,
};

/** Shorter, for lists and updates (the full one is under "Get an incident"). */
const incidentShort = {
  ...incidentExample,
  location_trail: [incidentExample.location_trail[1]],
  timeline: [incidentExample.timeline[0], incidentExample.timeline[3]],
};

const webhookExample = {
  object: "webhook",
  id: "wh_9c2e4a1b7f3d5e8a0c6b",
  url: "https://control.example.co.za/coveypay/events",
  events: ["incident.created", "incident.updated", "incident.status_changed"],
  enabled: true,
  livemode: false,
  consecutive_failures: 0,
  last_success_at: null,
  last_failure_at: null,
  created_at: "2026-12-14T08:00:00.000Z",
};

export const ENDPOINTS: Endpoint[] = [
  {
    id: "ping",
    group: "Utility",
    method: "GET",
    path: "/v1/ping",
    summary: "Check your key",
    description: "Returns your partner name and whether the key is live. Use it to test your setup.",
    response: { ok: true, partner: "Demo Bank", livemode: false },
  },
  {
    id: "create-customer",
    group: "Customers",
    method: "POST",
    path: "/v1/customers",
    summary: "Create or update a customer",
    description:
      "Registers one of your customers. `ref` is your own reference: never send ID numbers, account numbers or surnames. Calling it again with the same `ref` updates the customer (201 when created, 200 when it already existed).",
    body: { ref: "cus_8841", first_name: "Thandi", decoy_balance_cents: 150000 },
    fields: [
      { name: "ref", type: "string", required: true, text: "Your customer reference: 1–64 letters, digits, `.`, `_`, `:` or `-`." },
      { name: "first_name", type: "string", required: true, text: "First name only. Guardians see it in alerts." },
      { name: "decoy_balance_cents", type: "integer", text: "What can be spent in safety mode: R 200 – R 5,000 (20000 – 500000). Default R 1,500." },
      { name: "anomaly_alerts", type: "boolean", text: "Alert guardians about unusual spending. Default true." },
    ],
    response: customerExample,
    idempotent: true,
  },
  {
    id: "get-customer",
    group: "Customers",
    method: "GET",
    path: "/v1/customers/{ref}",
    summary: "Get a customer",
    description: "Includes whether safety mode is on, the balance to show while it is, and the check-in alert's state.",
    response: customerWithCheckin,
  },
  {
    id: "update-customer",
    group: "Customers",
    method: "PATCH",
    path: "/v1/customers/{ref}",
    summary: "Change settings",
    description: "Change the first name, the decoy balance, unusual-spending alerts or the check-in alert.",
    body: { decoy_balance_cents: 100000, checkin_days: 3 },
    fields: [
      { name: "first_name", type: "string", text: "First name only." },
      { name: "decoy_balance_cents", type: "integer", text: "R 200 – R 5,000 in cents." },
      { name: "anomaly_alerts", type: "boolean", text: "Turn unusual-spending alerts on or off." },
      { name: "checkin_days", type: "integer", text: "Turn on the check-in alert: 3–7 days without a check-in before an incident opens. `null` turns it off. Off by default." },
    ],
    response: { ...customerWithCheckin, decoy_balance_cents: 100000 },
  },
  {
    id: "delete-customer",
    group: "Customers",
    method: "DELETE",
    path: "/v1/customers/{ref}",
    summary: "Delete a customer and their data",
    description: "Removes the customer, their guardians, alerts and transaction history. Use it when a customer leaves or asks for deletion (POPIA).",
    response: { object: "customer", ref: "cus_8841", deleted: true },
  },
  {
    id: "add-contact",
    group: "Guardians",
    method: "POST",
    path: "/v1/customers/{ref}/contacts",
    summary: "Add a guardian",
    description:
      "Adds a trusted person (up to 5). Show the customer the `invite_url` once so they can send it to the guardian, e.g. on WhatsApp. The guardian opens it, turns on notifications and sees every alert there. No app or account is needed. Only a hash of the link is stored, so it can't be shown again; make a new one if it's lost.",
    body: { name: "Sipho", relation: "Brother", phone: "082 123 4567" },
    fields: [
      { name: "name", type: "string", required: true, text: "The guardian's name, as the customer knows them." },
      { name: "relation", type: "string", text: "E.g. Brother, Partner, Friend." },
      { name: "phone", type: "string", text: "South African mobile for SMS alerts (live mode only)." },
    ],
    response: {
      object: "contact",
      id: "9b2e4c1a-0f6d-4f8e-9a51-2a1d3c4b5e6f",
      name: "Sipho",
      relation: "Brother",
      phone_last4: "4567",
      accepted: false,
      devices: 0,
      created_at: "2026-12-12T08:01:00.000Z",
      invite_url: "https://coveypay.co.za/guardian/abc…",
    },
    idempotent: true,
  },
  {
    id: "list-contacts",
    group: "Guardians",
    method: "GET",
    path: "/v1/customers/{ref}/contacts",
    summary: "List guardians",
    description: "`accepted` turns true once the guardian opens their link; `devices` counts phones with notifications on.",
    response: { object: "list", data: [{ object: "contact", id: "9b2e…", name: "Sipho", accepted: true, devices: 1 }] },
  },
  {
    id: "invite-contact",
    group: "Guardians",
    method: "POST",
    path: "/v1/customers/{ref}/contacts/{id}/invite",
    summary: "New invite link",
    description: "Makes a new private link for a guardian. The old link stops working.",
    response: { object: "invite", contact_id: "9b2e…", invite_url: "https://coveypay.co.za/guardian/def…" },
  },
  {
    id: "delete-contact",
    group: "Guardians",
    method: "DELETE",
    path: "/v1/customers/{ref}/contacts/{id}",
    summary: "Remove a guardian",
    description: "Their link stops working immediately.",
    response: { object: "contact", id: "9b2e…", deleted: true },
  },
  {
    id: "duress",
    group: "Duress",
    method: "POST",
    path: "/v1/customers/{ref}/duress",
    summary: "Start or end safety mode",
    description:
      "Call with `action: \"start\"` the moment your app accepts the customer's Safety PIN (you check the PIN; we never see it). Guardians are alerted silently and only the decoy balance can be spent. Call with `action: \"end\"` when the customer later signs in with their normal PIN. Calling start again while on just sends a new location.",
    body: { action: "start", context: "login", location: { lat: -26.2041, lng: 28.0473, accuracy_m: 30 } },
    fields: [
      { name: "action", type: "string", required: true, text: "`start` or `end`." },
      { name: "context", type: "string", text: "`login`, `payment`, `transfer` or `atm`: used in the alert wording." },
      { name: "location", type: "object", text: "`{ lat, lng, accuracy_m }` if the customer allowed location in advance." },
    ],
    response: {
      customer: { ...customerExample, duress: { active: true, started_at: "2026-12-12T21:14:03.000Z", spent_cents: 0, display_balance_cents: 150000 } },
      started: true,
      alert_sent: true,
      contacts_notified: 2,
    },
    idempotent: true,
  },
  {
    id: "authorize",
    group: "Duress",
    method: "POST",
    path: "/v1/customers/{ref}/duress/authorize",
    summary: "Decide a payment in safety mode",
    description:
      "Call before approving any payment, transfer or withdrawal. Outside safety mode the answer is always `APPROVE` and your normal rules apply. In safety mode, payments up to what's left of the decoy balance are approved; anything bigger gets `DECLINE` with the message `Insufficient funds`, exactly what an empty account shows. Show `display_balance_cents` as the balance while `duress_active` is true. Guardians hear about every attempt.",
    body: { amount_cents: 250000, merchant: "Shell Sandton" },
    fields: [
      { name: "amount_cents", type: "integer", required: true, text: "The payment amount in cents (ZAR)." },
      { name: "merchant", type: "string", text: "Shown to guardians." },
      { name: "location", type: "object", text: "`{ lat, lng, accuracy_m }`, optional." },
    ],
    response: {
      object: "duress_decision",
      duress_active: true,
      decision: "DECLINE",
      decline_message: "Insufficient funds",
      display_balance_cents: 150000,
      alert_sent: true,
      contacts_notified: 2,
    },
    idempotent: true,
  },
  {
    id: "transactions",
    group: "Spending",
    method: "POST",
    path: "/v1/customers/{ref}/transactions",
    summary: "Check a transaction for unusual spending",
    description:
      "Send each card payment, transfer or withdrawal after you decide it. We compare it with the customer's recent history and return any warning signs: `LARGE` (3× the biggest usual payment, or R 5,000+ for new customers), `BURST` (4+ attempts in 10 minutes), `DRAIN` (half the balance gone within an hour: needs `balance_after_cents`), `NIGHT` (R 1,500+ between 23:00 and 05:00) and `DECLINES` (3 declines in 15 minutes). Guardians get at most one alert per 15 minutes unless a new kind of sign appears. You stay in charge of blocking; this only advises and alerts. The same `id` sent twice is ignored.",
    body: {
      id: "txn_20261212_0091",
      amount_cents: 480000,
      status: "APPROVED",
      merchant: "Takealot",
      channel: "ONLINE",
      occurred_at: "2026-12-12T23:41:00+02:00",
      balance_after_cents: 210000,
    },
    fields: [
      { name: "id", type: "string", required: true, text: "Your transaction id (repeats are ignored)." },
      { name: "amount_cents", type: "integer", required: true, text: "Amount in cents (ZAR)." },
      { name: "status", type: "string", required: true, text: "`APPROVED` or `DECLINED`." },
      { name: "merchant", type: "string", text: "Shown to guardians." },
      { name: "channel", type: "string", text: "`CARD_PRESENT`, `ONLINE`, `TRANSFER`, `ATM` or `OTHER`." },
      { name: "occurred_at", type: "string", text: "ISO 8601; defaults to now. Within the last 7 days." },
      { name: "balance_after_cents", type: "integer", text: "Balance after this transaction: enables the DRAIN check." },
    ],
    response: {
      object: "transaction_score",
      id: "txn_20261212_0091",
      duplicate: false,
      duress_active: false,
      flags: [
        { code: "LARGE", text: "R 4,800.00 is more than 3× the biggest usual payment (R 950.00)" },
        { code: "NIGHT", text: "R 4,800.00 at 23:41 at night" },
      ],
      alert_sent: true,
      contacts_notified: 2,
    },
    idempotent: true,
  },
  {
    id: "test-alert",
    group: "Alerts",
    method: "POST",
    path: "/v1/customers/{ref}/alerts/test",
    summary: "Send a test alert",
    description: "Lets the customer check that their guardians get alerts.",
    response: { alert_sent: true, contacts_notified: 2 },
  },
  {
    id: "list-alerts",
    group: "Alerts",
    method: "GET",
    path: "/v1/customers/{ref}/alerts",
    summary: "List alerts",
    description: "The last 50 alerts sent to this customer's guardians, newest first.",
    response: {
      object: "list",
      data: [
        {
          object: "alert",
          id: "1c7f…",
          type: "DURESS",
          title: "🚨 Thandi used the Safety PIN",
          body: "Thandi may be in danger…",
          location: { lat: -26.2041, lng: 28.0473, accuracy_m: 30 },
          created_at: "2026-12-12T21:14:03.000Z",
        },
      ],
    },
  },

  {
    id: "checkin",
    group: "Check-in",
    method: "POST",
    path: "/v1/customers/{ref}/checkin",
    summary: "Record a check-in",
    description:
      "Call it whenever the customer opens your app and unlocks normally (never in safety mode). It resets their countdown. If they miss it for their chosen 3–7 days, CoveyPay alerts their guardians and opens a `CHECKIN_MISSED` incident with the last known location, even if the phone is off or gone. A day before, you get a `checkin.reminder_due` event so your app can remind them. If an alert already went out, guardians hear that the customer is back.",
    response: { object: "checkin", customer_ref: "cus_8841", ...checkinExample },
  },
  {
    id: "checkin-status",
    group: "Check-in",
    method: "GET",
    path: "/v1/customers/{ref}/checkin",
    summary: "Get check-in status",
    description: "Whether the check-in alert is on, the last check-in and the deadline.",
    response: { object: "checkin", customer_ref: "cus_8841", ...checkinExample },
  },
  {
    id: "simulate-missed-checkin",
    group: "Check-in",
    method: "POST",
    path: "/v1/customers/{ref}/checkin/simulate-missed",
    summary: "Simulate a missed check-in (sandbox)",
    description: "Sandbox keys only. Acts as if the customer's check-in just ran out: guardians get the alert and a `CHECKIN_MISSED` incident opens, so you can test your control room without waiting days.",
    response: { object: "checkin", customer_ref: "cus_8841", simulated: true, ...checkinExample },
  },
  {
    id: "list-incidents",
    group: "Incidents",
    method: "GET",
    path: "/v1/incidents",
    summary: "List incidents",
    description:
      "Incidents for your control room, most recently changed first. CoveyPay opens one when a silent trigger fires (Safety PIN, missed check-in, unusual spending) and adds payments tried, new locations and other news to it. A customer has at most one open incident. Prefer webhooks to polling.",
    query: [
      { name: "status", type: "string", text: "`open` (default: not closed yet), `closed` or `all`." },
      { name: "customer_ref", type: "string", text: "Only this customer's incidents." },
      { name: "limit", type: "integer", text: "1–100, default 50." },
    ],
    response: { object: "list", data: [incidentShort] },
  },
  {
    id: "get-incident",
    group: "Incidents",
    method: "GET",
    path: "/v1/incidents/{id}",
    summary: "Get an incident",
    description: "The incident with its full timeline and location trail (up to 100 points).",
    response: incidentExample,
  },
  {
    id: "update-incident",
    group: "Incidents",
    method: "PATCH",
    path: "/v1/incidents/{id}",
    summary: "Update an incident",
    description:
      "Your control room moves the incident forward: `acknowledged` → `dispatched` → `on_scene` → `closed` (steps can be skipped, never undone). Add a note or the responder's details at any time. The customer's guardians are told about each step; the customer's phone never is. CoveyPay doesn't dispatch anyone: your PSIRA-registered responders do.",
    body: { status: "dispatched", responder: { name: "Unit 12", reference: "JHB-4471" }, note: "Closest vehicle, ETA 8 min" },
    fields: [
      { name: "status", type: "string", text: "`acknowledged`, `dispatched`, `on_scene` or `closed`." },
      { name: "note", type: "string", text: "Up to 500 characters, for the timeline. Guardians don't see notes." },
      { name: "responder", type: "object", text: "`{ name?, reference? }`: who is responding and your job reference." },
      { name: "outcome", type: "string", text: "Needed when closing: `safe`, `false_alarm`, `referred_to_saps` or `other`." },
    ],
    response: incidentShort,
  },
  {
    id: "create-webhook",
    group: "Webhooks",
    method: "POST",
    path: "/v1/webhooks",
    summary: "Register a webhook",
    description:
      "CoveyPay POSTs events to this HTTPS address the moment they happen. The answer includes the signing `secret` once: store it to verify signatures (see Webhook events and signatures). Up to 5 per key mode.",
    body: { url: "https://control.example.co.za/coveypay/events", events: ["incident.created", "incident.updated", "incident.status_changed"] },
    fields: [
      { name: "url", type: "string", required: true, text: "A public `https://` address on port 443." },
      { name: "events", type: "array", text: "Event types to receive, or `[\"*\"]` for all (the default)." },
    ],
    response: { ...webhookExample, secret: "whsec_<shown once: store it securely>" },
    idempotent: true,
  },
  {
    id: "list-webhooks",
    group: "Webhooks",
    method: "GET",
    path: "/v1/webhooks",
    summary: "List webhooks",
    description: "Your endpoints, without their secrets, with their recent delivery health.",
    response: { object: "list", data: [webhookExample] },
  },
  {
    id: "delete-webhook",
    group: "Webhooks",
    method: "DELETE",
    path: "/v1/webhooks/{id}",
    summary: "Delete a webhook",
    description: "Stops all deliveries to that address, including retries.",
    response: { object: "webhook", id: "wh_9c2e4a1b7f3d5e8a0c6b", deleted: true },
  },
  {
    id: "test-webhook",
    group: "Webhooks",
    method: "POST",
    path: "/v1/webhooks/{id}/test",
    summary: "Send a test event",
    description: "Sends a signed `ping` event now and tells you what your server answered.",
    response: { object: "webhook_test", webhook_id: "wh_9c2e4a1b7f3d5e8a0c6b", event_id: "evt_1a2b…", delivered: true, status_code: 200, error: null },
  },
  {
    id: "webhook-deliveries",
    group: "Webhooks",
    method: "GET",
    path: "/v1/webhooks/{id}/deliveries",
    summary: "List recent deliveries",
    description: "The last 25 deliveries to this endpoint: status, attempts, your server's answer and the next retry.",
    response: {
      object: "list",
      data: [
        {
          object: "webhook_delivery",
          id: "6f1e…",
          event_id: "evt_1a2b…",
          event_type: "incident.created",
          status: "delivered",
          attempts: 1,
          last_status_code: 200,
          last_error: null,
          next_attempt_at: null,
          created_at: "2026-12-14T21:14:03.000Z",
          delivered_at: "2026-12-14T21:14:03.000Z",
        },
      ],
    },
  },
];

/** Events sent to webhooks. */
export const WEBHOOK_EVENTS: { type: string; text: string }[] = [
  { type: "incident.created", text: "A silent trigger opened a new incident. `data.incident` is the full incident." },
  { type: "incident.updated", text: "News on an open incident: a payment tried in safety mode, a new location, the customer unlocking normally. `data.change` is the new timeline entry." },
  { type: "incident.status_changed", text: "Your control room changed the status, added a note or responder details. `data.changes` lists the new timeline entries." },
  { type: "checkin.reminder_due", text: "A customer's check-in runs out in 24 hours: remind them in your app. `data.customer`, `data.deadline`." },
  { type: "ping", text: "Sent only by POST /v1/webhooks/{id}/test." },
];

export const WEBHOOK_SIGNING = {
  headers: [
    { name: "webhook-id", text: "The event id (`evt_…`). Same on every retry: use it to ignore repeats." },
    { name: "webhook-timestamp", text: "Seconds since 1970 when this attempt was sent. Reject if more than 5 minutes off." },
    { name: "webhook-signature", text: "`v1,` + base64 HMAC-SHA256 of `{id}.{timestamp}.{raw body}`, keyed with the base64-decoded part of your secret after `whsec_`." },
  ],
  retries:
    "Any 2xx answer within 5 seconds counts as delivered. Otherwise we retry after 5 s, 1 min, 5 min, 30 min, 2 h, 6 h and 24 h. The format follows the Standard Webhooks specification, so its libraries can verify it.",
  verify: `import { createHmac, timingSafeEqual } from "node:crypto";

// rawBody: the request body exactly as received (before JSON.parse)
function verify(secret, headers, rawBody) {
  const id = headers["webhook-id"], ts = headers["webhook-timestamp"];
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const want = createHmac("sha256", key).update(\`\${id}.\${ts}.\${rawBody}\`).digest("base64");
  return headers["webhook-signature"].split(" ").some((s) => {
    const got = s.split(",")[1] ?? "";
    return got.length === want.length && timingSafeEqual(Buffer.from(got), Buffer.from(want));
  });
}`,
  example: {
    id: "evt_5d2a9c1e7b3f4a6d8e0c1b2a",
    type: "incident.created",
    created_at: "2026-12-14T21:14:03.000Z",
    livemode: false,
    data: { incident: { object: "incident", id: "inc_4f1c9a2b7d3e8f6a0b5c", type: "DURESS", status: "open", title: "Thandi used the Safety PIN", customer: { ref: "cus_8841", first_name: "Thandi" } } },
  },
};


export const ERROR_CODES: { status: number; code: string; text: string }[] = [
  { status: 400, code: "invalid_request / invalid_json", text: "A field is missing or wrong; `field` names it." },
  { status: 401, code: "missing_api_key / invalid_api_key", text: "No key, or the key is wrong or revoked." },
  { status: 403, code: "live_not_enabled / sandbox_only", text: "Live keys work only after approval; some test tools work only with sandbox keys." },
  { status: 404, code: "customer_not_found / contact_not_found / incident_not_found / webhook_not_found / not_found", text: "Nothing at that ref, id or path." },
  { status: 409, code: "idempotency_conflict / conflict", text: "Key reused for a different request, or a clash: retry." },
  { status: 409, code: "invalid_transition / incident_closed", text: "Incident statuses only move forward; a closed incident can't change." },
  { status: 413, code: "too_large", text: "Bodies are limited to 16 KB." },
  { status: 429, code: "rate_limited", text: "Daily limit reached (sandbox 2,000; live 200,000)." },
  { status: 500, code: "server_error", text: "Our fault. Safe to retry with the same Idempotency-Key." },
];

/** Endpoints that answer 201 Created. */
export const CREATED = ["create-customer", "add-contact", "create-webhook"];

export function openApiSpec(origin: string) {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const e of ENDPOINTS) {
    const p = e.path.replace(/^\/v1/, "");
    const idName = e.path.startsWith("/v1/incidents") ? "Incident id" : e.path.startsWith("/v1/webhooks") ? "Webhook id" : "Contact id";
    const params = [
      ...[...e.path.matchAll(/\{(\w+)\}/g)].map((m) => ({
        name: m[1],
        in: "path",
        required: true,
        schema: { type: "string" },
        description: m[1] === "ref" ? "Your customer reference" : idName,
      })),
      ...(e.query ?? []).map((q) => ({ name: q.name, in: "query", required: false, schema: { type: q.type }, description: q.text })),
    ];
    const headers = e.idempotent
      ? [{ name: "Idempotency-Key", in: "header", required: false, schema: { type: "string", maxLength: 100 }, description: "Retries with the same key return the first response." }]
      : [];
    const properties = Object.fromEntries(
      (e.fields ?? []).map((f) => [
        f.name,
        f.type === "array"
          ? { type: "array", items: { type: "string" }, description: f.text }
          : { type: f.type === "integer" ? "integer" : f.type === "boolean" ? "boolean" : f.type === "object" ? "object" : "string", description: f.text },
      ]),
    );
    const required = (e.fields ?? []).filter((f) => f.required).map((f) => f.name);
    (paths[p] ??= {})[e.method.toLowerCase()] = {
      operationId: e.id,
      tags: [e.group],
      summary: e.summary,
      description: e.description,
      parameters: [...params, ...headers],
      ...(e.body && {
        requestBody: {
          required: true,
          content: { "application/json": { schema: { type: "object", properties, ...(required.length && { required }) }, example: e.body } },
        },
      }),
      responses: {
        [CREATED.includes(e.id) ? "201" : "200"]: { description: "OK", content: { "application/json": { example: e.response } } },
        default: { description: "Error", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
      },
    };
  }
  return {
    openapi: "3.1.0",
    info: {
      title: "CoveyPay Safety API",
      version: API_VERSION,
      description:
        "Duress (Safety PIN) mode, guardian alerts, check-in alerts and unusual-spending checks for banking, wallet, insurance and security apps, with incidents and signed webhooks for control rooms. Amounts are integer cents in ZAR. Sandbox keys (cps_test_…) never send SMS and mark every alert as a sandbox test.",
      contact: { name: "CoveyPay", url: `${origin}/developers` },
    },
    servers: [{ url: `${origin}/api/partner/v1`, description: "CoveyPay Safety API" }],
    security: [{ bearerAuth: [] }],
    paths,
    components: {
      securitySchemes: { bearerAuth: { type: "http", scheme: "bearer", description: "cps_test_… or cps_live_…" } },
      schemas: {
        Error: {
          type: "object",
          properties: {
            error: {
              type: "object",
              properties: { code: { type: "string" }, message: { type: "string" }, field: { type: "string" }, request_id: { type: "string" } },
            },
          },
        },
      },
    },
  };
}

export const API_VERSION = "1.1.0";

/** Rules every integrator needs. Text uses `backticks` for code. Shared by /developers and the reference. */
export const GUIDE: { title: string; text: string }[] = [
  {
    title: "Keys and modes",
    text: "Send `Authorization: Bearer cps_test_…` on every call. Sandbox keys mark every alert as a test and never send SMS. Live keys (`cps_live_…`) are issued after a security review and a signed operator agreement. Keep keys on your servers, never in an app.",
  },
  {
    title: "Retries",
    text: "Add an `Idempotency-Key` header to POST calls. If you retry with the same key you get the first answer back (with `Idempotent-Replayed: true`), so a payment decision or alert is never doubled.",
  },
  { title: "Money", text: "Amounts are whole cents in rand: `25000` is R 250.00. Decimals are rejected." },
  {
    title: "Personal information (POPIA)",
    text: "We only need your own customer reference, a first name, guardians' names and optional phone numbers, and location only during an alert. CoveyPay acts as your operator. DELETE a customer to erase everything about them.",
  },
  {
    title: "Limits",
    text: "Requests are limited per key per day: sandbox 2,000, live 200,000 (resets at midnight SAST). Bodies are limited to 16 KB. Every response has a `Request-Id` header (errors also carry `request_id` in the body); quote it when you contact us.",
  },
];
