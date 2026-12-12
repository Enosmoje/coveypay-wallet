import "server-only";

/**
 * Investec Private Bank API (South Africa), read-only: accounts, balances,
 * transactions. Talks to the sandbox unless INVESTEC_BASE_URL says otherwise.
 *
 *   INVESTEC_CLIENT_ID, INVESTEC_CLIENT_SECRET, INVESTEC_API_KEY
 *   INVESTEC_BASE_URL  default https://openapisandbox.investec.com
 *
 * Auth: client id + secret as Basic auth, API key in x-api-key, form body
 * grant_type=client_credentials → a bearer token valid for about 30 minutes.
 */

export class InvestecError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export type InvestecAccount = {
  accountId: string;
  accountNumber?: string;
  accountName?: string;
  referenceName?: string;
  productName?: string;
};

export type InvestecBalance = { accountId: string; currentBalance: number; availableBalance: number; currency: string };

export type InvestecTransaction = {
  accountId: string;
  type: "DEBIT" | "CREDIT" | string;
  transactionType?: string | null;
  status?: string;
  description?: string;
  cardNumber?: string | null;
  postedOrder?: number;
  postingDate?: string;
  valueDate?: string;
  actionDate?: string;
  transactionDate?: string;
  amount: number;
  runningBalance?: number;
  uuid?: string;
};

export const investecBase = () => (process.env.INVESTEC_BASE_URL || "https://openapisandbox.investec.com").replace(/\/+$/, "");
export const investecIsSandbox = () => investecBase().includes("sandbox");
export const investecConfigured = () => !!(process.env.INVESTEC_CLIENT_ID && process.env.INVESTEC_CLIENT_SECRET && process.env.INVESTEC_API_KEY);

const cache: { token?: string; until?: number; base?: string } = ((globalThis as { __cpInvestec?: object }).__cpInvestec ??= {});

async function token(): Promise<string> {
  if (!investecConfigured()) throw new InvestecError(503, "Investec isn't connected: INVESTEC_CLIENT_ID, INVESTEC_CLIENT_SECRET and INVESTEC_API_KEY are missing.");
  const base = investecBase();
  if (cache.token && cache.base === base && (cache.until ?? 0) > Date.now() + 60_000) return cache.token;
  const basic = Buffer.from(`${process.env.INVESTEC_CLIENT_ID}:${process.env.INVESTEC_CLIENT_SECRET}`).toString("base64");
  const r = await fetch(`${base}/identity/v2/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${basic}`,
      "x-api-key": process.env.INVESTEC_API_KEY!,
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: new URLSearchParams({ grant_type: "client_credentials" }).toString(),
    signal: AbortSignal.timeout(10_000),
    cache: "no-store",
  });
  const j = (await r.json().catch(() => ({}))) as { access_token?: string; expires_in?: string | number; error_description?: string };
  if (!r.ok || !j.access_token) throw new InvestecError(502, `Investec sign-in failed (${r.status}${j.error_description ? `: ${j.error_description}` : ""}).`);
  cache.token = j.access_token;
  cache.base = base;
  cache.until = Date.now() + (Number(j.expires_in) || 1799) * 1000;
  return j.access_token;
}

async function get<T>(path: string): Promise<T> {
  const call = async (t: string) =>
    fetch(`${investecBase()}${path}`, {
      headers: { Authorization: `Bearer ${t}`, Accept: "application/json" },
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
  let r = await call(await token());
  if (r.status === 401) {
    cache.token = undefined; // expired early: sign in again once
    r = await call(await token());
  }
  if (!r.ok) throw new InvestecError(502, `Investec said ${r.status} for ${path.split("?")[0]}.`);
  const j = (await r.json()) as { data?: T };
  if (!j.data) throw new InvestecError(502, "Investec sent an unexpected reply.");
  return j.data;
}

export async function listAccounts(): Promise<InvestecAccount[]> {
  return (await get<{ accounts: InvestecAccount[] }>("/za/pb/v1/accounts")).accounts ?? [];
}

const okId = (id: string) => {
  if (!/^[A-Za-z0-9-]{1,64}$/.test(id)) throw new InvestecError(400, "That isn't a valid Investec account id.");
  return id;
};

export async function getBalance(accountId: string): Promise<InvestecBalance> {
  return get<InvestecBalance>(`/za/pb/v1/accounts/${okId(accountId)}/balance`);
}

/** fromDate / toDate as YYYY-MM-DD; leave out for Investec's default range. */
export async function getTransactions(accountId: string, range: { fromDate?: string; toDate?: string } = {}): Promise<InvestecTransaction[]> {
  const q = new URLSearchParams();
  if (range.fromDate) q.set("fromDate", range.fromDate);
  if (range.toDate) q.set("toDate", range.toDate);
  const qs = q.toString();
  return (await get<{ transactions: InvestecTransaction[] }>(`/za/pb/v1/accounts/${okId(accountId)}/transactions${qs ? `?${qs}` : ""}`)).transactions ?? [];
}
