// Domain types. Every money field is INTEGER CENTS (see CLAUDE.md "Money Rule").

export type Currency = "ZAR" | "USD";
export type CardType = "STANDARD" | "SINGLE_USE";
export type CardStatus = "ACTIVE" | "FROZEN" | "BURNED";
export type CardNetwork = "VISA" | "MASTERCARD";
export type DepositMethod = "PAYSHAP" | "INSTANT_EFT" | "BANK_TRANSFER" | "COVEYPAY";
export type LedgerType = "DEPOSIT" | "PURCHASE" | "REFUND";
export type LedgerStatus = "COMPLETED" | "DECLINED";
export type Verdict = "SAFE" | "CAUTION" | "DANGER";
export type Channel = "ONLINE" | "IN_STORE";

export type VirtualCard = {
  id: string;
  label: string;
  cardType: CardType;
  network: CardNetwork;
  panLast4: string;
  simulatedPan: string;
  simulatedCvv: string;
  expiry: string; // MM/YY
  /** STANDARD: monthly limit. SINGLE_USE: the one-off spend cap. */
  spendLimitZarCents: number;
  internationalEnabled: boolean;
  status: CardStatus;
  spentMonthCents: number;
  spentMonthKey: string; // YYYY-MM the counter belongs to
  /** Optional: single-use card created for a specific store. */
  lockedDomain?: string;
  burnedAt?: number;
  /** Burned cards can be archived: hidden from the card list, kept for history. */
  archivedAt?: number;
  createdAt: number;
};

/** What the browser receives: PAN and CVV only after a "reveal". */
export type PublicCard = Omit<VirtualCard, "simulatedPan" | "simulatedCvv">;

export type LedgerEntry = {
  id: string;
  cardId: string | null;
  type: LedgerType;
  merchantName: string;
  merchantUrl: string | null;
  category: string;
  method?: DepositMethod;
  originalCurrency: Currency;
  originalAmountCents: number;
  /** ZAR per 1 USD as a fixed 4-decimal string (e.g. "18.7400"), never a float. */
  fxRate: string | null;
  fxFeeZarCents: number;
  /** Total ZAR moved (incl. FX fee). Positive for deposits, positive for purchases (direction from type). */
  zarAmountCents: number;
  status: LedgerStatus;
  declineReason: string | null;
  scamVerdict?: Verdict;
  /** Where the card was used. Missing on older entries = ONLINE. */
  channel?: Channel;
  /** The approval request this payment answered (cross-device approvals). */
  requestId?: string;
  cardBurned?: boolean;
  createdAt: number;
};

export type SpendCounters = {
  dayKey: string;
  dayCents: number;
  monthKey: string;
  monthCents: number;
  yearKey: string;
  /** Foreign-currency spend this calendar year, tracked against the SARB allowance. */
  crossBorderYearCents: number;
  /** Approved spend this month per category (for budgets). Key "ALL" is not stored: use monthCents. */
  categoryMonth?: Record<string, number>;
  /** Highest budget alert already sent this month per budget (80 or 100), so each fires once. */
  budgetAlerts?: Record<string, number>;
};

/** A monthly spending budget for one category, or "ALL" for total spending. */
export type Budget = {
  category: string;
  limitCents: number;
  /** Strict: decline any payment that would go over. Otherwise just warn. */
  strict: boolean;
};

export type BudgetAlert = { category: string; threshold: 80 | 100; spentCents: number; limitCents: number };

export type Wallet = {
  id: string;
  ownerName: string;
  currency: "ZAR";
  balanceZarCents: number;
  counters: SpendCounters;
  settings?: WalletSettings;
  /** IDs of confirmation / till requests already paid, so none can be charged twice. */
  usedRequestIds?: string[];
  /** Database row version for safe concurrent saves (account mode only). */
  version?: number;
  createdAt: number;
};

export type WalletSettings = {
  /** Ask "Approve this purchase?" before every online card payment (3-D Secure style). */
  confirmOnline: boolean;
  budgets?: Budget[];
  /** Safety PIN, duress mode and unusual-spending alerts. Server-only: never sent to the browser. */
  safety?: SafetyState;
};

/**
 * Protection against forced spending (e.g. express kidnapping).
 * PINs are stored only as salted scrypt hashes.
 */
export type SafetyState = {
  pinHash?: string;
  /** The secret "I'm in danger" PIN. Works like the normal PIN but silently starts safety mode. */
  safetyPinHash?: string;
  /** Balance shown (and spendable) in safety mode. */
  decoyCents?: number;
  pinFails?: number;
  pinLockedUntil?: number;
  /** Share the phone's location with safety contacts in an emergency (permission asked at setup). */
  locationOptIn?: boolean;
  /** Tell safety contacts about unusual spending. Default on. */
  anomalyAlerts?: boolean;
  lastAnomalyAt?: number;
  /** Which warning signs the last alert reported, so a NEW sign isn't held back by the cool-down. */
  lastAnomalyCodes?: string[];
  /** Set while safety mode (duress) is on. */
  duress?: { since: number; decoyLeftCents: number };
};

export type WalletState = {
  wallet: Wallet;
  cards: VirtualCard[];
  ledger: LedgerEntry[]; // newest first
};

export type FxQuote = {
  /** ZAR per USD x 1,000,000, so all maths stays integer. */
  rateMicro: number;
  rate: string; // "18.7400"
  source: "live" | "cached" | "fallback";
  updatedAt: number;
};
