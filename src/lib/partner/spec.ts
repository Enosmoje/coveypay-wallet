/**
 * One description of every endpoint, used for the OpenAPI file and the
 * /developers page so the two never disagree.
 */

export type Endpoint = {
  id: string;
  group: "Customers" | "Guardians" | "Duress" | "Spending" | "Alerts" | "Utility";
  method: "GET" | "POST" | "PATCH" | "DELETE";
  path: string;
  summary: string;
  description: string;
  body?: Record<string, unknown>;
  fields?: { name: string; type: string; required?: boolean; text: string }[];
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
    description: "Includes whether safety mode is on and the balance to show while it is.",
    response: customerExample,
  },
  {
    id: "update-customer",
    group: "Customers",
    method: "PATCH",
    path: "/v1/customers/{ref}",
    summary: "Change settings",
    description: "Change the first name, the decoy balance or unusual-spending alerts.",
    body: { decoy_balance_cents: 100000, anomaly_alerts: true },
    fields: [
      { name: "first_name", type: "string", text: "First name only." },
      { name: "decoy_balance_cents", type: "integer", text: "R 200 – R 5,000 in cents." },
      { name: "anomaly_alerts", type: "boolean", text: "Turn unusual-spending alerts on or off." },
    ],
    response: { ...customerExample, decoy_balance_cents: 100000 },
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
];

export const ERROR_CODES: { status: number; code: string; text: string }[] = [
  { status: 400, code: "invalid_request / invalid_json", text: "A field is missing or wrong; `field` names it." },
  { status: 401, code: "missing_api_key / invalid_api_key", text: "No key, or the key is wrong or revoked." },
  { status: 403, code: "live_not_enabled", text: "Live keys work only after approval." },
  { status: 404, code: "customer_not_found / contact_not_found / not_found", text: "Nothing at that ref, id or path." },
  { status: 409, code: "idempotency_conflict / conflict", text: "Key reused for a different request, or a clash: retry." },
  { status: 413, code: "too_large", text: "Bodies are limited to 16 KB." },
  { status: 429, code: "rate_limited", text: "Daily limit reached (sandbox 2,000; live 200,000)." },
  { status: 500, code: "server_error", text: "Our fault. Safe to retry with the same Idempotency-Key." },
];

export function openApiSpec(origin: string) {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const e of ENDPOINTS) {
    const p = e.path.replace(/^\/v1/, "");
    const params = [...e.path.matchAll(/\{(\w+)\}/g)].map((m) => ({
      name: m[1],
      in: "path",
      required: true,
      schema: { type: "string" },
      description: m[1] === "ref" ? "Your customer reference" : "Contact id",
    }));
    const headers = e.idempotent
      ? [{ name: "Idempotency-Key", in: "header", required: false, schema: { type: "string", maxLength: 100 }, description: "Retries with the same key return the first response." }]
      : [];
    const properties = Object.fromEntries(
      (e.fields ?? []).map((f) => [f.name, { type: f.type === "integer" ? "integer" : f.type === "boolean" ? "boolean" : f.type === "object" ? "object" : "string", description: f.text }]),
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
        [e.id === "create-customer" || e.id === "add-contact" ? "201" : "200"]: { description: "OK", content: { "application/json": { example: e.response } } },
        default: { description: "Error", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
      },
    };
  }
  return {
    openapi: "3.1.0",
    info: {
      title: "CoveyPay Safety API",
      version: "1.0.0",
      description:
        "Duress (Safety PIN) mode, guardian alerts and unusual-spending checks for your banking or wallet app. Amounts are integer cents in ZAR. Sandbox keys (cps_test_…) never send SMS and mark every alert as a sandbox test.",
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

export const API_VERSION = "1.0.0";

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
