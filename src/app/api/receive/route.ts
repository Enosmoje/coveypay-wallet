import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { loadState } from "@/lib/wallet/store";
import { lockedResponse } from "@/lib/security/lock";
import { getOrCreateUser } from "@/lib/security/session";
import { isDuress } from "@/lib/safety/duress";
import { ensureLink, recentIncoming, RECEIVE_MAX_CENTS } from "@/lib/receive/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** A stable, simulated 10-digit account number for showing EFT details in the prototype. */
function simulatedAccountNumber(code: string) {
  const n = BigInt(`0x${createHash("sha256").update(`cp-acct:${code}`).digest("hex").slice(0, 14)}`) % 10_000_000_000n;
  return n.toString().padStart(10, "0");
}

/** GET /api/receive -> this wallet's pay link, PayShap ID, EFT details and recent money in. */
export async function GET(req: NextRequest) {
  const state = await loadState();
  const locked = await lockedResponse(state);
  if (locked) return locked;
  const user = await getOrCreateUser();
  const link = await ensureLink(user.id, state.wallet.ownerName);
  const recent = isDuress(state) ? [] : await recentIncoming(user.id, 10);
  return NextResponse.json({
    code: link.code,
    displayName: link.displayName,
    payLink: `${req.nextUrl.origin}/pay/${link.code}`,
    shapId: `${link.code.toLowerCase()}@coveypay`,
    eft: {
      bank: "[Sponsor bank]",
      accountName: `CoveyPay ${link.displayName}`,
      accountNumber: simulatedAccountNumber(link.code),
      branchCode: "[Universal branch code]",
      reference: `CP-${link.code}`,
    },
    maxCents: RECEIVE_MAX_CENTS,
    recent: recent.map((r) => ({ id: r.id, amountCents: r.amountCents, payerName: r.payerName, reference: r.reference, method: r.method, createdAt: r.createdAt })),
  });
}
