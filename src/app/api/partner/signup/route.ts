import { NextResponse, type NextRequest } from "next/server";
import { ApiError, createSandboxPartner } from "@/lib/partner/core";
import { publicGate } from "@/lib/security/traps";

/** Self-serve sandbox key: company + email in, a cps_test_ key out (shown once). */
export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const blocked = await publicGate(req);
  if (blocked) return blocked;
  try {
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "unknown";
    const r = await createSandboxPartner({ company: b.company, email: b.email, ip });
    return NextResponse.json({ company: r.company, api_key: r.key, mode: "test" }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof ApiError) return NextResponse.json({ error: { code: e.code, message: e.message } }, { status: e.status });
    console.error("[partner-signup]", e);
    return NextResponse.json({ error: { code: "server_error", message: "Couldn't create the sandbox key. Try again." } }, { status: 500 });
  }
}
