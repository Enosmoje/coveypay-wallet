import { NextRequest, NextResponse } from "next/server";
import { scanStore } from "@/lib/scam/scan";
import { clientKey, rateLimit } from "@/lib/rateLimit";
import { publicGate } from "@/lib/security/traps";

export const runtime = "nodejs";
export const maxDuration = 30;

/** POST /api/scan-store { url } -> Scam Shield report */
export async function POST(req: NextRequest) {
  const blocked = await publicGate(req);
  if (blocked) return blocked;
  if (!(await rateLimit(`scan:${clientKey(req)}`, 20, 60_000))) {
    return NextResponse.json({ error: "Too many scans. Wait a minute and try again." }, { status: 429 });
  }
  const body = await req.json().catch(() => ({}));
  try {
    const result = await scanStore(String(body.url ?? ""));
    return NextResponse.json(result);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message || "Couldn't scan that link." }, { status: 400 });
  }
}
