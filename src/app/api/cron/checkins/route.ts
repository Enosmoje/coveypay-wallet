import { NextRequest, NextResponse } from "next/server";
import { createHash, timingSafeEqual } from "node:crypto";
import { runCheckinSweep } from "@/lib/safety/checkin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Sends check-in reminders and alerts. Called hourly by Supabase pg_cron (via
 * pg_net) and daily by Vercel Cron as a backup; both send
 * "Authorization: Bearer <CRON_SECRET>".
 */
function authorized(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 32) return false;
  const got = req.headers.get("authorization") ?? "";
  const a = createHash("sha256").update(got).digest();
  const b = createHash("sha256").update(`Bearer ${secret}`).digest();
  return timingSafeEqual(a, b);
}

async function handle(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const started = Date.now();
  const r = await runCheckinSweep();
  console.log("[cron/checkins]", JSON.stringify({ ...r, ms: Date.now() - started }));
  return NextResponse.json({ ok: true, ...r });
}

export const GET = handle;
export const POST = handle;
