import { NextRequest, NextResponse } from "next/server";
import { cronAuthorized } from "@/lib/cron";
import { runWebhookSweep } from "@/lib/partner/webhooks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Retries partner alerts that didn't get through. Every minute (Supabase pg_cron). */
async function handle(req: NextRequest) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const r = await runWebhookSweep();
  if (r.due) console.log("[cron/webhooks]", JSON.stringify(r));
  return NextResponse.json({ ok: true, ...r });
}

export const GET = handle;
export const POST = handle;
