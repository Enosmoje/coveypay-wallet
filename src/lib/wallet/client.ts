// Types the browser receives from /api/wallet.
import type { Budget, BudgetAlert, FxQuote, LedgerEntry, PublicCard, Wallet } from "./types";
import type { ScanResult } from "@/lib/scam/scan";

export type WalletSnapshot = {
  wallet: Wallet;
  cards: PublicCard[];
  ledger: LedgerEntry[];
  fx: FxQuote;
  security: { fresh: boolean; hasPasskeys: boolean };
  settings: { confirmOnline: boolean; budgets: Budget[]; safety: PublicSafety };
  account: { mode: "account"; email: string | null; name: string } | { mode: "demo"; accountsAvailable: boolean };
};

/** "Approve this purchase?" request, 3-D Secure style. */
export type PurchaseConfirm = {
  token: string;
  expiresInSec: number;
  merchantName: string;
  merchantUrl: string | null;
  currency: "ZAR" | "USD";
  amountCents: number;
  totalZarCents: number;
  feeZarCents: number;
  rate: string | null;
  card: { label: string; panLast4: string; cardType: "STANDARD" | "SINGLE_USE" };
  stepUpReasons: string[];
  budgetNotes?: string[];
  /** An app PIN is set: approving needs it. */
  pinRequired?: boolean;
};

export type PublicSafety = { pinSet: boolean; decoyCents: number; locationOptIn: boolean; anomalyAlerts: boolean };

export type PurchaseResponse =
  | ({ outcome: "approved" | "declined"; entry: LedgerEntry; scan: ScanResult | null; budgetAlerts?: BudgetAlert[] } & WalletSnapshot)
  | { outcome: "step_up"; reasons: string[]; totalZarCents: number; scan: ScanResult | null }
  | { outcome: "confirm"; confirm: PurchaseConfirm; scan: ScanResult | null };

export type { ScanResult };
