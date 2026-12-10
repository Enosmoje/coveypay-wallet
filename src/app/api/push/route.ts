import { after, NextRequest, NextResponse } from "next/server";
import { listSubscriptions, preparePush, pushConfigured, removeSubscription, saveSubscription } from "@/lib/push";
import { currentAccount } from "@/lib/supabase/server";
import { isUnlocked } from "@/lib/security/session";
import { clientKey, rateLimit } from "@/lib/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET -> is push available, the public key, how many devices are subscribed */
export async function GET(req: NextRequest) {
  const subs = pushConfigured() ? await listSubscriptions().catch(() => []) : [];
  const mine = req.headers.get("x-push-endpoint");
  return NextResponse.json({
    configured: pushConfigured(),
    publicKey: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? null,
    devices: subs.length,
    thisDevice: !!mine && subs.some((s) => s.endpoint === mine),
  });
}

/**
 * POST { op: "subscribe", subscription, label }
 *      { op: "unsubscribe", endpoint }
 *      { op: "test" }
 */
export async function POST(req: NextRequest) {
  if (!pushConfigured()) return NextResponse.json({ error: "Notifications aren't set up on this server yet." }, { status: 503 });
  if (!rateLimit(`push:${clientKey(req)}`, 20, 60_000)) return NextResponse.json({ error: "Too many requests." }, { status: 429 });
  if ((await currentAccount()) && !(await isUnlocked())) {
    return NextResponse.json({ locked: true, error: "Verify it's you first." }, { status: 423 });
  }
  const body = await req.json().catch(() => ({}));
  try {
    if (body.op === "subscribe") {
      await saveSubscription(body.subscription, String(body.label ?? "This device"));
      return NextResponse.json({ ok: true });
    }
    if (body.op === "unsubscribe") {
      await removeSubscription(String(body.endpoint ?? ""));
      return NextResponse.json({ ok: true });
    }
    if (body.op === "test") {
      const send = await preparePush({
        title: "CoveyPay notifications are on ✅",
        body: "You'll get payment approvals, receipts and security alerts here.",
        url: "/dashboard/security",
        tag: "test",
      });
      after(send);
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: "Unknown op" }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
