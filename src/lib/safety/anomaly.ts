import "server-only";
import type { LedgerEntry, WalletState } from "@/lib/wallet/types";
import { centsToZar } from "@/lib/money";

/**
 * Unusual-spending rules. They look for the patterns of forced spending
 * (express kidnapping, a stolen unlocked phone): one big payment, many
 * payments in a row, the balance draining fast, big spending late at night,
 * and repeated declines (someone testing how much is there).
 */

export type AnomalyFlag = { code: "LARGE" | "BURST" | "DRAIN" | "NIGHT" | "DECLINES"; text: string };

const MIN = 60 * 1000;
const isPurchase = (e: LedgerEntry) => e.type === "PURCHASE";
const userDeclined = (e: LedgerEntry) => e.declineReason === "You declined this payment";

/** Hour of the day in South Africa (UTC+2, no daylight saving). */
const sastHour = (ts: number) => new Date(ts + 2 * 60 * MIN).getUTCHours();

/**
 * @param before the wallet before this payment
 * @param entry  the payment just approved or declined
 */
export function detectAnomalies(before: WalletState, entry: LedgerEntry, after: WalletState, now = Date.now()): AnomalyFlag[] {
  if (!isPurchase(entry) || userDeclined(entry)) return [];
  const flags: AnomalyFlag[] = [];
  const history = before.ledger.filter((e) => isPurchase(e) && e.id !== entry.id && !userDeclined(e));
  const amount = entry.zarAmountCents;

  // 1. Much bigger than this person usually spends.
  const pastOk = history.filter((e) => e.status === "COMPLETED" && now - e.createdAt > 60 * MIN);
  if (pastOk.length >= 5) {
    const biggest = Math.max(...pastOk.map((e) => e.zarAmountCents));
    if (amount >= 1_000_00 && amount >= biggest * 3) {
      flags.push({ code: "LARGE", text: `${centsToZar(amount)} is more than 3× the biggest usual payment (${centsToZar(biggest)})` });
    }
  } else if (amount >= 5_000_00) {
    flags.push({ code: "LARGE", text: `A large payment of ${centsToZar(amount)}` });
  }

  // 2. Many payments in a short time.
  const recent10 = [entry, ...history.filter((e) => now - e.createdAt <= 10 * MIN)];
  if (recent10.length >= 4) flags.push({ code: "BURST", text: `${recent10.length} payment attempts in 10 minutes` });

  // 3. Balance draining fast.
  const spentHour = [entry, ...history]
    .filter((e) => e.status === "COMPLETED" && now - e.createdAt <= 60 * MIN)
    .reduce((t, e) => t + e.zarAmountCents, 0);
  const startOfHour = after.wallet.balanceZarCents + spentHour;
  if (spentHour >= 2_000_00 && startOfHour > 0 && spentHour * 2 >= startOfHour) {
    flags.push({ code: "DRAIN", text: `${centsToZar(spentHour)} spent in the last hour, more than half of the balance` });
  }

  // 4. Big spending late at night (23:00 to 05:00).
  const h = sastHour(entry.createdAt);
  if ((h >= 23 || h < 5) && amount >= 1_500_00) {
    flags.push({ code: "NIGHT", text: `${centsToZar(amount)} at ${String(h).padStart(2, "0")}:${String(new Date(entry.createdAt).getUTCMinutes()).padStart(2, "0")} at night` });
  }

  // 5. Repeated declines, e.g. someone testing what the card will allow.
  const declines = [entry, ...history].filter((e) => e.status === "DECLINED" && now - e.createdAt <= 15 * MIN);
  if (declines.length >= 3) flags.push({ code: "DECLINES", text: `${declines.length} declined payments in 15 minutes` });

  return flags;
}

/** One alert per 15 minutes is enough; more would just be noise. */
export const ANOMALY_COOLDOWN_MS = 15 * MIN;
