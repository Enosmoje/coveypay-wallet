import "server-only";
import { adminClient, type Account } from "@/lib/supabase/server";
import { WalletError, seedState } from "./engine";
import type { Budget, LedgerEntry, SafetyState, SpendCounters, VirtualCard, WalletState } from "./types";

/**
 * Account mode: the wallet lives in Supabase Postgres. Reads use the
 * service-role client on the server; every save goes through the
 * save_wallet_state() function so balance, cards and ledger change together,
 * and only if nothing else changed the wallet in between (version check).
 */

const LEDGER_LOAD = 50;

type WalletRow = {
  id: string;
  owner_name: string;
  balance_zar_cents: number;
  counters: SpendCounters | Record<string, never>;
  settings: { confirmOnline?: boolean; budgets?: Budget[]; safety?: SafetyState } | null;
  used_request_ids: string[] | null;
  version: number;
  created_at: string;
};

type CardRow = {
  id: string;
  label: string;
  card_type: VirtualCard["cardType"];
  network: VirtualCard["network"];
  pan_last4: string;
  simulated_pan: string;
  simulated_cvv: string;
  expiry: string;
  spend_limit_zar_cents: number;
  international_enabled: boolean;
  status: VirtualCard["status"];
  spent_month_cents: number;
  spent_month_key: string;
  locked_domain: string | null;
  burned_at: string | null;
  archived_at: string | null;
  created_at: string;
};

type LedgerRow = {
  id: string;
  card_id: string | null;
  type: LedgerEntry["type"];
  merchant_name: string;
  merchant_url: string | null;
  category: string | null;
  method: LedgerEntry["method"] | null;
  channel: LedgerEntry["channel"] | null;
  original_currency: LedgerEntry["originalCurrency"];
  original_amount_cents: number;
  fx_rate: string | number | null;
  fx_fee_zar_cents: number;
  zar_amount_cents: number;
  status: LedgerEntry["status"];
  decline_reason: string | null;
  scam_verdict: LedgerEntry["scamVerdict"] | null;
  card_burned: boolean;
  request_id: string | null;
  created_at: string;
};

const ms = (iso: string) => Date.parse(iso);
const iso = (t: number | undefined) => (t ? new Date(t).toISOString() : null);

function toCard(r: CardRow): VirtualCard {
  return {
    id: r.id,
    label: r.label,
    cardType: r.card_type,
    network: r.network,
    panLast4: r.pan_last4,
    simulatedPan: r.simulated_pan,
    simulatedCvv: r.simulated_cvv,
    expiry: r.expiry,
    spendLimitZarCents: Number(r.spend_limit_zar_cents),
    internationalEnabled: r.international_enabled,
    status: r.status,
    spentMonthCents: Number(r.spent_month_cents),
    spentMonthKey: r.spent_month_key,
    lockedDomain: r.locked_domain ?? undefined,
    burnedAt: r.burned_at ? ms(r.burned_at) : undefined,
    archivedAt: r.archived_at ? ms(r.archived_at) : undefined,
    createdAt: ms(r.created_at),
  };
}

function toEntry(r: LedgerRow): LedgerEntry {
  return {
    id: r.id,
    cardId: r.card_id,
    type: r.type,
    merchantName: r.merchant_name,
    merchantUrl: r.merchant_url,
    category: r.category ?? "",
    method: r.method ?? undefined,
    channel: r.channel ?? undefined,
    originalCurrency: r.original_currency,
    originalAmountCents: Number(r.original_amount_cents),
    fxRate: r.fx_rate === null ? null : Number(r.fx_rate).toFixed(4),
    fxFeeZarCents: Number(r.fx_fee_zar_cents),
    zarAmountCents: Number(r.zar_amount_cents),
    status: r.status,
    declineReason: r.decline_reason,
    scamVerdict: r.scam_verdict ?? undefined,
    cardBurned: r.card_burned || undefined,
    requestId: r.request_id ?? undefined,
    createdAt: ms(r.created_at),
  };
}

const cardJson = (c: VirtualCard) => ({
  id: c.id,
  label: c.label,
  card_type: c.cardType,
  network: c.network,
  pan_last4: c.panLast4,
  simulated_pan: c.simulatedPan,
  simulated_cvv: c.simulatedCvv,
  expiry: c.expiry,
  spend_limit_zar_cents: c.spendLimitZarCents,
  international_enabled: c.internationalEnabled,
  status: c.status,
  spent_month_cents: c.spentMonthCents,
  spent_month_key: c.spentMonthKey,
  locked_domain: c.lockedDomain ?? null,
  burned_at: iso(c.burnedAt),
  archived_at: iso(c.archivedAt),
  created_at: iso(c.createdAt),
});

const entryJson = (e: LedgerEntry) => ({
  id: e.id,
  card_id: e.cardId,
  type: e.type,
  merchant_name: e.merchantName,
  merchant_url: e.merchantUrl,
  category: e.category,
  method: e.method ?? null,
  channel: e.channel ?? null,
  original_currency: e.originalCurrency,
  original_amount_cents: e.originalAmountCents,
  fx_rate: e.fxRate,
  fx_fee_zar_cents: e.fxFeeZarCents,
  zar_amount_cents: e.zarAmountCents,
  status: e.status,
  decline_reason: e.declineReason,
  scam_verdict: e.scamVerdict ?? null,
  card_burned: !!e.cardBurned,
  request_id: e.requestId ?? null,
  created_at: iso(e.createdAt),
});

export async function dbLoad(account: Account): Promise<WalletState> {
  const db = adminClient();
  const { data: w, error } = await db.from("wallets").select("*").eq("user_id", account.id).maybeSingle<WalletRow>();
  if (error) throw new Error(`Couldn't load wallet: ${error.message}`);
  if (!w) return dbCreate(account);

  const [cards, ledger] = await Promise.all([
    db.from("virtual_cards").select("*").eq("wallet_id", w.id).order("created_at", { ascending: true }).returns<CardRow[]>(),
    db.from("ledger_entries").select("*").eq("wallet_id", w.id).order("created_at", { ascending: false }).limit(LEDGER_LOAD).returns<LedgerRow[]>(),
  ]);
  if (cards.error || ledger.error) throw new Error("Couldn't load wallet details.");

  const all = (cards.data ?? []).map(toCard);
  // Every live card, burned cards not yet archived, and the 10 most recently archived.
  const live = all.filter((c) => c.status !== "BURNED");
  const burned = all.filter((c) => c.status === "BURNED" && !c.archivedAt);
  const archived = all.filter((c) => c.status === "BURNED" && c.archivedAt).slice(-10);

  return {
    wallet: {
      id: w.id,
      ownerName: w.owner_name,
      currency: "ZAR",
      balanceZarCents: Number(w.balance_zar_cents),
      counters: w.counters as SpendCounters,
      settings: { ...(w.settings ?? {}), confirmOnline: w.settings?.confirmOnline ?? true, budgets: w.settings?.budgets ?? [] },
      usedRequestIds: w.used_request_ids ?? [],
      version: w.version,
      createdAt: ms(w.created_at),
    },
    cards: [...live, ...burned, ...archived],
    ledger: (ledger.data ?? []).map(toEntry),
  };
}

/** First login: create the wallet with the same R 5,000 demo starting point. */
async function dbCreate(account: Account): Promise<WalletState> {
  const db = adminClient();
  const seed = seedState(account.name);
  const { data, error } = await db
    .from("wallets")
    .insert({
      id: seed.wallet.id,
      user_id: account.id,
      owner_name: account.name,
      balance_zar_cents: 0,
      counters: seed.wallet.counters,
      settings: { confirmOnline: true },
    })
    .select("version")
    .single<{ version: number }>();
  if (error) {
    // Two first requests at once: the other one won, just load it.
    if (error.code === "23505") return dbLoad(account);
    throw new Error(`Couldn't create wallet: ${error.message}`);
  }
  const state: WalletState = { ...seed, wallet: { ...seed.wallet, version: data.version } };
  await dbSave(state);
  return { ...state, wallet: { ...state.wallet, version: data.version + 1 } };
}

export async function dbSave(state: WalletState) {
  const db = adminClient();
  const { data, error } = await db.rpc("save_wallet_state", {
    p_wallet_id: state.wallet.id,
    p_expected_version: state.wallet.version ?? 0,
    p_balance: state.wallet.balanceZarCents,
    p_counters: state.wallet.counters,
    p_settings: state.wallet.settings ?? { confirmOnline: true },
    p_used: state.wallet.usedRequestIds ?? [],
    p_cards: state.cards.map(cardJson),
    // Only the newest rows can be new; the rest are ignored by ON CONFLICT DO NOTHING.
    p_ledger: state.ledger.slice(0, 10).map(entryJson),
  });
  if (error) {
    if (error.message.includes("stale_wallet")) {
      throw new WalletError("Your wallet was updated in another tab. Refresh and try again.");
    }
    throw new Error(`Couldn't save wallet: ${error.message}`);
  }
  return data as number;
}

/** Up to a year of ledger rows for the Spending page (newest first). */
export async function dbLedgerHistory(account: Account, days = 365, limit = 2000): Promise<LedgerEntry[]> {
  const db = adminClient();
  const { data: w } = await db.from("wallets").select("id").eq("user_id", account.id).maybeSingle<{ id: string }>();
  if (!w) return [];
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const { data, error } = await db
    .from("ledger_entries")
    .select("*")
    .eq("wallet_id", w.id)
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(limit)
    .returns<LedgerRow[]>();
  if (error) throw new Error(`Couldn't load history: ${error.message}`);
  return (data ?? []).map(toEntry);
}
