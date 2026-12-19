import { NextRequest, NextResponse } from "next/server";
import { contactByToken, listAlerts, markAccepted, setContactPush, type SafetyContact } from "@/lib/safety/contacts";
import { isValidSubscription, pushConfigured } from "@/lib/push";
import { mapLink } from "@/lib/safety/location";
import { clientKey, rateLimit } from "@/lib/rateLimit";
import { brandForOwner } from "@/lib/partner/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * For safety contacts. The private link's secret is the only key: no account
 * needed. GET shows the alerts; POST turns phone notifications on or off.
 */

async function guardianView(c: SafetyContact) {
  const [alerts, brand] = await Promise.all([listAlerts(c.ownerKey, 30, c.createdAt - 1), brandForOwner(c.ownerKey).catch(() => null)]);
  return {
    owner: c.ownerName,
    brand,
    contact: { name: c.name, relation: c.relation },
    devices: c.pushSubs.length,
    pushAvailable: pushConfigured(),
    vapidKey: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() ?? null,
    alerts: alerts.map((a) => ({
      id: a.id,
      kind: a.kind,
      title: a.title,
      body: a.body,
      createdAt: a.createdAt,
      location: a.location ? { ...a.location, map: mapLink(a.location) } : null,
    })),
  };
}

function bad(msg = "This safety link isn't valid any more. Ask for a new one.") {
  return NextResponse.json({ error: msg }, { status: 404 });
}

export async function GET(req: NextRequest) {
  if (!(await rateLimit(`guardian:${clientKey(req)}`, 60, 60_000))) return NextResponse.json({ error: "Too many requests." }, { status: 429 });
  const c = await contactByToken(req.nextUrl.searchParams.get("t") ?? "");
  if (!c) return bad();
  await markAccepted(c);
  return NextResponse.json(await guardianView(c), { headers: { "cache-control": "no-store" } });
}

export async function POST(req: NextRequest) {
  if (!(await rateLimit(`guardian:${clientKey(req)}`, 30, 60_000))) return NextResponse.json({ error: "Too many requests." }, { status: 429 });
  const body = await req.json().catch(() => ({}));
  const c = await contactByToken(String(body.t ?? ""));
  if (!c) return bad();
  if (body.op === "subscribe") {
    if (!isValidSubscription(body.subscription)) return NextResponse.json({ error: "Couldn't turn on notifications." }, { status: 400 });
    const subs = c.pushSubs.filter((s) => s.endpoint !== body.subscription.endpoint);
    subs.push({ endpoint: body.subscription.endpoint, keys: body.subscription.keys });
    await setContactPush(c, subs);
  } else if (body.op === "unsubscribe") {
    await setContactPush(c, c.pushSubs.filter((s) => s.endpoint !== String(body.endpoint ?? "")));
  } else {
    return NextResponse.json({ error: "Unknown request" }, { status: 400 });
  }
  const fresh = await contactByToken(String(body.t));
  return NextResponse.json(fresh ? await guardianView(fresh) : { ok: true });
}
