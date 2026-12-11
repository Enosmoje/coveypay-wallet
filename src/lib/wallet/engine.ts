import "server-only";
import { randomInt, randomUUID } from "node:crypto";
import type {
  Budget,
  BudgetAlert,
  Channel,
  CardNetwork,
  CardType,
  Currency,
  DepositMethod,
  LedgerEntry,
  VirtualCard,
  WalletSettings,
  Verdict,
  WalletState,
} from "./types";
import {
  MAX_ACTIVE_CARDS,
  SARB_SDA_YEAR_CENTS,
  SINGLE_USE_MAX_CENTS,
  STANDARD_LIMIT_MAX_CENTS,
  STEP_UP_ZAR_CENTS,
  TOPUP_MAX_CENTS,
  TOPUP_MIN_CENTS,
  dayKey,
  microToRateString,
  monthKey,
  quoteUsd,
  rateToMicro,
  yearKey,
} from "./rules";
import { centsToZar } from "@/lib/money";

/**
 * The ledger engine. Pure-ish functions: take state, return new state.
 * Storage (cookies today, Supabase later) is a separate concern.
 */

export class WalletError extends Error {}

// ---------- cards ----------

function luhnCheckDigit(partial: string): number {
  let sum = 0;
  for (let i = 0; i < partial.length; i++) {
    let d = Number(partial[partial.length - 1 - i]);
    if (i % 2 === 0) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return (10 - (sum % 10)) % 10;
}

/** Simulated, Luhn-valid PAN on a test-looking BIN. Never a real card. */
function makePan(network: CardNetwork): string {
  const prefix = network === "VISA" ? "4532" : "5425";
  let body = prefix;
  while (body.length < 15) body += String(randomInt(10));
  return body + luhnCheckDigit(body);
}

function expiryFromNow(years: number, months = 0): string {
  const d = new Date();
  d.setMonth(d.getMonth() + years * 12 + months);
  return `${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getFullYear()).slice(2)}`;
}

export function newCard(opts: {
  label: string;
  cardType: CardType;
  limitCents: number;
  network?: CardNetwork;
  internationalEnabled?: boolean;
  lockedDomain?: string;
}): VirtualCard {
  const network = opts.network ?? (opts.cardType === "SINGLE_USE" ? "MASTERCARD" : "VISA");
  const pan = makePan(network);
  return {
    id: randomUUID(),
    label: opts.label.slice(0, 32) || (opts.cardType === "SINGLE_USE" ? "Single-use card" : "Virtual card"),
    cardType: opts.cardType,
    network,
    panLast4: pan.slice(-4),
    simulatedPan: pan,
    simulatedCvv: String(randomInt(1000)).padStart(3, "0"),
    expiry: opts.cardType === "SINGLE_USE" ? expiryFromNow(0, 1) : expiryFromNow(4),
    spendLimitZarCents: opts.limitCents,
    internationalEnabled: opts.internationalEnabled ?? true,
    status: "ACTIVE",
    spentMonthCents: 0,
    spentMonthKey: monthKey(),
    lockedDomain: opts.lockedDomain,
    createdAt: Date.now(),
  };
}

export function createCard(
  state: WalletState,
  input: { cardType: CardType; label?: string; limitCents: number; lockedDomain?: string },
): { state: WalletState; card: VirtualCard } {
  const limit = Math.trunc(input.limitCents);
  const max = input.cardType === "SINGLE_USE" ? SINGLE_USE_MAX_CENTS : STANDARD_LIMIT_MAX_CENTS;
  if (!Number.isSafeInteger(limit) || limit < 100_00 || limit > max) {
    throw new WalletError(`Spend cap must be between R 100.00 and ${centsToZar(max)}.`);
  }
  const live = state.cards.filter((c) => c.status !== "BURNED");
  if (live.length >= MAX_ACTIVE_CARDS) throw new WalletError(`You can have up to ${MAX_ACTIVE_CARDS} active cards.`);
  const card = newCard({
    label: input.label ?? "",
    cardType: input.cardType,
    limitCents: limit,
    lockedDomain: input.lockedDomain,
  });
  // Keep a few burned cards around for history so (cookie) storage stays small:
  // up to 4 not yet archived, and the 4 most recently archived.
  const burned = [
    ...state.cards.filter((c) => c.status === "BURNED" && !c.archivedAt).slice(-4),
    ...state.cards.filter((c) => c.status === "BURNED" && c.archivedAt).slice(-4),
  ];
  return { state: { ...state, cards: [...live, ...burned, card] }, card };
}

export function updateCard(
  state: WalletState,
  id: string,
  patch: { frozen?: boolean; internationalEnabled?: boolean; limitCents?: number; label?: string },
): WalletState {
  const card = state.cards.find((c) => c.id === id);
  if (!card) throw new WalletError("Card not found.");
  if (card.status === "BURNED") throw new WalletError("This card is burned and can't be changed.");
  const next = { ...card };
  if (typeof patch.frozen === "boolean") next.status = patch.frozen ? "FROZEN" : "ACTIVE";
  if (typeof patch.internationalEnabled === "boolean") next.internationalEnabled = patch.internationalEnabled;
  if (typeof patch.limitCents === "number") {
    if (card.cardType === "SINGLE_USE") throw new WalletError("A single-use card's cap is fixed.");
    const l = Math.trunc(patch.limitCents);
    if (l < 100_00 || l > STANDARD_LIMIT_MAX_CENTS) throw new WalletError("Limit out of range.");
    next.spendLimitZarCents = l;
  }
  if (typeof patch.label === "string" && patch.label.trim()) next.label = patch.label.trim().slice(0, 32);
  return { ...state, cards: state.cards.map((c) => (c.id === id ? next : c)) };
}

// ---------- deposits ----------

const METHOD_NAME: Record<DepositMethod, string> = {
  PAYSHAP: "PayShap top-up",
  INSTANT_EFT: "Instant EFT top-up",
  BANK_TRANSFER: "Bank transfer top-up",
  COVEYPAY: "CoveyPay transfer",
};

export function deposit(state: WalletState, method: DepositMethod, amountCents: number): WalletState {
  const amt = Math.trunc(amountCents);
  if (!METHOD_NAME[method] || method === "COVEYPAY") throw new WalletError("Choose a top-up method.");
  if (!Number.isSafeInteger(amt) || amt < TOPUP_MIN_CENTS || amt > TOPUP_MAX_CENTS) {
    throw new WalletError(`Top-ups must be between ${centsToZar(TOPUP_MIN_CENTS)} and ${centsToZar(TOPUP_MAX_CENTS)}.`);
  }
  const entry: LedgerEntry = {
    id: randomUUID(),
    cardId: null,
    type: "DEPOSIT",
    merchantName: METHOD_NAME[method],
    merchantUrl: null,
    category: "Top-up",
    method,
    originalCurrency: "ZAR",
    originalAmountCents: amt,
    fxRate: null,
    fxFeeZarCents: 0,
    zarAmountCents: amt,
    status: "COMPLETED",
    declineReason: null,
    createdAt: Date.now(),
  };
  return {
    ...state,
    wallet: { ...state.wallet, balanceZarCents: state.wallet.balanceZarCents + amt },
    ledger: [entry, ...state.ledger],
  };
}

/** Money someone else sent to this wallet (pay link, PayShap ID or EFT reference). */
export function receiveFunds(
  state: WalletState,
  inc: { id: string; amountCents: number; payerName: string; reference: string | null; method: "PAYSHAP" | "INSTANT_EFT" | "COVEYPAY"; createdAt: number },
): WalletState {
  const amt = Math.trunc(inc.amountCents);
  if (!Number.isSafeInteger(amt) || amt <= 0) return state;
  const entry: LedgerEntry = {
    id: randomUUID(),
    cardId: null,
    type: "DEPOSIT",
    merchantName: `From ${inc.payerName}${inc.reference ? ` · ${inc.reference}` : ""}`.slice(0, 60),
    merchantUrl: null,
    category: "Money received",
    method: inc.method,
    originalCurrency: "ZAR",
    originalAmountCents: amt,
    fxRate: null,
    fxFeeZarCents: 0,
    zarAmountCents: amt,
    status: "COMPLETED",
    declineReason: null,
    requestId: inc.id,
    createdAt: Date.now(),
  };
  return {
    ...state,
    wallet: { ...state.wallet, balanceZarCents: state.wallet.balanceZarCents + amt },
    ledger: [entry, ...state.ledger],
  };
}

// ---------- wallet-to-wallet transfers ----------

export const TRANSFER_MIN_CENTS = 1_00;
export const TRANSFER_MAX_CENTS = 50_000_00;
export const SENT_CATEGORY = "Money sent";

export type TransferOutcome =
  | { kind: "approved"; entry: LedgerEntry; state: WalletState }
  | { kind: "declined"; entry: LedgerEntry; state: WalletState }
  | { kind: "step_up"; reasons: string[]; totalZarCents: number };

/**
 * Send money from this wallet to another CoveyPay wallet. Recorded as money
 * out (so it counts in spending, statements and the unusual-spending rules).
 * The receiving side is credited separately (see lib/receive).
 */
export function transferOut(
  stateIn: WalletState,
  input: { amountCents: number; toName: string; reference?: string | null; requestId: string },
  ctx: { stepUpFresh: boolean; forceDecline?: string },
): TransferOutcome {
  const state = rollCounters(stateIn);
  const amt = Math.trunc(input.amountCents);
  if (!Number.isSafeInteger(amt) || amt < TRANSFER_MIN_CENTS || amt > TRANSFER_MAX_CENTS) {
    throw new WalletError(`Send between ${centsToZar(TRANSFER_MIN_CENTS)} and ${centsToZar(TRANSFER_MAX_CENTS)}.`);
  }
  const ref = input.reference?.trim() ? input.reference.trim().slice(0, 40) : null;
  const base: Omit<LedgerEntry, "status" | "declineReason"> = {
    id: randomUUID(),
    cardId: null,
    type: "PURCHASE",
    merchantName: `To ${input.toName}${ref ? ` · ${ref}` : ""}`.slice(0, 60),
    merchantUrl: null,
    category: SENT_CATEGORY,
    channel: "ONLINE",
    requestId: input.requestId,
    originalCurrency: "ZAR",
    originalAmountCents: amt,
    fxRate: null,
    fxFeeZarCents: 0,
    zarAmountCents: amt,
    createdAt: Date.now(),
  };
  const decline = (reason: string): TransferOutcome => {
    const entry: LedgerEntry = { ...base, status: "DECLINED", declineReason: reason };
    return { kind: "declined", entry, state: { ...state, ledger: [entry, ...state.ledger] } };
  };
  if (ctx.forceDecline) return decline(ctx.forceDecline);
  if (amt > state.wallet.balanceZarCents) return decline(`Insufficient funds (${centsToZar(state.wallet.balanceZarCents)} available)`);
  for (const b of budgetsFor(state, SENT_CATEGORY)) {
    if (b.category === BUDGET_ALL && b.strict && state.wallet.counters.monthCents + amt > b.limitCents) {
      return decline(`Over your monthly total spending budget (${centsToZar(Math.max(0, b.limitCents - state.wallet.counters.monthCents))} left)`);
    }
  }
  if (amt >= 2_000_00 && !ctx.stepUpFresh) return { kind: "step_up", reasons: ["Sending R 2,000.00 or more"], totalZarCents: amt };

  const entry: LedgerEntry = { ...base, status: "COMPLETED", declineReason: null };
  const c = state.wallet.counters;
  return {
    kind: "approved",
    entry,
    state: {
      ...state,
      wallet: {
        ...state.wallet,
        balanceZarCents: state.wallet.balanceZarCents - amt,
        counters: {
          ...c,
          dayCents: c.dayCents + amt,
          monthCents: c.monthCents + amt,
          categoryMonth: { ...(c.categoryMonth ?? {}), [SENT_CATEGORY]: (c.categoryMonth?.[SENT_CATEGORY] ?? 0) + amt },
        },
      },
      ledger: [entry, ...state.ledger],
    },
  };
}

// ---------- purchases ----------

export type PurchaseInput = {
  cardId: string;
  merchantName: string;
  merchantUrl?: string | null;
  currency: Currency;
  amountCents: number;
  channel?: Channel;
  requestId?: string;
};

export type PurchaseContext = {
  /** Record a decline with this reason without checking anything (e.g. the user said no). */
  forceDecline?: string;
  rateMicro: number;
  /** A fingerprint / face check passed in the last few minutes. */
  stepUpFresh: boolean;
  scam?: { verdict: Verdict; score: number; domain: string } | null;
};

export type PurchaseOutcome =
  | { kind: "approved"; state: WalletState; entry: LedgerEntry; alerts: BudgetAlert[] }
  | { kind: "declined"; state: WalletState; entry: LedgerEntry }
  | { kind: "step_up"; reasons: string[]; totalZarCents: number };

/** Why this payment needs a fingerprint / face check, if it does. */
export function stepUpReasons(currency: Currency, totalZarCents: number, verdict?: Verdict): string[] {
  const r: string[] = [];
  if (currency === "USD") r.push("International (USD) payment");
  if (totalZarCents >= STEP_UP_ZAR_CENTS) r.push(`Amount is ${centsToZar(STEP_UP_ZAR_CENTS)} or more`);
  if (verdict === "CAUTION") r.push("Scam Shield flagged this store");
  return r;
}

export function categorize(merchant: string): string {
  const m = merchant.toLowerCase();
  const map: [RegExp, string][] = [
    [/netflix|showmax|spotify|steam|playstation|xbox|disney|apple music|youtube|dstv/, "Entertainment"],
    [/uber|bolt|lyft|flysafair|airlink|lift|booking|airbnb|travelstart/, "Travel"],
    [/takealot|amazon|shein|temu|makro|game|superbalist|bash|ebay|aliexpress|nike|adidas/, "Shopping"],
    [/checkers|sixty60|woolworths|pick n pay|pnp|mr d|uber eats|spar/, "Groceries & food"],
    [/openai|chatgpt|claude|anthropic|google|microsoft|adobe|canva|github|notion|figma/, "Software"],
    [/vodacom|mtn|telkom|cell c|rain/, "Airtime & data"],
  ];
  return map.find(([re]) => re.test(m))?.[1] ?? "Online purchase";
}

function rollCounters(state: WalletState): WalletState {
  const c = { ...state.wallet.counters };
  const d = dayKey(), m = monthKey(), y = yearKey();
  if (c.dayKey !== d) Object.assign(c, { dayKey: d, dayCents: 0 });
  if (c.monthKey !== m) Object.assign(c, { monthKey: m, monthCents: 0, categoryMonth: {}, budgetAlerts: {} });
  // Wallets from before budgets existed: rebuild this month's category totals from the ledger.
  if (!c.categoryMonth) c.categoryMonth = categoryTotalsFromLedger(state.ledger, m);
  if (c.yearKey !== y) Object.assign(c, { yearKey: y, crossBorderYearCents: 0 });
  const cards = state.cards.map((card) =>
    card.spentMonthKey === m ? card : { ...card, spentMonthKey: m, spentMonthCents: 0 },
  );
  return { ...state, wallet: { ...state.wallet, counters: c }, cards };
}

function categoryTotalsFromLedger(ledger: LedgerEntry[], month: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const e of ledger) {
    if (e.type === "PURCHASE" && e.status === "COMPLETED" && monthKey(e.createdAt) === month) {
      out[e.category] = (out[e.category] ?? 0) + e.zarAmountCents;
    }
  }
  return out;
}

/** This month's spend that counts toward a budget. */
export function budgetSpent(state: WalletState, category: string): number {
  const c = rollCounters(state).wallet.counters;
  return category === BUDGET_ALL ? c.monthCents : (c.categoryMonth?.[category] ?? 0);
}

export const BUDGET_ALL = "ALL";
export const BUDGET_CATEGORIES = [
  "Groceries & food",
  "Shopping",
  "Entertainment",
  "Travel",
  "Software",
  "Airtime & data",
  "In-store",
  "Online purchase",
] as const;

/** Budgets this payment touches: its category's budget and the overall one. */
function budgetsFor(state: WalletState, category: string): Budget[] {
  return (state.wallet.settings?.budgets ?? []).filter((b) => b.category === category || b.category === BUDGET_ALL);
}

export const budgetLabel = (category: string) => (category === BUDGET_ALL ? "total spending" : category);

export function purchase(stateIn: WalletState, input: PurchaseInput, ctx: PurchaseContext): PurchaseOutcome {
  const state = rollCounters(stateIn);
  const amount = Math.trunc(input.amountCents);
  const merchantName = (input.merchantName || "").trim().slice(0, 60);
  if (!merchantName) throw new WalletError("Enter a merchant name.");
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new WalletError("Enter an amount greater than zero.");
  if (input.currency !== "ZAR" && input.currency !== "USD") throw new WalletError("Currency must be ZAR or USD.");
  if (amount > 1_000_000_00) throw new WalletError("That amount is too large for this demo.");
  const card = state.cards.find((c) => c.id === input.cardId);
  if (!card) throw new WalletError("Choose a card.");
  const channel: Channel = input.channel ?? "ONLINE";
  if (channel === "IN_STORE" && input.currency !== "ZAR") throw new WalletError("In-store payments are in rand.");

  const isUsd = input.currency === "USD";
  const q = isUsd ? quoteUsd(amount, ctx.rateMicro) : { baseZarCents: amount, feeZarCents: 0, totalZarCents: amount };
  const verdict = ctx.scam?.verdict;

  const base: Omit<LedgerEntry, "status" | "declineReason"> = {
    id: randomUUID(),
    cardId: card.id,
    type: "PURCHASE",
    merchantName,
    merchantUrl: input.merchantUrl || null,
    category: channel === "IN_STORE" ? "In-store" : categorize(merchantName),
    channel,
    requestId: input.requestId,
    originalCurrency: input.currency,
    originalAmountCents: amount,
    fxRate: isUsd ? microToRateString(ctx.rateMicro) : null,
    fxFeeZarCents: q.feeZarCents,
    zarAmountCents: q.totalZarCents,
    scamVerdict: verdict,
    createdAt: Date.now(),
  };

  const decline = (reason: string): PurchaseOutcome => {
    const entry: LedgerEntry = { ...base, status: "DECLINED", declineReason: reason };
    return { kind: "declined", entry, state: { ...state, ledger: [entry, ...state.ledger] } };
  };

  if (ctx.forceDecline) return decline(ctx.forceDecline);

  // Card rules, in the order a real issuer would check them.
  if (card.status === "BURNED") return decline("Card already burned (single-use)");
  if (card.status === "FROZEN") return decline("Card is frozen");
  if (isUsd && !card.internationalEnabled) return decline("International (USD) spend is off for this card");
  if (verdict === "DANGER") return decline(`Blocked by Scam Shield: ${ctx.scam!.domain} is high risk`);
  if (verdict === "CAUTION" && card.cardType !== "SINGLE_USE") {
    return decline("Scam Shield: use a single-use burnable card for this store");
  }
  if (card.lockedDomain && ctx.scam?.domain && card.lockedDomain !== ctx.scam.domain) {
    return decline(`This single-use card only works at ${card.lockedDomain}`);
  }
  if (card.cardType === "SINGLE_USE" && q.totalZarCents > card.spendLimitZarCents) {
    return decline(`Over the card's cap of ${centsToZar(card.spendLimitZarCents)}`);
  }
  if (card.cardType === "STANDARD" && card.spentMonthCents + q.totalZarCents > card.spendLimitZarCents) {
    const left = Math.max(0, card.spendLimitZarCents - card.spentMonthCents);
    return decline(`Over the monthly limit (${centsToZar(left)} left this month)`);
  }
  if (isUsd && state.wallet.counters.crossBorderYearCents + q.totalZarCents > SARB_SDA_YEAR_CENTS) {
    return decline("Over your SARB annual allowance (R2 million)");
  }
  if (q.totalZarCents > state.wallet.balanceZarCents) {
    return decline(`Insufficient balance (${centsToZar(state.wallet.balanceZarCents)} available)`);
  }
  for (const b of budgetsFor(state, base.category)) {
    const spent = b.category === BUDGET_ALL ? state.wallet.counters.monthCents : (state.wallet.counters.categoryMonth?.[b.category] ?? 0);
    if (b.strict && spent + q.totalZarCents > b.limitCents) {
      return decline(`Over your monthly ${budgetLabel(b.category)} budget (${centsToZar(Math.max(0, b.limitCents - spent))} left)`);
    }
  }

  // Strong customer authentication for risky payments. Not a decline: ask, then retry.
  const reasons = stepUpReasons(input.currency, q.totalZarCents, verdict);
  if (reasons.length && !ctx.stepUpFresh) return { kind: "step_up", reasons, totalZarCents: q.totalZarCents };

  const burn = card.cardType === "SINGLE_USE";
  const entry: LedgerEntry = { ...base, status: "COMPLETED", declineReason: null, cardBurned: burn || undefined };
  const c = state.wallet.counters;

  // Budgets: new month-to-date totals and any 80% / 100% lines crossed (each fires once a month).
  const categoryMonth = { ...(c.categoryMonth ?? {}), [base.category]: (c.categoryMonth?.[base.category] ?? 0) + q.totalZarCents };
  const budgetAlerts = { ...(c.budgetAlerts ?? {}) };
  const alerts: BudgetAlert[] = [];
  for (const b of budgetsFor(state, base.category)) {
    const spent = b.category === BUDGET_ALL ? c.monthCents + q.totalZarCents : categoryMonth[base.category];
    const pct = (spent / b.limitCents) * 100;
    const threshold: 80 | 100 | null = pct >= 100 ? 100 : pct >= 80 ? 80 : null;
    if (threshold && (budgetAlerts[b.category] ?? 0) < threshold) {
      budgetAlerts[b.category] = threshold;
      alerts.push({ category: b.category, threshold, spentCents: spent, limitCents: b.limitCents });
    }
  }

  return {
    kind: "approved",
    entry,
    alerts,
    state: {
      wallet: {
        ...state.wallet,
        balanceZarCents: state.wallet.balanceZarCents - q.totalZarCents,
        counters: {
          ...c,
          dayCents: c.dayCents + q.totalZarCents,
          monthCents: c.monthCents + q.totalZarCents,
          crossBorderYearCents: c.crossBorderYearCents + (isUsd ? q.totalZarCents : 0),
          categoryMonth,
          budgetAlerts,
        },
      },
      cards: state.cards.map((x) =>
        x.id !== card.id
          ? x
          : {
              ...x,
              spentMonthCents: x.spentMonthCents + q.totalZarCents,
              ...(burn ? { status: "BURNED" as const, burnedAt: Date.now() } : {}),
            },
      ),
      ledger: [entry, ...state.ledger],
    },
  };
}

// ---------- seed ----------

/** A believable starting wallet so the demo isn't empty. Balance = R 5,000.00. */
export function seedState(ownerName: string): WalletState {
  const now = Date.now();
  const day = 86_400_000;
  const main = newCard({ label: "Everyday card", cardType: "STANDARD", limitCents: 15_000_00, network: "VISA" });
  const rate = rateToMicro("18.74");
  const usd = quoteUsd(25_00, rate);

  const mk = (e: Partial<LedgerEntry> & Pick<LedgerEntry, "type" | "merchantName" | "zarAmountCents">, ago: number): LedgerEntry => ({
    id: randomUUID(),
    cardId: e.type === "DEPOSIT" ? null : main.id,
    merchantUrl: null,
    category: e.type === "DEPOSIT" ? "Top-up" : categorize(e.merchantName),
    originalCurrency: "ZAR",
    originalAmountCents: e.zarAmountCents,
    fxRate: null,
    fxFeeZarCents: 0,
    status: "COMPLETED",
    declineReason: null,
    createdAt: now - ago,
    ...e,
  });

  const purchases = [
    mk({ type: "PURCHASE", merchantName: "Takealot", merchantUrl: "https://www.takealot.com", zarAmountCents: 549_00 }, 1 * day),
    mk(
      {
        type: "PURCHASE",
        merchantName: "Steam",
        merchantUrl: "https://store.steampowered.com",
        originalCurrency: "USD",
        originalAmountCents: 25_00,
        fxRate: microToRateString(rate),
        fxFeeZarCents: usd.feeZarCents,
        zarAmountCents: usd.totalZarCents,
      },
      2 * day,
    ),
    mk({ type: "PURCHASE", merchantName: "Checkers Sixty60", zarAmountCents: 386_45 }, 3 * day),
  ];
  const spent = purchases.reduce((s, p) => s + p.zarAmountCents, 0);
  const topUp = mk({ type: "DEPOSIT", merchantName: METHOD_NAME.PAYSHAP, method: "PAYSHAP", zarAmountCents: 5_000_00 + spent }, 4 * day);

  return {
    wallet: {
      id: randomUUID(),
      ownerName,
      currency: "ZAR",
      balanceZarCents: 5_000_00,
      counters: {
        dayKey: dayKey(),
        dayCents: 0,
        monthKey: monthKey(),
        monthCents: spent,
        yearKey: yearKey(),
        crossBorderYearCents: usd.totalZarCents,
        categoryMonth: categoryTotalsFromLedger(purchases, monthKey()),
        budgetAlerts: {},
      },
      createdAt: now - 4 * day,
    },
    cards: [{ ...main, spentMonthCents: spent }],
    ledger: [...purchases, topUp],
  };
}

// ---------- settings & one-time request IDs ----------

/** All stored settings, including the server-only safety block. Never send this to the browser. */
export function rawSettings(state: WalletState): WalletSettings {
  return { ...(state.wallet.settings ?? {}), confirmOnline: state.wallet.settings?.confirmOnline ?? true, budgets: state.wallet.settings?.budgets ?? [] };
}

export function getSettings(state: WalletState) {
  return { confirmOnline: state.wallet.settings?.confirmOnline ?? true, budgets: state.wallet.settings?.budgets ?? [] };
}

export function updateSettings(state: WalletState, patch: { confirmOnline?: boolean }): WalletState {
  const settings = { ...rawSettings(state) };
  if (typeof patch.confirmOnline === "boolean") settings.confirmOnline = patch.confirmOnline;
  return { ...state, wallet: { ...state.wallet, settings } };
}

export const isRequestUsed = (state: WalletState, id: string) => (state.wallet.usedRequestIds ?? []).includes(id);

export function markRequestUsed(state: WalletState, id: string): WalletState {
  const used = [...(state.wallet.usedRequestIds ?? []), id].slice(-20);
  return { ...state, wallet: { ...state.wallet, usedRequestIds: used } };
}

// ---------- archiving ----------

/** Hide a burned card from the card list (it stays in history). Only burned cards can be archived. */
export function setArchived(state: WalletState, id: string, archived: boolean): WalletState {
  const card = state.cards.find((c) => c.id === id);
  if (!card) throw new WalletError("Card not found.");
  if (card.status !== "BURNED") throw new WalletError("Only burned cards can be archived. Freeze a card instead.");
  return {
    ...state,
    cards: state.cards.map((c) => (c.id === id ? { ...c, archivedAt: archived ? Date.now() : undefined } : c)),
  };
}

// ---------- replacement ----------

export const REPLACE_REASONS = {
  SUSPICIOUS_SITE: "Used on a suspicious website",
  DETAILS_LEAKED: "Card details may have leaked",
  UNKNOWN_CHARGE: "I don't recognise a charge",
  LOST_DEVICE: "Lost my phone / device",
  OTHER: "Other",
} as const;
export type ReplaceReason = keyof typeof REPLACE_REASONS;

/**
 * Replace a compromised Everyday card: a brand-new number, expiry and CVV
 * with the same name, limit, USD setting and this month's spend so far.
 * The old card is burned (can never be charged again) and archived.
 */
export function replaceCard(state: WalletState, id: string): { state: WalletState; card: VirtualCard; old: VirtualCard } {
  const old = state.cards.find((c) => c.id === id);
  if (!old) throw new WalletError("Card not found.");
  if (old.status === "BURNED") throw new WalletError("This card is already burned.");
  if (old.cardType !== "STANDARD") throw new WalletError("Single-use cards can't be replaced. Just create a new one.");

  const fresh = newCard({
    label: old.label.replace(/ \(replaced\)$/, ""),
    cardType: "STANDARD",
    limitCents: old.spendLimitZarCents,
    network: old.network,
    internationalEnabled: old.internationalEnabled,
  });
  // Don't reuse the old last 4 digits, so the two are easy to tell apart.
  if (fresh.panLast4 === old.panLast4) return replaceCard(state, id);

  const replacement: VirtualCard = { ...fresh, spentMonthCents: old.spentMonthCents, spentMonthKey: old.spentMonthKey };
  const now = Date.now();
  const retired: VirtualCard = {
    ...old,
    label: `${old.label.replace(/ \(replaced\)$/, "").slice(0, 21)} (replaced)`,
    status: "BURNED",
    burnedAt: now,
    archivedAt: now,
  };
  const cards = state.cards.map((c) => (c.id === id ? retired : c));
  // Keep storage small: at most 4 archived cards in the working set (all stay in the database).
  const archived = cards.filter((c) => c.archivedAt);
  const drop = new Set(archived.slice(0, Math.max(0, archived.length - 4)).map((c) => c.id));
  return {
    state: { ...state, cards: [...cards.filter((c) => !drop.has(c.id)), replacement] },
    card: replacement,
    old: retired,
  };
}

// ---------- budgets ----------

const MAX_BUDGETS = 10;

export function setBudget(state: WalletState, input: { category: string; limitCents: number; strict: boolean }): WalletState {
  const category = String(input.category);
  if (category !== BUDGET_ALL && !(BUDGET_CATEGORIES as readonly string[]).includes(category)) throw new WalletError("Pick a category.");
  const limit = Math.trunc(Number(input.limitCents));
  if (!Number.isSafeInteger(limit) || limit < 50_00 || limit > 2_000_000_00) {
    throw new WalletError("Budgets must be between R 50.00 and R 2,000,000.00.");
  }
  const settings = rawSettings(state);
  const others = (settings.budgets ?? []).filter((b) => b.category !== category);
  if (others.length >= MAX_BUDGETS) throw new WalletError(`You can have up to ${MAX_BUDGETS} budgets.`);
  const budgets = [...others, { category, limitCents: limit, strict: !!input.strict }];
  // Re-arm alerts for this budget if it was raised above the current spend.
  const counters = { ...state.wallet.counters, budgetAlerts: { ...(state.wallet.counters.budgetAlerts ?? {}) } };
  const spent = budgetSpent(state, category);
  const pct = (spent / limit) * 100;
  counters.budgetAlerts![category] = pct >= 100 ? 100 : pct >= 80 ? 80 : 0;
  return { ...state, wallet: { ...state.wallet, settings: { ...settings, budgets }, counters } };
}

export function removeBudget(state: WalletState, category: string): WalletState {
  const settings = rawSettings(state);
  return { ...state, wallet: { ...state.wallet, settings: { ...settings, budgets: (settings.budgets ?? []).filter((b) => b.category !== category) } } };
}

/** Would this payment cross a budget line? Plain-language notes for the approval screen. */
export function budgetNotes(state: WalletState, category: string, addCents: number): string[] {
  const notes: string[] = [];
  for (const b of budgetsFor(state, category)) {
    const before = budgetSpent(state, b.category);
    const after = before + addCents;
    const label = budgetLabel(b.category);
    if (after > b.limitCents) {
      notes.push(`This takes you over your ${label} budget (${centsToZar(after)} of ${centsToZar(b.limitCents)})${b.strict ? " and will be declined" : ""}.`);
    } else if (after >= b.limitCents * 0.8) {
      notes.push(`This uses ${Math.round((after / b.limitCents) * 100)}% of your ${label} budget (${centsToZar(b.limitCents - after)} left).`);
    }
  }
  return notes;
}
