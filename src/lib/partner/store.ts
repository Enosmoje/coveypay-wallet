import "server-only";
import { randomUUID } from "node:crypto";
import { adminClient, supabaseConfigured } from "@/lib/supabase/server";

/**
 * Storage for the Safety API. Supabase in production; in memory when no
 * database is configured (local demo mode), like the rest of the app.
 */

export type Mode = "test" | "live";

export type KeyRecord = { id: string; mode: Mode; revoked: boolean; partner: { id: string; name: string; liveEnabled: boolean } };

export type CustomerRow = {
  partner_id: string;
  mode: Mode;
  ref: string;
  owner_key: string;
  first_name: string;
  decoy_balance_cents: number;
  anomaly_alerts: boolean;
  duress_active: boolean;
  duress_started_at: string | null;
  duress_spent_cents: number;
  last_anomaly_at: string | null;
  last_anomaly_codes: string[];
  created_at: string;
};

export type TxnRow = {
  partner_id: string;
  mode: Mode;
  customer_ref: string;
  txn_id: string;
  amount_cents: number;
  status: "APPROVED" | "DECLINED";
  merchant: string | null;
  channel: string | null;
  occurred_at: string;
  flags: string[];
};

type RequestRow = { request_hash: string; status_code: number; response: unknown };

type Mem = {
  partners: { id: string; name: string; email: string; liveEnabled: boolean; ipHash: string | null; createdAt: number }[];
  keys: { id: string; partnerId: string; mode: Mode; hash: string; revoked: boolean }[];
  usage: Map<string, number>;
  customers: CustomerRow[];
  txns: TxnRow[];
  requests: Map<string, RequestRow>;
};
const mem: Mem = ((globalThis as { __cpPartner?: Mem }).__cpPartner ??= {
  partners: [],
  keys: [],
  usage: new Map(),
  customers: [],
  txns: [],
  requests: new Map(),
});

const on = () => supabaseConfigured();
const db = () => adminClient();
const fail = (e: { message: string } | null) => {
  if (e) throw new Error(e.message);
};
const sastDay = () => new Date(Date.now() + 2 * 3600_000).toISOString().slice(0, 10);

// ---------- partners & keys ----------

export async function findKey(hash: string): Promise<KeyRecord | null> {
  if (!on()) {
    const k = mem.keys.find((x) => x.hash === hash);
    const p = k && mem.partners.find((x) => x.id === k.partnerId);
    return k && p ? { id: k.id, mode: k.mode, revoked: k.revoked, partner: { id: p.id, name: p.name, liveEnabled: p.liveEnabled } } : null;
  }
  const { data, error } = await db()
    .from("partner_api_keys")
    .select("id, mode, revoked_at, partner:partners(id, name, live_enabled)")
    .eq("key_hash", hash)
    .maybeSingle<{ id: string; mode: Mode; revoked_at: string | null; partner: { id: string; name: string; live_enabled: boolean } | null }>();
  fail(error);
  if (!data?.partner) return null;
  return { id: data.id, mode: data.mode, revoked: !!data.revoked_at, partner: { id: data.partner.id, name: data.partner.name, liveEnabled: data.partner.live_enabled } };
}

/** Counts one request for today and returns today's total. */
export async function hit(keyId: string): Promise<number> {
  if (!on()) {
    const k = `${keyId}:${sastDay()}`;
    const n = (mem.usage.get(k) ?? 0) + 1;
    mem.usage.set(k, n);
    return n;
  }
  const { data, error } = await db().rpc("partner_hit", { p_key: keyId });
  fail(error);
  return typeof data === "number" ? data : 0;
}

export function touchKey(keyId: string) {
  if (!on()) return;
  void db().from("partner_api_keys").update({ last_used_at: new Date().toISOString() }).eq("id", keyId).then(() => {});
}

export async function signupsSince(ipHash: string, sinceMs: number): Promise<number> {
  if (!on()) return mem.partners.filter((p) => p.ipHash === ipHash && p.createdAt > sinceMs).length;
  const { count, error } = await db()
    .from("partners")
    .select("id", { count: "exact", head: true })
    .eq("signup_ip_hash", ipHash)
    .gt("created_at", new Date(sinceMs).toISOString());
  fail(error);
  return count ?? 0;
}

export async function createPartnerWithKey(input: { name: string; email: string; ipHash: string; mode: Mode; keyPrefix: string; keyHash: string }): Promise<string> {
  if (!on()) {
    const id = randomUUID();
    mem.partners.push({ id, name: input.name, email: input.email, liveEnabled: false, ipHash: input.ipHash, createdAt: Date.now() });
    mem.keys.push({ id: randomUUID(), partnerId: id, mode: input.mode, hash: input.keyHash, revoked: false });
    return id;
  }
  const { data, error } = await db()
    .from("partners")
    .insert({ name: input.name, contact_email: input.email, signup_ip_hash: input.ipHash })
    .select("id")
    .single<{ id: string }>();
  fail(error);
  const { error: e2 } = await db().from("partner_api_keys").insert({ partner_id: data!.id, mode: input.mode, key_prefix: input.keyPrefix, key_hash: input.keyHash });
  fail(e2);
  return data!.id;
}

// ---------- customers ----------

export async function getCustomerRow(partnerId: string, mode: Mode, ref: string): Promise<CustomerRow | null> {
  if (!on()) return mem.customers.find((c) => c.partner_id === partnerId && c.mode === mode && c.ref === ref) ?? null;
  const { data, error } = await db()
    .from("partner_customers")
    .select("*")
    .eq("partner_id", partnerId)
    .eq("mode", mode)
    .eq("ref", ref)
    .maybeSingle<CustomerRow>();
  fail(error);
  return data;
}

/** null when a customer with that ref already exists. */
export async function insertCustomerRow(
  row: Pick<CustomerRow, "partner_id" | "mode" | "ref" | "owner_key" | "first_name"> & Partial<Pick<CustomerRow, "decoy_balance_cents" | "anomaly_alerts">>,
): Promise<CustomerRow | null> {
  if (!on()) {
    if (mem.customers.some((c) => c.partner_id === row.partner_id && c.mode === row.mode && c.ref === row.ref)) return null;
    const full: CustomerRow = {
      decoy_balance_cents: 1_500_00,
      anomaly_alerts: true,
      duress_active: false,
      duress_started_at: null,
      duress_spent_cents: 0,
      last_anomaly_at: null,
      last_anomaly_codes: [],
      created_at: new Date().toISOString(),
      ...row,
    };
    mem.customers.push(full);
    return { ...full };
  }
  const { data, error } = await db().from("partner_customers").insert(row).select("*").single<CustomerRow>();
  if (error?.code === "23505") return null;
  fail(error);
  return data;
}

/**
 * Updates a customer. `when` adds conditions (compare-and-set): the update
 * only happens if they still hold, otherwise null is returned.
 */
export async function updateCustomerRow(
  partnerId: string,
  mode: Mode,
  ref: string,
  patch: Partial<CustomerRow>,
  when: Partial<Pick<CustomerRow, "duress_active" | "duress_spent_cents">> = {},
): Promise<CustomerRow | null> {
  if (!on()) {
    const c = mem.customers.find((x) => x.partner_id === partnerId && x.mode === mode && x.ref === ref);
    if (!c) return null;
    for (const [k, v] of Object.entries(when)) if (c[k as keyof CustomerRow] !== v) return null;
    Object.assign(c, patch);
    return { ...c };
  }
  let q = db().from("partner_customers").update(patch).eq("partner_id", partnerId).eq("mode", mode).eq("ref", ref);
  for (const [k, v] of Object.entries(when)) q = q.eq(k, v as boolean | number);
  const { data, error } = await q.select("*").maybeSingle<CustomerRow>();
  fail(error);
  return data;
}

export async function deleteCustomerRow(partnerId: string, mode: Mode, ref: string) {
  if (!on()) {
    mem.customers = mem.customers.filter((c) => !(c.partner_id === partnerId && c.mode === mode && c.ref === ref));
    mem.txns = mem.txns.filter((t) => !(t.partner_id === partnerId && t.mode === mode && t.customer_ref === ref));
    return;
  }
  const { error } = await db().from("partner_customers").delete().eq("partner_id", partnerId).eq("mode", mode).eq("ref", ref);
  fail(error);
}

// ---------- transactions ----------

export async function recentTxns(partnerId: string, mode: Mode, ref: string, sinceMs: number): Promise<TxnRow[]> {
  if (!on()) {
    return mem.txns
      .filter((t) => t.partner_id === partnerId && t.mode === mode && t.customer_ref === ref && Date.parse(t.occurred_at) > sinceMs)
      .sort((a, b) => Date.parse(b.occurred_at) - Date.parse(a.occurred_at))
      .slice(0, 200);
  }
  const { data, error } = await db()
    .from("partner_transactions")
    .select("*")
    .eq("partner_id", partnerId)
    .eq("mode", mode)
    .eq("customer_ref", ref)
    .gt("occurred_at", new Date(sinceMs).toISOString())
    .order("occurred_at", { ascending: false })
    .limit(200)
    .returns<TxnRow[]>();
  fail(error);
  return data ?? [];
}

export async function findTxn(partnerId: string, mode: Mode, txnId: string): Promise<TxnRow | null> {
  if (!on()) return mem.txns.find((t) => t.partner_id === partnerId && t.mode === mode && t.txn_id === txnId) ?? null;
  const { data, error } = await db()
    .from("partner_transactions")
    .select("*")
    .eq("partner_id", partnerId)
    .eq("mode", mode)
    .eq("txn_id", txnId)
    .maybeSingle<TxnRow>();
  fail(error);
  return data;
}

/** false when that transaction id was already recorded. */
export async function insertTxn(row: TxnRow): Promise<boolean> {
  if (!on()) {
    if (mem.txns.some((t) => t.partner_id === row.partner_id && t.mode === row.mode && t.txn_id === row.txn_id)) return false;
    mem.txns.push(row);
    if (mem.txns.length > 20_000) mem.txns.splice(0, 5_000);
    return true;
  }
  const { error } = await db().from("partner_transactions").insert(row);
  if (error?.code === "23505") return false;
  fail(error);
  return true;
}

// ---------- idempotency ----------

export async function getSavedRequest(partnerId: string, mode: Mode, key: string): Promise<RequestRow | null> {
  if (!on()) return mem.requests.get(`${partnerId}:${mode}:${key}`) ?? null;
  const { data, error } = await db()
    .from("partner_requests")
    .select("request_hash, status_code, response")
    .eq("partner_id", partnerId)
    .eq("mode", mode)
    .eq("idempotency_key", key)
    .maybeSingle<RequestRow>();
  fail(error);
  return data;
}

export async function saveRequest(partnerId: string, mode: Mode, key: string, row: RequestRow) {
  if (!on()) {
    const k = `${partnerId}:${mode}:${key}`;
    if (!mem.requests.has(k)) mem.requests.set(k, row);
    return;
  }
  const { error } = await db()
    .from("partner_requests")
    .insert({ partner_id: partnerId, mode, idempotency_key: key, request_hash: row.request_hash, status_code: row.status_code, response: row.response });
  if (error && error.code !== "23505") console.error("[partner-api] idempotency save failed:", error.message);
}

/** The partner's name for a guardian page (owner keys of partner customers start with "p_"). */
export async function brandForOwner(ownerKey: string): Promise<string | null> {
  if (!ownerKey.startsWith("p_")) return null;
  if (!on()) {
    const c = mem.customers.find((x) => x.owner_key === ownerKey);
    return c ? (mem.partners.find((p) => p.id === c.partner_id)?.name ?? null) : null;
  }
  const { data } = await db()
    .from("partner_customers")
    .select("partner:partners(name)")
    .eq("owner_key", ownerKey)
    .maybeSingle<{ partner: { name: string } | null }>();
  return data?.partner?.name ?? null;
}

/** A partner customer by owner key (for the check-in sweep). */
export async function customerByOwnerKey(ownerKey: string): Promise<{ customer: CustomerRow; partnerName: string } | null> {
  if (!ownerKey.startsWith("p_")) return null;
  if (!on()) {
    const c = mem.customers.find((x) => x.owner_key === ownerKey);
    const p = c && mem.partners.find((x) => x.id === c.partner_id);
    return c && p ? { customer: { ...c }, partnerName: p.name } : null;
  }
  const { data, error } = await db()
    .from("partner_customers")
    .select("*, partner:partners(name)")
    .eq("owner_key", ownerKey)
    .maybeSingle<CustomerRow & { partner: { name: string } | null }>();
  fail(error);
  if (!data) return null;
  const { partner, ...customer } = data;
  return { customer, partnerName: partner?.name ?? "Your bank" };
}
