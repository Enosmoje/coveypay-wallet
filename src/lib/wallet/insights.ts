// Spending statistics, computed from ledger entries. Pure functions, integer cents only.
import type { LedgerEntry } from "./types";

export type Period = "month" | "30d" | "90d" | "all";

export const PERIOD_LABEL: Record<Period, string> = {
  month: "Month",
  "30d": "30 days",
  "90d": "90 days",
  all: "All",
};

const DAY = 86_400_000;
const sast = (t: number) => new Date(t + 2 * 3600_000); // South African time
const dayKey = (t: number) => sast(t).toISOString().slice(0, 10);

export function periodStart(p: Period, now = Date.now()): number {
  if (p === "30d") return now - 30 * DAY;
  if (p === "90d") return now - 90 * DAY;
  if (p === "all") return 0;
  const d = sast(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - 2 * 3600_000; // 1st of this month, SAST
}

export type Slice = { key: string; cents: number; count: number; pct: number };

export type Insights = {
  spentCents: number;
  purchaseCount: number;
  avgCents: number;
  addedCents: number;
  fxFeesCents: number;
  usdPurchaseCount: number;
  declinedCount: number;
  blockedByShieldCount: number;
  blockedByShieldCents: number;
  byCategory: Slice[];
  byMerchant: Slice[];
  byChannel: Slice[]; // Online / In store
  byCurrency: Slice[]; // ZAR / USD (in rand)
  daily: { day: string; cents: number; count: number }[]; // last 30 days, oldest first
  previousSpentCents: number | null; // same-length period before, when meaningful
};

function slices(map: Map<string, { cents: number; count: number }>, total: number): Slice[] {
  return [...map.entries()]
    .map(([key, v]) => ({ key, ...v, pct: total > 0 ? (v.cents / total) * 100 : 0 }))
    .sort((a, b) => b.cents - a.cents);
}

function add(map: Map<string, { cents: number; count: number }>, key: string, cents: number) {
  const v = map.get(key) ?? { cents: 0, count: 0 };
  v.cents += cents;
  v.count += 1;
  map.set(key, v);
}

export function computeInsights(ledger: LedgerEntry[], period: Period, now = Date.now()): Insights {
  const start = periodStart(period, now);
  const inPeriod = ledger.filter((e) => e.createdAt >= start && e.createdAt <= now);
  const purchases = inPeriod.filter((e) => e.type === "PURCHASE" && e.status === "COMPLETED");
  const declined = inPeriod.filter((e) => e.type === "PURCHASE" && e.status === "DECLINED");
  const shield = declined.filter((e) => /scam shield/i.test(e.declineReason ?? ""));

  const spentCents = purchases.reduce((s, e) => s + e.zarAmountCents, 0);
  const cat = new Map(), mer = new Map(), ch = new Map(), cur = new Map();
  for (const e of purchases) {
    add(cat, e.category || "Other", e.zarAmountCents);
    add(mer, e.merchantName, e.zarAmountCents);
    add(ch, e.channel === "IN_STORE" ? "In store" : "Online", e.zarAmountCents);
    add(cur, e.originalCurrency === "USD" ? "US dollars" : "Rand", e.zarAmountCents);
  }

  // Daily totals for the last 30 days (always 30 bars, zero days included).
  const days: { day: string; cents: number; count: number }[] = [];
  const index = new Map<string, number>();
  for (let i = 29; i >= 0; i--) {
    const k = dayKey(now - i * DAY);
    index.set(k, days.length);
    days.push({ day: k, cents: 0, count: 0 });
  }
  for (const e of ledger) {
    if (e.type !== "PURCHASE" || e.status !== "COMPLETED") continue;
    const i = index.get(dayKey(e.createdAt));
    if (i !== undefined) {
      days[i].cents += e.zarAmountCents;
      days[i].count += 1;
    }
  }

  // Previous comparable period (not for "all").
  let previousSpentCents: number | null = null;
  if (period !== "all") {
    const len = now - start;
    const prevStart = period === "month" ? periodStart("month", start - DAY) : start - len;
    const prev = ledger.filter((e) => e.type === "PURCHASE" && e.status === "COMPLETED" && e.createdAt >= prevStart && e.createdAt < start);
    // Only meaningful if the history actually reaches back that far.
    const oldest = ledger.reduce((m, e) => Math.min(m, e.createdAt), now);
    previousSpentCents = oldest <= prevStart + DAY ? prev.reduce((s, e) => s + e.zarAmountCents, 0) : null;
  }

  return {
    spentCents,
    purchaseCount: purchases.length,
    avgCents: purchases.length ? Math.round(spentCents / purchases.length) : 0,
    addedCents: inPeriod.filter((e) => e.type === "DEPOSIT" && e.status === "COMPLETED").reduce((s, e) => s + e.zarAmountCents, 0),
    fxFeesCents: purchases.reduce((s, e) => s + e.fxFeeZarCents, 0),
    usdPurchaseCount: purchases.filter((e) => e.originalCurrency === "USD").length,
    declinedCount: declined.length,
    blockedByShieldCount: shield.length,
    blockedByShieldCents: shield.reduce((s, e) => s + e.zarAmountCents, 0),
    byCategory: slices(cat, spentCents),
    byMerchant: slices(mer, spentCents).slice(0, 5),
    byChannel: slices(ch, spentCents),
    byCurrency: slices(cur, spentCents),
    daily: days,
    previousSpentCents,
  };
}
