import "server-only";
import { detectFromHistory, type ScoredTxn } from "@/lib/safety/anomaly";
import { centsToZar } from "@/lib/money";
import type { InvestecTransaction } from "./client";

/**
 * Replays an Investec account's history through CoveyPay's unusual-spending
 * rules: "what would CoveyPay have flagged?". Read-only: nothing is stored
 * and nobody is alerted.
 *
 * Investec's history has dates but no times, so the time-of-day rules
 * (late night, rapid-fire) can't be judged here; they run on live card
 * events through the card code. A same-day version of the "balance draining"
 * rule uses Investec's runningBalance.
 */

export type ReplayRow = {
  date: string;
  description: string;
  kind: string;
  direction: "DEBIT" | "CREDIT";
  amountCents: number;
  balanceAfterCents: number | null;
  flags: { code: string; text: string }[];
};

export type ReplayResult = {
  rows: ReplayRow[];
  flagged: number;
  debits: number;
  from: string | null;
  to: string | null;
};

const toCents = (rands: number) => Math.round(Math.abs(Number(rands) || 0) * 100);
const dayOf = (t: InvestecTransaction) => (t.transactionDate || t.postingDate || t.valueDate || t.actionDate || "").slice(0, 10);
// Noon SAST, so a date-only value can't look like a night-time payment.
const atNoon = (day: string) => Date.parse(`${day}T10:00:00Z`);

export function replay(transactions: InvestecTransaction[]): ReplayResult {
  const posted = transactions
    .filter((t) => (t.status ?? "POSTED").toUpperCase() === "POSTED" && /^\d{4}-\d{2}-\d{2}$/.test(dayOf(t)))
    .map((t, i) => ({ t, i, day: dayOf(t) }))
    // Oldest first; Investec's postedOrder keeps same-day order.
    .sort((a, b) => a.day.localeCompare(b.day) || (a.t.postedOrder ?? 0) - (b.t.postedOrder ?? 0) || b.i - a.i);

  const history: ScoredTxn[] = [];
  const rows: ReplayRow[] = [];
  const daySpend = new Map<string, number>();
  const dayStart = new Map<string, number>();

  for (const { t, i, day } of posted) {
    const amount = toCents(t.amount);
    const balanceAfter = typeof t.runningBalance === "number" ? Math.round(t.runningBalance * 100) : null;
    const debit = String(t.type).toUpperCase() === "DEBIT";
    const row: ReplayRow = {
      date: day,
      description: (t.description ?? "").trim().slice(0, 80) || "(no description)",
      kind: t.transactionType ?? "",
      direction: debit ? "DEBIT" : "CREDIT",
      amountCents: amount,
      balanceAfterCents: balanceAfter,
      flags: [],
    };
    if (balanceAfter !== null && !dayStart.has(day)) dayStart.set(day, balanceAfter + (debit ? amount : -amount));

    if (debit && amount > 0) {
      const at = atNoon(day);
      const txn: ScoredTxn = { id: t.uuid ?? `${day}-${t.postedOrder ?? i}-${amount}`, amountCents: amount, approved: true, at };
      // Payments more than an hour before count as "usual"; same-day ones do too (no times).
      const flags = detectFromHistory(
        history.map((h) => ({ ...h, at: h.at - 61 * 60_000 })),
        txn,
        null,
        at,
      ).filter((f) => f.code === "LARGE");

      const spent = (daySpend.get(day) ?? 0) + amount;
      daySpend.set(day, spent);
      const start = dayStart.get(day);
      if (start && spent >= 2_000_00 && spent * 2 >= start && !rows.some((r) => r.date === day && r.flags.some((f) => f.code === "DRAIN"))) {
        flags.push({ code: "DRAIN", text: `${centsToZar(spent)} spent on ${day}, more than half of that morning's balance` });
      }
      row.flags = flags;
      history.push(txn);
    }
    rows.push(row);
  }

  return {
    rows: rows.reverse(), // newest first for display
    flagged: rows.filter((r) => r.flags.length).length,
    debits: rows.filter((r) => r.direction === "DEBIT").length,
    from: posted.at(0)?.day ?? null,
    to: posted.at(-1)?.day ?? null,
  };
}
