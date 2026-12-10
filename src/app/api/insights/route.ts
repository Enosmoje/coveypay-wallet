import { NextResponse } from "next/server";
import { currentAccount } from "@/lib/supabase/server";
import { isUnlocked } from "@/lib/security/session";
import { dbLedgerHistory } from "@/lib/wallet/dbStore";
import { loadState, toPublic } from "@/lib/wallet/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/insights -> transaction history for the Spending page (accounts: up to a year). */
export async function GET() {
  const account = await currentAccount();
  if (account && !(await isUnlocked())) {
    return NextResponse.json({ locked: true, error: "Verify it's you to open your wallet." }, { status: 423 });
  }
  const state = await loadState();
  const ledger = account ? await dbLedgerHistory(account) : state.ledger;
  const { cards } = toPublic(state);
  return NextResponse.json({ ledger, cards, mode: account ? "account" : "demo" });
}
