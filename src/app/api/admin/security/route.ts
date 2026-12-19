import { NextResponse, type NextRequest } from "next/server";
import { adminAccess } from "@/lib/admin/auth";
import { unblock } from "@/lib/security/traps";

/** Admin-only: lift a block. */
export const runtime = "nodejs";
const err = (status: number, error: string) => NextResponse.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");
  if (origin && new URL(origin).host !== req.nextUrl.host) return err(403, "Not allowed.");
  const access = await adminAccess();
  if (!access.ok) return err(access.reason === "verify" ? 423 : access.reason === "signin" ? 401 : 403, access.reason === "verify" ? "Verify it's you again to continue." : "Not allowed.");
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const value = typeof b.value === "string" ? b.value.slice(0, 64) : "";
  if (!value) return err(400, "Nothing to unblock.");
  if (b.action === "unblock_ip") await unblock("ip", value);
  else if (b.action === "unblock_account") await unblock("actor", value);
  else return err(400, "Unknown action.");
  return NextResponse.json({ ok: true });
}
