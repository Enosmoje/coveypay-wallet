import "server-only";
import { randomInt, randomUUID } from "node:crypto";
import { adminClient, supabaseConfigured } from "@/lib/supabase/server";
import { WalletError } from "@/lib/wallet/engine";

/**
 * Money in from other people.
 *
 * Every wallet gets a short pay code (e.g. K7P3MQ2X) that works as:
 *  - a pay link / QR code:   /pay/K7P3MQ2X  (anyone, from any bank, no app needed)
 *  - a PayShap ID:           K7P3MQ2X@coveypay   (simulated until the sponsor bank is live)
 *  - an EFT reference:       CP-K7P3MQ2X          (simulated)
 *
 * A payment is first recorded as "incoming" here, then the recipient's wallet
 * claims it the next time it loads. That works for both demo wallets (kept in
 * the browser) and accounts, and a payment can never be credited twice.
 */

export const RECEIVE_MAX_CENTS = 50_000_00;
export const RECEIVE_MIN_CENTS = 1_00;
export type InMethod = "PAYSHAP" | "INSTANT_EFT" | "COVEYPAY";

export type ReceiveLink = { code: string; ownerKey: string; displayName: string; createdAt: number };
export type Incoming = {
  id: string;
  recipientKey: string;
  amountCents: number;
  payerName: string;
  reference: string | null;
  method: InMethod;
  status: InStatus;
  createdAt: number;
};
/** HELD: a wallet-to-wallet transfer waiting for the sender's wallet to be debited. */
export type InStatus = "HELD" | "PENDING" | "CLAIMED" | "CANCELLED";

const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I/L
const newCode = () => Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
export const validCode = (c: unknown): c is string => typeof c === "string" && /^[A-HJ-NP-Z2-9]{8}$/.test(c);

/** "Thandi Mokoena" -> "Thandi M." (enough for the payer to check they have the right person). */
export function displayNameOf(full: string) {
  const parts = full.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "CoveyPay user";
  return parts.length === 1 ? parts[0] : `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`;
}

type Mem = { links: ReceiveLink[]; incoming: Incoming[] };
const mem: Mem = ((globalThis as { __cpReceive?: Mem }).__cpReceive ??= { links: [], incoming: [] });
const dbOn = () => supabaseConfigured();

type LinkRow = { code: string; owner_key: string; display_name: string; created_at: string };
type InRow = {
  id: string;
  recipient_key: string;
  amount_cents: number;
  payer_name: string;
  reference: string | null;
  method: InMethod;
  status: InStatus;
  created_at: string;
};
const fromLink = (r: LinkRow): ReceiveLink => ({ code: r.code, ownerKey: r.owner_key, displayName: r.display_name, createdAt: Date.parse(r.created_at) });
const fromIn = (r: InRow): Incoming => ({
  id: r.id,
  recipientKey: r.recipient_key,
  amountCents: Number(r.amount_cents),
  payerName: r.payer_name,
  reference: r.reference,
  method: r.method,
  status: r.status,
  createdAt: Date.parse(r.created_at),
});

/** This wallet's pay code, created on first use. */
export async function ensureLink(ownerKey: string, ownerName: string): Promise<ReceiveLink> {
  const displayName = displayNameOf(ownerName);
  if (!dbOn()) {
    let l = mem.links.find((x) => x.ownerKey === ownerKey);
    if (!l) {
      l = { code: newCode(), ownerKey, displayName, createdAt: Date.now() };
      mem.links.push(l);
    }
    return l;
  }
  const db = adminClient();
  const { data } = await db.from("receive_links").select("*").eq("owner_key", ownerKey).maybeSingle<LinkRow>();
  if (data) return fromLink(data);
  for (let i = 0; i < 5; i++) {
    const { data: row, error } = await db
      .from("receive_links")
      .insert({ code: newCode(), owner_key: ownerKey, display_name: displayName })
      .select("*")
      .single<LinkRow>();
    if (row) return fromLink(row);
    if (error && !/duplicate|unique/i.test(error.message)) throw new Error(`Couldn't create your pay link: ${error.message}`);
    // a clash on owner_key means another request just made it
    const again = await db.from("receive_links").select("*").eq("owner_key", ownerKey).maybeSingle<LinkRow>();
    if (again.data) return fromLink(again.data);
  }
  throw new Error("Couldn't create your pay link. Try again.");
}

export async function linkByCode(code: string): Promise<ReceiveLink | null> {
  if (!validCode(code)) return null;
  if (!dbOn()) return mem.links.find((l) => l.code === code) ?? null;
  const { data } = await adminClient().from("receive_links").select("*").eq("code", code).maybeSingle<LinkRow>();
  return data ? fromLink(data) : null;
}

export async function createIncoming(
  link: ReceiveLink,
  input: { amountCents: unknown; payerName: unknown; reference?: unknown; method?: unknown },
  opts: { held?: boolean; senderKey?: string } = {},
): Promise<Incoming> {
  const amount = Math.trunc(Number(input.amountCents));
  if (!Number.isSafeInteger(amount) || amount < RECEIVE_MIN_CENTS || amount > RECEIVE_MAX_CENTS) {
    throw new WalletError("Enter an amount between R 1.00 and R 50,000.00.");
  }
  const payerName = typeof input.payerName === "string" ? input.payerName.trim().replace(/\s+/g, " ").slice(0, 40) : "";
  if (payerName.length < 2) throw new WalletError("Enter your name so they know who paid.");
  const reference = typeof input.reference === "string" && input.reference.trim() ? input.reference.trim().replace(/\s+/g, " ").slice(0, 40) : null;
  const method: InMethod = input.method === "INSTANT_EFT" ? "INSTANT_EFT" : input.method === "COVEYPAY" && opts.senderKey ? "COVEYPAY" : "PAYSHAP";
  const inc: Incoming = {
    id: randomUUID(),
    recipientKey: link.ownerKey,
    amountCents: amount,
    payerName,
    reference,
    method,
    status: opts.held ? "HELD" : "PENDING",
    createdAt: Date.now(),
  };
  if (!dbOn()) {
    mem.incoming.push(inc);
    return inc;
  }
  const { error } = await adminClient().from("incoming_payments").insert({
    id: inc.id,
    recipient_key: inc.recipientKey,
    amount_cents: amount,
    payer_name: payerName,
    reference,
    method,
    status: inc.status,
    sender_key: opts.senderKey ?? null,
  });
  if (error) throw new Error(`Payment not recorded: ${error.message}`);
  return inc;
}

export async function pendingFor(recipientKey: string): Promise<Incoming[]> {
  if (!dbOn()) return mem.incoming.filter((i) => i.recipientKey === recipientKey && i.status === "PENDING");
  const { data, error } = await adminClient()
    .from("incoming_payments")
    .select("*")
    .eq("recipient_key", recipientKey)
    .eq("status", "PENDING")
    .order("created_at", { ascending: true })
    .limit(50)
    .returns<InRow[]>();
  if (error) throw new Error(error.message);
  return (data ?? []).map(fromIn);
}

export async function markClaimed(ids: string[]) {
  if (!ids.length) return;
  if (!dbOn()) {
    for (const i of mem.incoming) if (ids.includes(i.id)) i.status = "CLAIMED";
    return;
  }
  const { error } = await adminClient()
    .from("incoming_payments")
    .update({ status: "CLAIMED", claimed_at: new Date().toISOString() })
    .in("id", ids)
    .eq("status", "PENDING");
  if (error) console.error("[receive] couldn't mark claimed:", error.message);
}

export async function recentIncoming(recipientKey: string, limit = 10): Promise<Incoming[]> {
  if (!dbOn()) {
    return mem.incoming
      .filter((i) => i.recipientKey === recipientKey && (i.status === "PENDING" || i.status === "CLAIMED"))
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, limit);
  }
  const { data } = await adminClient()
    .from("incoming_payments")
    .select("*")
    .eq("recipient_key", recipientKey)
    .in("status", ["PENDING", "CLAIMED"])
    .order("created_at", { ascending: false })
    .limit(limit)
    .returns<InRow[]>();
  return (data ?? []).map(fromIn);
}

/** A held transfer: the sender's wallet was debited, so the recipient may now be credited. */
export async function releaseHeld(id: string) {
  if (!dbOn()) {
    const i = mem.incoming.find((x) => x.id === id && x.status === "HELD");
    if (i) i.status = "PENDING";
    return;
  }
  const { error } = await adminClient().from("incoming_payments").update({ status: "PENDING" }).eq("id", id).eq("status", "HELD");
  if (error) throw new Error(`Transfer not released: ${error.message}`);
}

/** The sender's wallet couldn't be debited: the transfer never happened. */
export async function cancelHeld(id: string) {
  if (!dbOn()) {
    const i = mem.incoming.find((x) => x.id === id && x.status === "HELD");
    if (i) i.status = "CANCELLED";
    return;
  }
  await adminClient().from("incoming_payments").update({ status: "CANCELLED" }).eq("id", id).eq("status", "HELD");
}

/** Finds a CoveyPay wallet from a pay link, a pay code or a PayShap ID like k7p3mq2x@coveypay. */
export function parseRecipient(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const t = raw.trim();
  const m = t.match(/\/pay\/([A-Za-z0-9]{8})(?:[/?#]|$)/) ?? t.match(/^([A-Za-z0-9]{8})(?:@coveypay)?$/i) ?? t.match(/^CP-([A-Za-z0-9]{8})$/i);
  if (!m) return null;
  const code = m[1].toUpperCase();
  return validCode(code) ? code : null;
}
