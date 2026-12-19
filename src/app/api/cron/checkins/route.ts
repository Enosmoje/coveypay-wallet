import { NextRequest, NextResponse } from "next/server";
import { cronAuthorized } from "@/lib/cron";
import { runCheckinSweep } from "@/lib/safety/checkin";
import { partnerCheckinMissed, partnerCheckinReminder } from "@/lib/partner/safety";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Check-in reminders and alerts: hourly (Supabase pg_cron) plus daily (Vercel Cron) as a backup. */
async function handle(req: NextRequest) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const started = Date.now();
  const r = await runCheckinSweep(Date.now(), 300, { missed: partnerCheckinMissed, reminder: partnerCheckinReminder });
  console.log("[cron/checkins]", JSON.stringify({ ...r, ms: Date.now() - started }));
  return NextResponse.json({ ok: true, ...r });
}

export const GET = handle;
export const POST = handle;
