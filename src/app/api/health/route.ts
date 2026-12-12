import { NextResponse } from "next/server";
import { safeBrowsing, safeBrowsingKey } from "@/lib/scam/scan";
import { getUsdZar } from "@/lib/fx";
import { supabaseAuthConfigured, supabaseConfigured } from "@/lib/supabase/server";
import { pushConfigured } from "@/lib/push";
import { smsProvider } from "@/lib/safety/sms";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/health -> which outside services are configured and working.
 * Never returns key values, only whether they're set.
 */
export async function GET() {
  const key = safeBrowsingKey();
  const [sb, fx] = await Promise.all([
    key ? safeBrowsing("https://testsafebrowsing.appspot.com/s/phishing.html") : Promise.resolve(null),
    getUsdZar(),
  ]);
  return NextResponse.json({
    sessionSecret: (process.env.SESSION_SECRET ?? "").length >= 32 ? "set" : "MISSING or shorter than 32 characters",
    safeBrowsing: !key
      ? { status: "off", hint: "GOOGLE_SAFE_BROWSING_API_KEY is not set for this deployment. Add it in Vercel, then Redeploy." }
      : sb!.status === "ok"
        ? { status: "ok", keyLength: key.length, testPageFlagged: sb!.threats.length > 0 }
        : { status: "error", keyLength: key.length, error: sb!.error },
    fx: { source: fx.source, rate: fx.rate },
    supabase: supabaseConfigured()
      ? "set (accounts on)"
      : supabaseAuthConfigured()
        ? "partly set: SUPABASE_SERVICE_ROLE_KEY missing"
        : "off (demo mode only)",
    push: pushConfigured() ? "set (notifications on)" : "off",
    sms: smsProvider() ?? "off (optional: safety alerts by SMS)",
    anthropic: process.env.ANTHROPIC_API_KEY ? "set" : "off (optional)",
    email: process.env.RESEND_API_KEY ? `set (sends as ${process.env.CONTACT_FROM_EMAIL ?? "default"})` : "off",
    inboundEmail: process.env.RESEND_WEBHOOK_SECRET ? "set (hello@ emails reach the admin inbox)" : "off",
    vercelEnv: process.env.VERCEL_ENV ?? "local",
    commit: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? null,
  });
}
