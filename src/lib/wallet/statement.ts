// Monthly statement maths. Pure functions, integer cents only.
import type { LedgerEntry, PublicCard } from "./types";

export type StatementRow = {
  id: string;
  date: number;
  description: string;
  category: string;
  channel: "Online" | "In store" | "Top-up" | "Received" | "Sent";
  card: string | null;
  originalCurrency: "ZAR" | "USD";
  originalAmountCents: number;
  fxRate: string | null;
  fxFeeCents: number;
  /** Signed: + money in, - money out. */
  amountCents: number;
  balanceCents: number;
};

export type Statement = {
  month: string; // YYYY-MM
  label: string; // "December 2026"
  from: number;
  to: number;
  openingCents: number;
  closingCents: number;
  moneyInCents: number;
  moneyOutCents: number;
  fxFeesCents: number;
  declinedCount: number;
  rows: StatementRow[];
  /** History might not reach back to the start of this month (demo mode keeps the last 30 entries). */
  partial: boolean;
};

const TZ = 2 * 3600_000; // South Africa (UTC+2, no daylight saving)
export const monthOf = (t: number) => new Date(t + TZ).toISOString().slice(0, 7);

export function monthBounds(month: string) {
  const [y, m] = month.split("-").map(Number);
  const from = Date.UTC(y, m - 1, 1) - TZ;
  const to = Date.UTC(y, m, 1) - TZ; // exclusive
  const label = new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString("en-ZA", { month: "long", year: "numeric", timeZone: "UTC" });
  return { from, to, label };
}

/** Net effect of one ledger entry on the balance. Declines move no money. */
const net = (e: LedgerEntry) =>
  e.status !== "COMPLETED" ? 0 : e.type === "DEPOSIT" || e.type === "REFUND" ? e.zarAmountCents : -e.zarAmountCents;

export function availableMonths(ledger: LedgerEntry[], now = Date.now()): string[] {
  const set = new Set<string>([monthOf(now)]);
  for (const e of ledger) set.add(monthOf(e.createdAt));
  return [...set].sort().reverse().slice(0, 12);
}

export function buildStatement(
  ledger: LedgerEntry[],
  cards: Pick<PublicCard, "id" | "label" | "panLast4">[],
  currentBalanceCents: number,
  month: string,
  opts: { historyComplete: boolean; walletCreatedAt?: number },
): Statement {
  const { from, to, label } = monthBounds(month);
  const sorted = [...ledger].sort((a, b) => a.createdAt - b.createdAt);

  // Work backwards from today's balance: closing = now - everything after the month.
  const after = sorted.filter((e) => e.createdAt >= to).reduce((s, e) => s + net(e), 0);
  const closingCents = currentBalanceCents - after;
  const inMonth = sorted.filter((e) => e.createdAt >= from && e.createdAt < to);
  const completed = inMonth.filter((e) => e.status === "COMPLETED");
  const openingCents = closingCents - completed.reduce((s, e) => s + net(e), 0);

  const cardName = (id: string | null) => {
    const c = cards.find((x) => x.id === id);
    return c ? `${c.label.replace(/ \(replaced\)$/, "")} ..${c.panLast4}` : id ? "Card" : null;
  };

  let bal = openingCents;
  const rows: StatementRow[] = completed.map((e) => {
    const amount = net(e);
    bal += amount;
    return {
      id: e.id,
      date: e.createdAt,
      description: e.merchantName,
      category: e.category,
      channel:
        e.category === "Money received" ? "Received" : e.category === "Money sent" ? "Sent" : e.type === "DEPOSIT" ? "Top-up" : e.channel === "IN_STORE" ? "In store" : "Online",
      card: cardName(e.cardId),
      originalCurrency: e.originalCurrency,
      originalAmountCents: e.originalAmountCents,
      fxRate: e.fxRate,
      fxFeeCents: e.fxFeeZarCents,
      amountCents: amount,
      balanceCents: bal,
    };
  });

  const oldest = sorted[0]?.createdAt ?? Date.now();
  return {
    month,
    label,
    from,
    to,
    openingCents,
    closingCents,
    moneyInCents: rows.filter((r) => r.amountCents > 0).reduce((s, r) => s + r.amountCents, 0),
    moneyOutCents: -rows.filter((r) => r.amountCents < 0).reduce((s, r) => s + r.amountCents, 0),
    fxFeesCents: rows.reduce((s, r) => s + r.fxFeeCents, 0),
    declinedCount: inMonth.filter((e) => e.status === "DECLINED").length,
    rows,
    // Incomplete only if older entries were dropped: the oldest we hold is after both the month start and the wallet's creation.
    partial: !opts.historyComplete && oldest > from && oldest > (opts.walletCreatedAt ?? 0) + 60_000,
  };
}

const money = (c: number) => (c < 0 ? "-" : "") + (Math.abs(c) / 100).toFixed(2);

/** Spreadsheet-friendly CSV (plain numbers, ISO dates, UTF-8 with BOM for Excel). */
export function statementCsv(s: Statement): string {
  // Text cells: quote, and guard against spreadsheet formula injection from merchant names.
  const esc = (v: string | null) => {
    const t = v ?? "";
    const safe = /^[=+\-@\t\r]/.test(t) ? `'${t}` : t;
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const head = ["Date", "Description", "Category", "Channel", "Card", "Original amount", "Original currency", "FX rate (ZAR per USD)", "FX fee (ZAR)", "Amount (ZAR)", "Balance (ZAR)"];
  const lines = [
    `CoveyPay statement,${esc(s.label)}`,
    `Opening balance (ZAR),${money(s.openingCents)}`,
    `Closing balance (ZAR),${money(s.closingCents)}`,
    `Money in (ZAR),${money(s.moneyInCents)}`,
    `Money out (ZAR),${money(s.moneyOutCents)}`,
    "",
    head.join(","),
    ...s.rows.map((r) =>
      [
        new Date(r.date + TZ).toISOString().replace("T", " ").slice(0, 16),
        esc(r.description),
        esc(r.category),
        r.channel,
        esc(r.card),
        money(r.originalAmountCents), // numbers stay unquoted so spreadsheets can add them up
        r.originalCurrency,
        r.fxRate ?? "",
        money(r.fxFeeCents),
        money(r.amountCents),
        money(r.balanceCents),
      ].join(","),
    ),
    "",
    "Prototype Mode: Simulated ZAR balances & virtual cards for demonstration purposes.",
  ];
  return "﻿" + lines.join("\r\n");
}
