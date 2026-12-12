"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Landmark, PlayCircle, ShieldAlert, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui";
import { centsToZar } from "@/lib/money";

type Account = {
  accountId: string;
  accountNumber?: string;
  accountName?: string;
  productName?: string;
  balance: { currentBalance: number; availableBalance: number; currency: string } | null;
};
type Row = { date: string; description: string; kind: string; direction: "DEBIT" | "CREDIT"; amountCents: number; balanceAfterCents: number | null; flags: { code: string; text: string }[]; test?: boolean };
type Replay = { ms: number; count: number; rows: Row[]; flagged: number; debits: number; from: string | null; to: string | null; testRows: number };

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const rands = (n: number) => centsToZar(Math.round(n * 100));

export function InvestecSandbox({ configured, sandbox, base }: { configured: boolean; sandbox: boolean; base: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [ms, setMs] = useState<number | null>(null);
  const [replays, setReplays] = useState<Record<string, Replay>>({});
  const [onlyFlagged, setOnlyFlagged] = useState(false);
  const [testPayments, setTestPayments] = useState(false);

  async function post(body: Record<string, unknown>) {
    const r = await fetch("/api/admin/investec", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (r.status === 423) {
      router.refresh();
      throw new Error("Verify it's you again to continue.");
    }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error ?? "Something went wrong.");
    return j;
  }

  async function connect() {
    setBusy("connect");
    setErr(null);
    try {
      const j = await post({ action: "accounts" });
      setAccounts(j.accounts);
      setMs(j.ms);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function run(accountId: string) {
    setBusy(accountId);
    setErr(null);
    try {
      const j = (await post({ action: "replay", accountId, testPayments })) as Replay;
      setReplays((r) => ({ ...r, [accountId]: j }));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold text-slate-900">
          <Landmark className="h-6 w-6 text-lagoon-600" aria-hidden /> Investec {sandbox ? "sandbox" : "connection"}
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Reads accounts and transaction history from Investec&apos;s Private Bank API and replays them through CoveyPay&apos;s unusual-spending checks. Read-only:
          nothing is stored and nobody is alerted.
        </p>
        <p className="mt-1 break-all text-xs text-slate-500">{base}</p>
      </div>

      {!configured ? (
        <p className="flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-950">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>Investec isn&apos;t connected: INVESTEC_CLIENT_ID, INVESTEC_CLIENT_SECRET and INVESTEC_API_KEY are missing on the server.</span>
        </p>
      ) : (
        <Button onClick={() => void connect()} loading={busy === "connect"} disabled={!!busy}>
          <PlayCircle className="h-4 w-4" aria-hidden /> {accounts ? "Refresh accounts" : `Connect to Investec${sandbox ? " sandbox" : ""}`}
        </Button>
      )}

      {err && (
        <p role="alert" className="flex items-start gap-2 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> {err}
        </p>
      )}

      {accounts && (
        <section aria-labelledby="acc-h" className="space-y-3">
          <h2 id="acc-h" className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-slate-500">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden /> Connected · {accounts.length} account{accounts.length === 1 ? "" : "s"}
            {ms !== null && <span className="font-normal normal-case">in {ms} ms</span>}
          </h2>
          {accounts.map((a) => {
            const rp = replays[a.accountId];
            const rows = rp ? (onlyFlagged ? rp.rows.filter((r) => r.flags.length) : rp.rows) : [];
            return (
              <article key={a.accountId} className="rounded-2xl border border-mist-deep bg-white p-4 shadow-sm" aria-label={a.accountName ?? a.accountNumber ?? "Account"}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900">{a.accountName ?? "Account"}</p>
                    <p className="text-xs text-slate-500">
                      {a.productName ?? ""} {a.accountNumber ? `· ${a.accountNumber}` : ""}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="whitespace-nowrap text-lg font-semibold text-slate-900">{a.balance ? rands(a.balance.currentBalance) : "—"}</p>
                    {a.balance && <p className="text-xs text-slate-500">Available {rands(a.balance.availableBalance)}</p>}
                  </div>
                </div>
                <label className="mt-3 flex items-start gap-2 text-sm text-slate-700">
                  <input type="checkbox" checked={testPayments} onChange={(e) => setTestPayments(e.target.checked)} className="mt-0.5 h-4 w-4" />
                  <span>
                    Add test payments
                    <span className="block text-xs text-slate-500">Adds up to 3 made-up payments after the real history (one far above normal, then a day that empties most of the account) to show what a flag looks like. Not sent to Investec.</span>
                  </span>
                </label>
                <Button size="sm" variant="outline" className="mt-3" onClick={() => void run(a.accountId)} loading={busy === a.accountId} disabled={!!busy}>
                  <ShieldAlert className="h-4 w-4" aria-hidden /> {rp ? "Run again" : "Run CoveyPay spending checks"}
                </Button>

                {rp && (
                  <div className="mt-4 space-y-2">
                    <p className="text-sm text-slate-700" role="status">
                      {plural(rp.count, "transaction")}{rp.from ? ` from ${rp.from} to ${rp.to}` : ""} · {plural(rp.debits, "payment")} checked ·{" "}
                      <b className={rp.flagged ? "text-rose-700" : "text-emerald-700"}>{rp.flagged} flagged</b> · {rp.ms} ms
                      {rp.testRows > 0 && <span className="block text-xs text-amber-800">Includes {plural(rp.testRows, "test payment")} made up by CoveyPay (marked Test).</span>}
                    </p>
                    <label className="flex items-center gap-2 text-sm text-slate-700">
                      <input type="checkbox" checked={onlyFlagged} onChange={(e) => setOnlyFlagged(e.target.checked)} className="h-4 w-4" /> Show only flagged
                    </label>
                    <ul className="space-y-2 sm:hidden" aria-label="Replayed transactions">
                      {rows.map((r, i) => (
                        <li key={`m-${r.date}-${i}`} className={`rounded-xl border border-mist-deep p-3 ${r.flags.length ? "bg-rose-50" : ""}`}>
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="break-words text-sm text-slate-900">{r.description}{r.test && <span className="ml-1 inline-block rounded bg-amber-100 px-1.5 py-0.5 align-middle text-[10px] font-semibold uppercase text-amber-900">Test</span>}</p>
                              <p className="text-xs text-slate-500">
                                {r.date}
                                {r.kind ? ` · ${r.kind}` : ""}
                              </p>
                            </div>
                            <p className={`whitespace-nowrap text-sm font-medium ${r.direction === "CREDIT" ? "text-emerald-700" : "text-slate-900"}`}>
                              {r.direction === "CREDIT" ? "+" : "−"}
                              {centsToZar(r.amountCents)}
                            </p>
                          </div>
                          {r.flags.map((f) => (
                            <p key={f.code} className="mt-1 text-xs text-rose-800">
                              <b>{f.code}</b> {f.text}
                            </p>
                          ))}
                        </li>
                      ))}
                      {rows.length === 0 && <li className="py-4 text-center text-sm text-slate-500">Nothing to show.</li>}
                    </ul>
                    <div className="hidden max-h-[28rem] min-w-0 overflow-auto rounded-xl border border-mist-deep sm:block" tabIndex={0} role="region" aria-label="Replayed transactions table">
                      <table className="w-full min-w-[560px] text-left text-sm">
                        <thead className="sticky top-0 bg-slate-50 text-xs uppercase text-slate-500">
                          <tr>
                            <th scope="col" className="px-3 py-2">Date</th>
                            <th scope="col" className="px-3 py-2">Description</th>
                            <th scope="col" className="px-3 py-2 text-right">Amount</th>
                            <th scope="col" className="px-3 py-2">CoveyPay</th>
                          </tr>
                        </thead>
                        <tbody>
                          {rows.map((r, i) => (
                            <tr key={`${r.date}-${i}`} className={`border-t border-mist-deep align-top ${r.flags.length ? "bg-rose-50/60" : ""}`}>
                              <td className="whitespace-nowrap px-3 py-2 text-slate-600">{r.date}</td>
                              <td className="px-3 py-2">
                                <span className="text-slate-900">{r.description}</span>
                                {r.test && <span className="ml-1 inline-block rounded bg-amber-100 px-1.5 py-0.5 align-middle text-[10px] font-semibold uppercase text-amber-900">Test</span>}
                                {r.kind && <span className="block text-xs text-slate-500">{r.kind}</span>}
                              </td>
                              <td className={`whitespace-nowrap px-3 py-2 text-right font-medium ${r.direction === "CREDIT" ? "text-emerald-700" : "text-slate-900"}`}>
                                {r.direction === "CREDIT" ? "+" : "−"}
                                {centsToZar(r.amountCents)}
                              </td>
                              <td className="px-3 py-2">
                                {r.flags.length ? (
                                  r.flags.map((f) => (
                                    <span key={f.code} className="block text-xs text-rose-800">
                                      <b>{f.code}</b> {f.text}
                                    </span>
                                  ))
                                ) : (
                                  <span className="text-xs text-slate-400">{r.direction === "DEBIT" ? "OK" : ""}</span>
                                )}
                              </td>
                            </tr>
                          ))}
                          {rows.length === 0 && (
                            <tr>
                              <td colSpan={4} className="px-3 py-6 text-center text-slate-500">
                                Nothing to show.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                    <p className="text-xs text-slate-500">
                      Investec&apos;s history has dates but no times, so late-night and rapid-fire checks run on live card payments (card code), not here.
                    </p>
                  </div>
                )}
              </article>
            );
          })}
        </section>
      )}
    </div>
  );
}
