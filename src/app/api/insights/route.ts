import { NextResponse } from "next/server";
import { currentAccount } from "@/lib/supabase/server";
import { lockedResponse } from "@/lib/security/lock";
import { isDuress } from "@/lib/safety/duress";
import { dbLedgerHistory } from "@/lib/wallet/dbStore";
import { loadState, toPublic } from "@/lib/wallet/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/insights -> transaction history for the Spending page (accounts: up to a year). */
export async function GET() {
  const account = await currentAccount();
  const state = await loadState();
  const locked = await lockedResponse(state);
  if (locked) return locked;
  let ledger = account ? await dbLedgerHistory(account) : state.ledger;
  // Safety mode: money that came in stays hidden (see lib/safety/duress.ts).
  if (isDuress(state)) ledger = ledger.filter((e) => e.type !== "DEPOSIT");
  const { cards } = toPublic(state);
  return NextResponse.json({ ledger, cards, mode: account ? "account" : "demo" });
}
