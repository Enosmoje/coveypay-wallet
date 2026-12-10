import { NextResponse } from "next/server";
import { authClient, supabaseAuthConfigured } from "@/lib/supabase/server";

export const runtime = "nodejs";

export async function POST() {
  if (supabaseAuthConfigured()) {
    const sb = await authClient();
    await sb.auth.signOut();
  }
  return NextResponse.json({ ok: true });
}
