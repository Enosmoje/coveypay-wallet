import { NextResponse } from "next/server";
import { authClient, supabaseAuthConfigured } from "@/lib/supabase/server";
import { clearSecurityState } from "@/lib/security/session";

export const runtime = "nodejs";

export async function POST() {
  if (supabaseAuthConfigured()) {
    const sb = await authClient();
    await sb.auth.signOut();
  }
  await clearSecurityState();
  return NextResponse.json({ ok: true });
}
