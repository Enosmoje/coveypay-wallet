import { NextRequest, NextResponse } from "next/server";
import { currentAccount } from "@/lib/supabase/server";
import { lockedResponse } from "@/lib/security/lock";
import { isDuress } from "@/lib/safety/duress";
import { dbLedgerHistory } from "@/lib/wallet/dbStore";
import { loadState, toPublic } from "@/lib/wallet/store";
import { availableMonths, buildStatement, monthOf, statementCsv } from "@/lib/wallet/statement";
import { statementPdf } from "@/lib/wallet/statementPdf";
import { clientKey, rateLimit } from "@/lib/rateLimit";
import { accountGate } from "@/lib/security/traps";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/statement?month=YYYY-MM&format=json|pdf|csv */
export async function GET(req: NextRequest) {
  const blocked = await accountGate((await currentAccount())?.id);
  if (blocked) return blocked;
  if (!(await rateLimit(`stmt:${clientKey(req)}`, 30, 60_000))) return NextResponse.json({ error: "Too many requests." }, { status: 429 });
  const account = await currentAccount();
  const st = await loadState();
  const locked = await lockedResponse(st);
  if (locked) return locked;
  // Safety mode: statements would show the real balance.
  if (isDuress(st)) return NextResponse.json({ error: "Statements are temporarily unavailable. Please try again later." }, { status: 503 });
  const url = new URL(req.url);
  const month = url.searchParams.get("month") ?? monthOf(Date.now());
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return NextResponse.json({ error: "Month must look like 2026-12." }, { status: 400 });
  const format = url.searchParams.get("format") ?? "json";

  const state = st;
  const ledger = account ? await dbLedgerHistory(account, 400, 5000) : state.ledger;
  const { cards } = toPublic(state);
  const s = buildStatement(ledger, cards, state.wallet.balanceZarCents, month, { historyComplete: !!account, walletCreatedAt: state.wallet.createdAt });
  const file = `CoveyPay-statement-${month}`;

  if (format === "csv") {
    return new NextResponse(statementCsv(s), {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="${file}.csv"`,
        "cache-control": "no-store",
      },
    });
  }
  if (format === "pdf") {
    const bytes = await statementPdf(s, state.wallet.ownerName, account?.email ?? null);
    return new NextResponse(Buffer.from(bytes), {
      headers: {
        "content-type": "application/pdf",
        "content-disposition": `attachment; filename="${file}.pdf"`,
        "cache-control": "no-store",
      },
    });
  }
  return NextResponse.json({ statement: s, months: availableMonths(ledger), holder: state.wallet.ownerName });
}
