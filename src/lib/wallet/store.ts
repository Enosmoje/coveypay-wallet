import "server-only";
import { cookies } from "next/headers";
import { signPacked, verifyPacked } from "@/lib/security/signed";
import { getOrCreateUser } from "@/lib/security/session";
import { WalletError, seedState } from "./engine";
import { currentAccount } from "@/lib/supabase/server";
import { dbLoad, dbSave } from "./dbStore";
import type { LedgerEntry, PublicCard, VirtualCard, Wallet, WalletState } from "./types";

/**
 * Signed in with Supabase -> the wallet is in Postgres (dbStore.ts).
 * Otherwise demo-mode storage: the wallet lives in two compressed, HMAC-signed,
 * httpOnly cookies, so it works on free serverless hosting with no database
 * and users can't edit their own balance. Swap this file for a Supabase
 * implementation (supabase/schema.sql) to go multi-device.
 */

const WALLET_COOKIE = "zw_wallet";
const LEDGER_COOKIE = "zw_ledger";
const LEDGER_KEEP = 30;
const YEAR = 60 * 60 * 24 * 365;

type WalletCookie = { v: 1; uid: string; wallet: Wallet; cards: VirtualCard[] };
type LedgerCookie = { v: 1; uid: string; ledger: LedgerEntry[] };

const opts = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: YEAR,
};

export async function loadState(): Promise<WalletState> {
  const account = await currentAccount();
  if (account) return dbLoad(account);
  const user = await getOrCreateUser();
  const jar = await cookies();
  const w = verifyPacked<WalletCookie>(jar.get(WALLET_COOKIE)?.value);
  const l = verifyPacked<LedgerCookie>(jar.get(LEDGER_COOKIE)?.value);
  if (w && w.uid === user.id) {
    return { wallet: w.wallet, cards: w.cards, ledger: l && l.uid === user.id ? l.ledger : [] };
  }
  const fresh = seedState(user.name);
  await saveState(fresh);
  return fresh;
}

export async function saveState(state: WalletState) {
  const account = await currentAccount();
  if (account) {
    await dbSave(state);
    return;
  }
  const user = await getOrCreateUser();
  const jar = await cookies();
  jar.set(WALLET_COOKIE, signPacked<WalletCookie>({ v: 1, uid: user.id, wallet: state.wallet, cards: state.cards }), opts);
  jar.set(
    LEDGER_COOKIE,
    signPacked<LedgerCookie>({ v: 1, uid: user.id, ledger: state.ledger.slice(0, LEDGER_KEEP) }),
    opts,
  );
}

export async function resetState(): Promise<WalletState> {
  if (await currentAccount()) {
    throw new WalletError("Real accounts keep their full history, so they can't be reset. Sign out to use the demo wallet.");
  }
  const user = await getOrCreateUser();
  const fresh = seedState(user.name);
  await saveState(fresh);
  return fresh;
}

/** Strip the full card number and CVV before anything goes to the browser. */
export function toPublic(state: WalletState): {
  wallet: Wallet;
  cards: PublicCard[];
  ledger: LedgerEntry[];
} {
  return {
    wallet: state.wallet,
    cards: state.cards.map(({ simulatedPan: _p, simulatedCvv: _c, ...rest }) => rest), // eslint-disable-line @typescript-eslint/no-unused-vars
    ledger: state.ledger,
  };
}
