import { NextResponse, type NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import { ApiError, authenticate, sha256, type Body, type Partner } from "@/lib/partner/core";
import { getSavedRequest, saveRequest } from "@/lib/partner/store";
import {
  addCustomerContact,
  authorize,
  customerJson,
  deleteCustomer,
  deleteCustomerContact,
  duress,
  customerWithCheckin,
  getCustomer,
  listCustomerAlerts,
  partnerCheckin,
  partnerCheckinStatus,
  simulateMissedCheckin,
  updateIncidentAndNotify,
  listCustomerContacts,
  newContactInvite,
  scoreTransaction,
  testAlert,
  updateCustomer,
  upsertCustomer,
} from "@/lib/partner/safety";
import { openApiSpec } from "@/lib/partner/spec";
import { getIncident, incidentJson, listIncidents } from "@/lib/partner/incidents";
import { createWebhook, deleteWebhook, listDeliveries, listWebhooks, testWebhook } from "@/lib/partner/webhooks";
import { isCanaryKey, recordTrip } from "@/lib/security/traps";

/** CoveyPay Safety API v1. Reference: /developers, spec: /api/partner/v1/openapi.json */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ path: string[] }> };
type Handler = (p: Partner, args: string[], body: Body, req: NextRequest) => Promise<{ status?: number; json: unknown }>;

const MAX_BODY = 16 * 1024;
const list = (data: unknown[]) => ({ object: "list", data });

const routes: { method: string; pattern: RegExp; run: Handler }[] = [
  { method: "GET", pattern: /^ping$/, run: async (p) => ({ json: { ok: true, partner: p.name, livemode: p.mode === "live" } }) },
  {
    method: "POST",
    pattern: /^customers$/,
    run: async (p, _a, b) => {
      const r = await upsertCustomer(p, b);
      return { status: r.created ? 201 : 200, json: customerJson(r.customer) };
    },
  },
  { method: "GET", pattern: /^customers\/([^/]+)$/, run: async (p, [ref]) => ({ json: await customerWithCheckin(await getCustomer(p, ref)) }) },
  { method: "PATCH", pattern: /^customers\/([^/]+)$/, run: async (p, [ref], b) => ({ json: await customerWithCheckin(await updateCustomer(p, ref, b)) }) },
  {
    method: "DELETE",
    pattern: /^customers\/([^/]+)$/,
    run: async (p, [ref]) => {
      await deleteCustomer(p, ref);
      return { json: { object: "customer", ref, deleted: true } };
    },
  },
  { method: "GET", pattern: /^customers\/([^/]+)\/contacts$/, run: async (p, [ref]) => ({ json: list(await listCustomerContacts(p, ref)) }) },
  {
    method: "POST",
    pattern: /^customers\/([^/]+)\/contacts$/,
    run: async (p, [ref], b, req) => ({ status: 201, json: await addCustomerContact(p, ref, b, req.nextUrl.origin) }),
  },
  {
    method: "DELETE",
    pattern: /^customers\/([^/]+)\/contacts\/([0-9a-f-]{36})$/,
    run: async (p, [ref, id]) => {
      await deleteCustomerContact(p, ref, id);
      return { json: { object: "contact", id, deleted: true } };
    },
  },
  {
    method: "POST",
    pattern: /^customers\/([^/]+)\/contacts\/([0-9a-f-]{36})\/invite$/,
    run: async (p, [ref, id], _b, req) => ({ json: await newContactInvite(p, ref, id, req.nextUrl.origin) }),
  },
  { method: "POST", pattern: /^customers\/([^/]+)\/duress$/, run: async (p, [ref], b) => ({ json: await duress(p, ref, b) }) },
  { method: "POST", pattern: /^customers\/([^/]+)\/duress\/authorize$/, run: async (p, [ref], b) => ({ json: await authorize(p, ref, b) }) },
  { method: "POST", pattern: /^customers\/([^/]+)\/transactions$/, run: async (p, [ref], b) => ({ json: await scoreTransaction(p, ref, b) }) },
  { method: "GET", pattern: /^customers\/([^/]+)\/alerts$/, run: async (p, [ref]) => ({ json: list(await listCustomerAlerts(p, ref)) }) },
  { method: "POST", pattern: /^customers\/([^/]+)\/alerts\/test$/, run: async (p, [ref]) => ({ json: await testAlert(p, ref) }) },
  // check-in alert
  { method: "POST", pattern: /^customers\/([^/]+)\/checkin$/, run: async (p, [ref]) => ({ json: await partnerCheckin(p, ref) }) },
  { method: "GET", pattern: /^customers\/([^/]+)\/checkin$/, run: async (p, [ref]) => ({ json: await partnerCheckinStatus(p, ref) }) },
  { method: "POST", pattern: /^customers\/([^/]+)\/checkin\/simulate-missed$/, run: async (p, [ref]) => ({ json: await simulateMissedCheckin(p, ref) }) },
  // incidents (control room)
  { method: "GET", pattern: /^incidents$/, run: async (p, _a, _b, req) => ({ json: list(await listIncidents(p, req.nextUrl.searchParams)) }) },
  { method: "GET", pattern: /^incidents\/([^/]+)$/, run: async (p, [id]) => ({ json: await getIncident(p, id) }) },
  { method: "PATCH", pattern: /^incidents\/([^/]+)$/, run: async (p, [id], b) => ({ json: incidentJson(await updateIncidentAndNotify(p, id, b)) }) },
  // webhooks
  { method: "POST", pattern: /^webhooks$/, run: async (p, _a, b) => ({ status: 201, json: await createWebhook(p, b) }) },
  { method: "GET", pattern: /^webhooks$/, run: async (p) => ({ json: list(await listWebhooks(p)) }) },
  {
    method: "DELETE",
    pattern: /^webhooks\/(wh_[a-f0-9]{20})$/,
    run: async (p, [id]) => {
      await deleteWebhook(p, id);
      return { json: { object: "webhook", id, deleted: true } };
    },
  },
  { method: "POST", pattern: /^webhooks\/(wh_[a-f0-9]{20})\/test$/, run: async (p, [id]) => ({ json: await testWebhook(p, id) }) },
  { method: "GET", pattern: /^webhooks\/(wh_[a-f0-9]{20})\/deliveries$/, run: async (p, [id]) => ({ json: list(await listDeliveries(p, id)) }) },
];

function reply(status: number, json: unknown, requestId: string, extra: Record<string, string> = {}) {
  return NextResponse.json(json, {
    status,
    headers: { "Request-Id": requestId, "Cache-Control": "no-store", ...extra },
  });
}

function errorReply(e: unknown, requestId: string) {
  if (e instanceof ApiError) {
    return reply(e.status, { error: { code: e.code, message: e.message, ...e.details, request_id: requestId } }, requestId);
  }
  console.error(`[partner-api] ${requestId}`, e);
  return reply(500, { error: { code: "server_error", message: "Something went wrong on our side. It's safe to retry with the same Idempotency-Key.", request_id: requestId } }, requestId);
}

async function handle(req: NextRequest, ctx: Ctx) {
  const requestId = `req_${randomUUID().replace(/-/g, "").slice(0, 20)}`;
  const path = (await ctx.params).path.map(decodeURIComponent).join("/");

  if (req.method === "GET" && path === "openapi.json") {
    return NextResponse.json(openApiSpec(req.nextUrl.origin), { headers: { "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=300" } });
  }

  try {
    const matches = routes.filter((r) => r.pattern.test(path));
    if (!matches.length) throw new ApiError(404, "not_found", `No endpoint at ${req.method} /v1/${path}. See /developers for the reference.`);
    const route = matches.find((r) => r.method === req.method);
    if (!route) throw new ApiError(405, "method_not_allowed", `Use ${matches.map((r) => r.method).join(" or ")} for /v1/${path}.`);

    if (isCanaryKey(req.headers.get("authorization"))) {
      // The key only exists in the fake credentials table: whoever holds it got it by probing our database.
      await recordTrip(req, "honeytoken_used", `canary partner key used: ${req.method} /${path}`);
      await new Promise((r) => setTimeout(r, 1000 + Math.random() * 1000));
      throw new ApiError(401, "invalid_api_key", "That API key isn't valid. Check it in your dashboard.");
    }
    const partner = await authenticate(req.headers.get("authorization"));

    let raw = "";
    let body: Body = {};
    if (req.method === "POST" || req.method === "PATCH") {
      raw = await req.text();
      if (raw.length > MAX_BODY) throw new ApiError(413, "too_large", "Request bodies are limited to 16 KB.");
      if (raw.trim()) {
        try {
          const parsed: unknown = JSON.parse(raw);
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
          body = parsed as Body;
        } catch {
          throw new ApiError(400, "invalid_json", "The body must be a JSON object.");
        }
      }
    }

    // Idempotency: a retried POST with the same key gets the first answer back.
    const idemKey = req.method === "POST" ? req.headers.get("idempotency-key") : null;
    const reqHash = sha256(`${req.method} ${path} ${raw}`);
    if (idemKey !== null) {
      if (!idemKey.trim() || idemKey.length > 100) throw new ApiError(400, "invalid_request", "Idempotency-Key must be 1–100 characters.");
      const prev = await getSavedRequest(partner.id, partner.mode, idemKey);
      if (prev) {
        if (prev.request_hash !== reqHash) {
          throw new ApiError(409, "idempotency_conflict", "This Idempotency-Key was already used with a different request.");
        }
        return reply(prev.status_code, prev.response, requestId, { "Idempotent-Replayed": "true" });
      }
    }

    const args = path.match(route.pattern)!.slice(1);
    const out = await route.run(partner, args, body, req);
    const status = out.status ?? 200;

    if (idemKey !== null) {
      await saveRequest(partner.id, partner.mode, idemKey, { request_hash: reqHash, status_code: status, response: out.json });
    }
    return reply(status, out.json, requestId);
  } catch (e) {
    return errorReply(e, requestId);
  }
}

export const GET = handle;
export const POST = handle;
export const PATCH = handle;
export const DELETE = handle;
export const PUT = handle;
