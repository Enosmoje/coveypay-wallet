"use client";

import { useEffect, useState } from "react";
import { FileSpreadsheet, FileText, Info, ReceiptText } from "lucide-react";
import { Card } from "@/components/ui";
import { useWallet } from "@/components/wallet/WalletProvider";
import { centsToUsd, centsToZar } from "@/lib/money";
import type { Statement } from "@/lib/wallet/statement";
import { categoryStyle } from "@/lib/categoryStyle";
import { cn } from "@/lib/cn";

type Resp = { statement: Statement; months: string[]; holder: string };

const monthLabel = (m: string) => {
  const [y, mo] = m.split("-").map(Number);
  return new Date(Date.UTC(y, mo - 1, 15)).toLocaleDateString("en-ZA", { month: "long", year: "numeric", timeZone: "UTC" });
};
const day = (t: number) => new Date(t).toLocaleDateString("en-ZA", { day: "numeric", month: "short" });

export default function StatementsPage() {
  const { data, refresh } = useWallet();
  const [month, setMonth] = useState<string | null>(null);
  const [res, setRes] = useState<Resp | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const q = month ? `?month=${month}` : "";
    fetch(`/api/statement${q}`, { cache: "no-store" }).then(async (r) => {
      if (r.status === 423) return void refresh();
      const j = await r.json();
      if (!r.ok) return setErr(j.error);
      setRes(j);
      if (!month) setMonth(j.statement.month);
    });
  }, [month, refresh, data?.ledger.length]);

  if (err) return <Card className="p-6 text-sm text-rose-700">{err}</Card>;
  if (!res || !month) return <div className="h-64 animate-pulse rounded-3xl bg-white/60" />;
  const s = res.statement;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            <ReceiptText className="h-6 w-6 text-indigo-600" /> Statements
          </h1>
          <p className="text-sm text-slate-500">Your monthly account statement, to keep or share with a bank.</p>
        </div>
        <div>
          <label htmlFor="stmt-month" className="mb-1 block text-xs font-medium text-slate-600">
            Month
          </label>
          <select
            id="stmt-month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="h-11 rounded-xl border border-slate-300 bg-white px-3 text-base sm:text-sm"
          >
            {res.months.map((m) => (
              <option key={m} value={m}>
                {monthLabel(m)}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <a
          href={`/api/statement?month=${s.month}&format=pdf`}
          download
          className="flex h-12 items-center justify-center gap-2 rounded-xl bg-navy-800 font-medium text-white hover:bg-navy-700"
        >
          <FileText className="h-5 w-5" /> Download PDF
        </a>
        <a
          href={`/api/statement?month=${s.month}&format=csv`}
          download
          className="flex h-12 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white font-medium text-slate-800 hover:bg-slate-50"
        >
          <FileSpreadsheet className="h-5 w-5 text-emerald-700" /> Download CSV
        </a>
      </div>

      <Card className="p-5">
        <h2 className="text-lg font-semibold">{s.label}</h2>
        <p className="text-sm text-slate-500">{res.holder}</p>
        <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            ["Opening balance", centsToZar(s.openingCents), ""],
            ["Money in", centsToZar(s.moneyInCents), "text-emerald-700"],
            ["Money out", centsToZar(s.moneyOutCents), ""],
            ["Closing balance", centsToZar(s.closingCents), "text-navy-800"],
          ].map(([k, v, c]) => (
            <div key={k} className="rounded-xl bg-mist p-3">
              <dt className="text-xs text-slate-500">{k}</dt>
              <dd className={cn("text-lg font-semibold tabular-nums", c)}>{v}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-xs text-slate-500">
          {s.rows.length} transaction{s.rows.length === 1 ? "" : "s"} · FX fees {centsToZar(s.fxFeesCents)} · {s.declinedCount} declined payment
          {s.declinedCount === 1 ? "" : "s"} (no money moved, not listed)
        </p>
        {s.partial && (
          <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-amber-50 p-2 text-xs text-amber-900">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" /> The demo wallet only keeps its latest transactions, so this statement may be incomplete. Accounts keep full history.
          </p>
        )}
      </Card>

      <Card className="overflow-hidden">
        {s.rows.length === 0 ? (
          <p className="p-6 text-center text-sm text-slate-500">No transactions in {s.label}.</p>
        ) : (
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={`Transactions table for ${s.label}`}>
            <table className="w-full min-w-[560px] text-sm">
              <caption className="sr-only">
                Transactions for {s.label}, oldest first, with the balance after each one
              </caption>
              <thead className="bg-mist text-left text-xs text-slate-600">
                <tr>
                  <th scope="col" className="px-4 py-2 font-medium">Date</th>
                  <th scope="col" className="px-2 py-2 font-medium">Description</th>
                  <th scope="col" className="px-2 py-2 font-medium">Type</th>
                  <th scope="col" className="px-2 py-2 text-right font-medium">Amount</th>
                  <th scope="col" className="px-4 py-2 text-right font-medium">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                <tr className="text-slate-500">
                  <td className="px-4 py-2">{day(s.from)}</td>
                  <td className="px-2 py-2" colSpan={3}>
                    Opening balance
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">{centsToZar(s.openingCents)}</td>
                </tr>
                {s.rows.map((r) => {
                  const st = categoryStyle(r.channel === "Top-up" ? "Top-up" : r.category);
                  return (
                    <tr key={r.id}>
                      <td className="whitespace-nowrap px-4 py-2 text-slate-600">{day(r.date)}</td>
                      <td className="px-2 py-2">
                        <span className="flex items-center gap-2">
                          <span className={cn("grid h-7 w-7 shrink-0 place-items-center rounded-full", st.bg, st.fg)}>
                            <st.icon className="h-3.5 w-3.5" />
                          </span>
                          <span>
                            <span className="block font-medium text-slate-900">{r.description}</span>
                            {r.originalCurrency === "USD" && (
                              <span className="block text-xs text-slate-500">
                                {centsToUsd(r.originalAmountCents)} at R{Number(r.fxRate).toFixed(2)}/$ incl. {centsToZar(r.fxFeeCents)} fee
                              </span>
                            )}
                          </span>
                        </span>
                      </td>
                      <td className="px-2 py-2 text-xs text-slate-600">
                        {r.channel}
                        {r.card ? ` · ${r.card}` : ""}
                      </td>
                      <td className={cn("whitespace-nowrap px-2 py-2 text-right font-semibold tabular-nums", r.amountCents > 0 ? "text-emerald-700" : "text-slate-900")}>
                        {r.amountCents > 0 ? "+" : ""}
                        {centsToZar(r.amountCents)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2 text-right tabular-nums text-slate-700">{centsToZar(r.balanceCents)}</td>
                    </tr>
                  );
                })}
                <tr className="bg-mist/60 font-semibold">
                  <td className="px-4 py-2" />
                  <td className="px-2 py-2" colSpan={3}>
                    Closing balance
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">{centsToZar(s.closingCents)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
