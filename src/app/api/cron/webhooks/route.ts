import { NextRequest, NextResponse } from "next/server";
import { cronAuthorized } from "@/lib/cron";
import { runWebhookSweep } from "@/lib/partner/webhooks";
import { notifySecurityEvents } from "@/lib/security/traps";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Retries partner alerts that didn't get through. Every minute (Supabase pg_cron). */
async function handle(req: NextRequest) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const r = await runWebhookSweep();
  if (r.due) console.log("[cron/webhooks]", JSON.stringify(r));
  const security = await notifySecurityEvents().catch((e) => (console.error("[cron/security]", e.message), 0));
  return NextResponse.json({ ok: true, ...r, security_events: security });
}

export const GET = handle;
export const POST = handle;
