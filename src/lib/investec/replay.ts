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
  /** Made up by CoveyPay for the demo, not from Investec. */
  test?: boolean;
};

export type ReplayResult = {
  rows: ReplayRow[];
  flagged: number;
  debits: number;
  from: string | null;
  to: string | null;
  testRows: number;
};

const TEST_PREFIX = "TEST · ";
const nextDay = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const roundUp100 = (cents: number) => Math.ceil(cents / 100_00) * 100_00;

/**
 * Adds a few clearly labelled, made-up payments after the real history so the
 * demo shows what a flag looks like: one payment far above normal, then a day
 * that empties most of the account. Sized from the account's own history.
 * Nothing is sent to Investec.
 */
export function withTestPayments(transactions: InvestecTransaction[]): InvestecTransaction[] {
  const posted = transactions
    .filter((t) => (t.status ?? "POSTED").toUpperCase() === "POSTED" && /^\d{4}-\d{2}-\d{2}$/.test(dayOf(t)))
    .map((t, i) => ({ t, i, day: dayOf(t) }))
    .sort((a, b) => a.day.localeCompare(b.day) || (a.t.postedOrder ?? 0) - (b.t.postedOrder ?? 0) || b.i - a.i);
  const last = posted.at(-1);
  const lastDay = last?.day ?? new Date().toISOString().slice(0, 10);
  const accountId = last?.t.accountId ?? "test";
  const biggest = Math.max(0, ...posted.filter((p) => String(p.t.type).toUpperCase() === "DEBIT").map((p) => toCents(p.t.amount)));
  let balance = typeof last?.t.runningBalance === "number" ? Math.round(last.t.runningBalance * 100) : null;
  let order = Math.max(0, ...posted.map((p) => p.t.postedOrder ?? 0));

  const make = (day: string, description: string, kind: string, cents: number): InvestecTransaction => {
    if (balance !== null) balance -= cents;
    order += 1;
    return {
      accountId,
      type: "DEBIT",
      transactionType: kind,
      status: "POSTED",
      description: TEST_PREFIX + description,
      cardNumber: "",
      postedOrder: order,
      postingDate: day,
      valueDate: day,
      actionDate: day,
      transactionDate: day,
      amount: cents / 100,
      runningBalance: balance === null ? undefined : balance / 100,
      uuid: `coveypay-test-${order}`,
    };
  };

  // 1. Far bigger than anything before: 4x the biggest payment, at least R6,000.
  const big = Math.max(6_000_00, roundUp100(biggest * 4));
  const day1 = nextDay(lastDay, 1);
  const extra = [make(day1, "Unknown online store", "CardPurchases", big)];

  // 2. Next day, if there's still money: an ATM withdrawal and a transfer, together
  // about 70% of the morning's balance. (When the big payment already took more
  // than half the balance, it is flagged for draining too, so this day is skipped.)
  if (balance !== null && balance >= 5_000_00) {
    const day2 = nextDay(lastDay, 2);
    const total = roundUp100(balance * 0.7);
    const atm = Math.min(3_000_00, Math.floor(total / 2));
    extra.push(make(day2, "ATM withdrawal", "ATMWithdrawals", atm));
    extra.push(make(day2, "Transfer to new beneficiary", "Transfers", total - atm));
  }

  return [...transactions, ...extra];
}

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
      ...((t.description ?? "").startsWith(TEST_PREFIX) && String(t.uuid ?? "").startsWith("coveypay-test-") ? { test: true } : {}),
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
      if (start && start > 0 && spent >= 2_000_00 && spent * 2 >= start && !rows.some((r) => r.date === day && r.flags.some((f) => f.code === "DRAIN"))) {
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
    testRows: rows.filter((r) => r.test).length,
  };
}
