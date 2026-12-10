// Types the browser receives from /api/wallet.
import type { FxQuote, LedgerEntry, PublicCard, Wallet } from "./types";
import type { ScanResult } from "@/lib/scam/scan";

export type WalletSnapshot = {
  wallet: Wallet;
  cards: PublicCard[];
  ledger: LedgerEntry[];
  fx: FxQuote;
  security: { fresh: boolean; hasPasskeys: boolean };
};

export type PurchaseResponse =
  | ({ outcome: "approved" | "declined"; entry: LedgerEntry; scan: ScanResult | null } & WalletSnapshot)
  | { outcome: "step_up"; reasons: string[]; totalZarCents: number; scan: ScanResult | null };

export type { ScanResult };
