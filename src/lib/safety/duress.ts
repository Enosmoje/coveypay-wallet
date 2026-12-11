import "server-only";
import type { LedgerEntry, PublicCard, Wallet, WalletState } from "@/lib/wallet/types";
import { DEFAULT_DECOY_CENTS, safetyOf, withSafety } from "./pin";

/**
 * Safety mode ("duress"), started by the Safety PIN.
 *
 * The app looks and works normally, but:
 *  - the balance shown is the small safety balance (e.g. R 1,500), and only that much can be spent;
 *    anything more is declined with an ordinary "Insufficient funds";
 *  - top-ups and large deposits are hidden from the history, statements are "unavailable";
 *  - nothing on the phone hints that an alert went out; notifications to the
 *    owner's own devices are held back (the criminals may be holding the phone);
 *  - safety contacts get an urgent alert (with location if allowed) and an alert for every payment attempt.
 * It ends only when the owner unlocks with the normal PIN.
 */

export const isDuress = (s: WalletState) => !!safetyOf(s).duress;

export function activateDuress(s: WalletState, now = Date.now()): { state: WalletState; started: boolean } {
  if (isDuress(s)) return { state: s, started: false };
  const decoy = Math.min(s.wallet.balanceZarCents, safetyOf(s).decoyCents ?? DEFAULT_DECOY_CENTS);
  return { state: withSafety(s, { duress: { since: now, decoyLeftCents: Math.max(0, decoy) } }), started: true };
}

export function clearDuress(s: WalletState): { state: WalletState; cleared: boolean } {
  if (!isDuress(s)) return { state: s, cleared: false };
  return { state: withSafety(s, { duress: undefined }), cleared: true };
}

export const decoyLeft = (s: WalletState) => safetyOf(s).duress?.decoyLeftCents ?? 0;

/** "Insufficient funds" when a payment is bigger than what's left of the safety balance. */
export function duressDecline(s: WalletState, totalZarCents: number): string | null {
  if (!isDuress(s)) return null;
  return totalZarCents > decoyLeft(s) ? "Insufficient funds" : null;
}

export function spendDecoy(s: WalletState, totalZarCents: number): WalletState {
  const d = safetyOf(s).duress;
  if (!d) return s;
  return withSafety(s, { duress: { ...d, decoyLeftCents: Math.max(0, d.decoyLeftCents - totalZarCents) } });
}

/** What the phone shows in safety mode: the safety balance, and no top-ups in the history. */
export function maskForDuress<T extends { wallet: Wallet; cards: PublicCard[]; ledger: LedgerEntry[] }>(s: WalletState, view: T): T {
  if (!isDuress(s)) return view;
  return {
    ...view,
    wallet: { ...view.wallet, balanceZarCents: Math.min(view.wallet.balanceZarCents, decoyLeft(s)) },
    ledger: view.ledger.filter((e) => e.type !== "DEPOSIT"),
  };
}
