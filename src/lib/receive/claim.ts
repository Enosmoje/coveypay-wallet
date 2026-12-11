import "server-only";
import { getOrCreateUser } from "@/lib/security/session";
import { isRequestUsed, markRequestUsed, receiveFunds } from "@/lib/wallet/engine";
import { saveState } from "@/lib/wallet/store";
import type { LedgerEntry, WalletState } from "@/lib/wallet/types";
import { markClaimed, pendingFor } from "./store";

/**
 * Credits any money other people sent to this wallet since it last loaded.
 * Each incoming payment carries its own ID, so it can only be credited once,
 * even if two devices load the wallet at the same moment.
 */
export async function claimIncoming(state: WalletState): Promise<{ state: WalletState; received: LedgerEntry[] }> {
  let pending;
  try {
    const user = await getOrCreateUser();
    pending = await pendingFor(user.id);
  } catch (e) {
    console.error("[receive] couldn't check incoming payments:", (e as Error).message);
    return { state, received: [] };
  }
  if (!pending.length) return { state, received: [] };

  let next = state;
  const received: LedgerEntry[] = [];
  for (const inc of pending) {
    const already = isRequestUsed(next, inc.id) || next.ledger.some((e) => e.requestId === inc.id);
    if (already) continue;
    next = markRequestUsed(receiveFunds(next, inc), inc.id);
    received.push(next.ledger[0]);
  }
  if (received.length) {
    try {
      await saveState(next);
    } catch (e) {
      // e.g. another device saved first: leave the payments pending, the next load credits them.
      console.warn("[receive] claim not saved:", (e as Error).message);
      return { state, received: [] };
    }
  }
  await markClaimed(pending.map((p) => p.id));
  return { state: next, received };
}
