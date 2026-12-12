import { NextResponse, type NextRequest } from "next/server";
import { adminAccess } from "@/lib/admin/auth";
import { getBalance, getTransactions, investecBase, investecConfigured, investecIsSandbox, InvestecError, listAccounts } from "@/lib/investec/client";
import { replay, withTestPayments } from "@/lib/investec/replay";

/** Admin-only: Investec sandbox accounts, and a replay of an account through CoveyPay's spending checks. */
export const runtime = "nodejs";

const err = (status: number, error: string) => NextResponse.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
const day = (s: unknown) => (typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : undefined);

export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");
  if (origin && new URL(origin).host !== req.nextUrl.host) return err(403, "Not allowed.");
  const access = await adminAccess();
  if (!access.ok) return err(access.reason === "verify" ? 423 : access.reason === "signin" ? 401 : 403, access.reason === "verify" ? "Verify it's you again to continue." : "Not allowed.");
  if (!investecConfigured()) return err(503, "Investec isn't connected yet: add INVESTEC_CLIENT_ID, INVESTEC_CLIENT_SECRET and INVESTEC_API_KEY on Vercel.");

  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const started = Date.now();
  try {
    if (b.action === "accounts") {
      const accounts = await listAccounts();
      const withBalances = await Promise.all(
        accounts.slice(0, 20).map(async (a) => ({ ...a, balance: await getBalance(a.accountId).catch(() => null) })),
      );
      return NextResponse.json({ sandbox: investecIsSandbox(), base: investecBase(), ms: Date.now() - started, accounts: withBalances });
    }
    if (b.action === "replay") {
      if (typeof b.accountId !== "string") return err(400, "Choose an account.");
      const txns = await getTransactions(b.accountId, { fromDate: day(b.fromDate), toDate: day(b.toDate) });
      const input = b.testPayments === true ? withTestPayments(txns) : txns;
      return NextResponse.json({ ms: Date.now() - started, count: txns.length, ...replay(input) });
    }
    return err(400, "Unknown action.");
  } catch (e) {
    if (e instanceof InvestecError) return err(e.status, e.message);
    console.error("[admin-investec]", e);
    return err(502, "Couldn't reach Investec. Try again in a moment.");
  }
}
