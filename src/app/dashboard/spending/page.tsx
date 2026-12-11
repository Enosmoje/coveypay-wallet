"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowDownRight, ArrowUpRight, Globe2, HeartPulse, Info, ShieldCheck, Table2, Wallet } from "lucide-react";
import { Card, Segmented } from "@/components/ui";
import { useWallet } from "@/components/wallet/WalletProvider";
import { centsToZar } from "@/lib/money";
import { computeInsights, PERIOD_LABEL, type Period, type Slice } from "@/lib/wallet/insights";
import type { LedgerEntry } from "@/lib/wallet/types";
import { cn } from "@/lib/cn";
import { BudgetsCard } from "@/components/wallet/Budgets";

// Validated pair from the fabric palette (dataviz validator: all checks pass on white).
const BLUE = "#4a63b0";
const TURQ = "#1ba1b5";

export default function SpendingPage() {
  const { data, refresh } = useWallet();
  const [ledger, setLedger] = useState<LedgerEntry[] | null>(null);
  const [period, setPeriod] = useState<Period>("month");
  const [table, setTable] = useState(false);

  useEffect(() => {
    fetch("/api/insights", { cache: "no-store" }).then(async (r) => {
      if (r.status === 423) return void refresh(); // shows the lock screen
      const j = await r.json();
      setLedger(j.ledger ?? []);
    });
    // re-load when the wallet changes (new purchase etc.)
  }, [data?.wallet.version, data?.ledger.length, refresh]);

  const ins = useMemo(() => (ledger ? computeInsights(ledger, period) : null), [ledger, period]);

  if (!ins) return <div className="h-64 animate-pulse rounded-3xl bg-white/60" />;

  const change =
    ins.previousSpentCents && ins.previousSpentCents > 0 ? ((ins.spentCents - ins.previousSpentCents) / ins.previousSpentCents) * 100 : null;
  const usedOfAdded = ins.addedCents > 0 ? (ins.spentCents / ins.addedCents) * 100 : null;
  const topCat = ins.byCategory[0];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            <HeartPulse className="h-6 w-6 text-lagoon-600" /> Spending health
          </h1>
          <p className="text-sm text-slate-500">
            Where your money goes, from your card payments.{" "}
            <Link href="/dashboard/statements" className="font-medium text-lagoon-700 underline">
              Monthly statements
            </Link>
          </p>
        </div>
        <div className="w-full sm:w-80">
          <Segmented value={period} onChange={setPeriod} options={(Object.keys(PERIOD_LABEL) as Period[]).map((p) => ({ value: p, label: PERIOD_LABEL[p] }))} />
        </div>
      </div>

      {/* headline tiles */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="Total spent" value={centsToZar(ins.spentCents)} sub={`${ins.purchaseCount} payment${ins.purchaseCount === 1 ? "" : "s"}`}>
          {change !== null && (
            <span className={cn("mt-1 inline-flex items-center gap-0.5 text-xs font-medium", change > 0 ? "text-amber-700" : "text-emerald-700")}>
              {change > 0 ? <ArrowUpRight className="h-3.5 w-3.5" /> : <ArrowDownRight className="h-3.5 w-3.5" />}
              {Math.abs(change).toFixed(0)}% vs previous period
            </span>
          )}
        </Tile>
        <Tile label="Average payment" value={centsToZar(ins.avgCents)} sub="per approved payment" />
        <Tile label="Money added" value={centsToZar(ins.addedCents)} sub={usedOfAdded !== null ? `You spent ${usedOfAdded.toFixed(0)}% of it` : "No top-ups in this period"} />
        <Tile label="FX fees paid" value={centsToZar(ins.fxFeesCents)} sub={`${ins.usdPurchaseCount} US-dollar payment${ins.usdPurchaseCount === 1 ? "" : "s"}`} />
      </div>

      <BudgetsCard />

      {ins.purchaseCount === 0 ? (
        <Card className="p-8 text-center text-sm text-slate-500">No card payments in this period yet. Try a test purchase or pay in store.</Card>
      ) : (
        <>
          <div className="grid gap-5 lg:grid-cols-2">
            <Card className="p-5">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="font-semibold">Spending by category</h2>
                <button onClick={() => setTable((v) => !v)} className="flex items-center gap-1 text-xs font-medium text-lagoon-700" aria-pressed={table}>
                  <Table2 className="h-3.5 w-3.5" /> {table ? "Show chart" : "Show table"}
                </button>
              </div>
              {table ? <SliceTable rows={ins.byCategory} /> : <Bars rows={ins.byCategory} />}
            </Card>

            <Card className="p-5">
              <h2 className="mb-4 font-semibold">Daily spending, last 30 days</h2>
              <Daily days={ins.daily} />
            </Card>
          </div>

          <div className="grid gap-5 lg:grid-cols-3">
            <Card className="p-5">
              <h2 className="mb-3 font-semibold">Online vs in store</h2>
              <Split rows={ins.byChannel} order={["Online", "In store"]} />
            </Card>
            <Card className="p-5">
              <h2 className="mb-3 flex items-center gap-1.5 font-semibold">
                <Globe2 className="h-4 w-4 text-slate-500" /> Rand vs US dollars
              </h2>
              <Split rows={ins.byCurrency} order={["Rand", "US dollars"]} />
              <p className="mt-2 text-xs text-slate-500">Dollar amounts shown in rand, including FX fees.</p>
            </Card>
            <Card className="p-5">
              <h2 className="mb-3 font-semibold">Top places</h2>
              <ol className="space-y-2">
                {ins.byMerchant.map((m, i) => (
                  <li key={m.key} className="flex items-center gap-3 text-sm">
                    <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-mist text-xs font-semibold text-navy-800">{i + 1}</span>
                    <span className="min-w-0 flex-1 truncate">{m.key}</span>
                    <span className="font-medium tabular-nums">{centsToZar(m.cents)}</span>
                  </li>
                ))}
              </ol>
            </Card>
          </div>
        </>
      )}

      {/* health notes: plain facts, no judgement calls */}
      <Card className="space-y-3 p-5">
        <h2 className="flex items-center gap-2 font-semibold">
          <Wallet className="h-4 w-4 text-lagoon-600" /> Health check · {period === "month" ? "this month" : PERIOD_LABEL[period].toLowerCase()}
        </h2>
        <ul className="space-y-2 text-sm text-slate-700">
          {usedOfAdded !== null && (
            <Note tone={usedOfAdded > 100 ? "warn" : "ok"}>
              You spent {centsToZar(ins.spentCents)}, which is {usedOfAdded.toFixed(0)}% of the {centsToZar(ins.addedCents)} you added.
              {usedOfAdded > 100 ? " You're spending more than you're adding." : ""}
            </Note>
          )}
          {topCat && (
            <Note tone={topCat.pct >= 50 ? "warn" : "info"}>
              Your biggest category is <strong>{topCat.key}</strong> at {topCat.pct.toFixed(0)}% of spending ({centsToZar(topCat.cents)}).
            </Note>
          )}
          {ins.fxFeesCents > 0 && (
            <Note tone="info">
              FX fees cost you {centsToZar(ins.fxFeesCents)} on {ins.usdPurchaseCount} dollar payment{ins.usdPurchaseCount === 1 ? "" : "s"}.
            </Note>
          )}
          {ins.blockedByShieldCount > 0 && (
            <Note tone="ok" icon={<ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />}>
              Scam Shield stopped {ins.blockedByShieldCount} payment{ins.blockedByShieldCount === 1 ? "" : "s"} worth {centsToZar(ins.blockedByShieldCents)} at risky stores.
            </Note>
          )}
          {ins.declinedCount > ins.blockedByShieldCount && (
            <Note tone="info">{ins.declinedCount - ins.blockedByShieldCount} other payment{ins.declinedCount - ins.blockedByShieldCount === 1 ? " was" : "s were"} declined (limits, frozen card or declined by you).</Note>
          )}
        </ul>
        <p className="flex items-start gap-1.5 text-[11px] text-slate-400">
          <Info className="mt-px h-3 w-3 shrink-0" />
          {data?.account.mode === "account"
            ? "Based on up to a year of your account history."
            : "Demo wallet: based on the last 30 transactions saved on this device. Create an account for full history."}
        </p>
      </Card>
    </div>
  );
}

function Tile({ label, value, sub, children }: { label: string; value: string; sub: string; children?: React.ReactNode }) {
  return (
    <Card className="p-4">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums text-slate-900 sm:text-2xl">{value}</p>
      <p className="text-xs text-slate-500">{sub}</p>
      {children}
    </Card>
  );
}

function Note({ tone, children, icon }: { tone: "ok" | "warn" | "info"; children: React.ReactNode; icon?: React.ReactNode }) {
  const dot = tone === "ok" ? "bg-emerald-500" : tone === "warn" ? "bg-amber-500" : "bg-slate-300";
  return (
    <li className="flex gap-2">
      {icon ?? <span className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", dot)} aria-hidden />}
      <span>{children}</span>
    </li>
  );
}

/** Horizontal bars, one hue (magnitude, not identity), direct value labels, hover detail. */
function Bars({ rows }: { rows: Slice[] }) {
  const max = Math.max(...rows.map((r) => r.cents), 1);
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.key} className="group" title={`${r.key}: ${centsToZar(r.cents)} · ${r.count} payment${r.count === 1 ? "" : "s"} · ${r.pct.toFixed(1)}%`}>
          <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
            <span className="text-slate-700">{r.key}</span>
            <span className="tabular-nums text-slate-900">
              {centsToZar(r.cents)} <span className="text-xs text-slate-500">{r.pct.toFixed(0)}%</span>
            </span>
          </div>
          <div className="h-2.5 rounded-r bg-transparent">
            <div className="h-full rounded-r transition-opacity group-hover:opacity-80" style={{ width: `${Math.max(1.5, (r.cents / max) * 100)}%`, background: BLUE }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

function SliceTable({ rows }: { rows: Slice[] }) {
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="text-left text-xs text-slate-500">
          <th className="pb-2 font-medium">Category</th>
          <th className="pb-2 text-right font-medium">Payments</th>
          <th className="pb-2 text-right font-medium">Amount</th>
          <th className="pb-2 text-right font-medium">Share</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {rows.map((r) => (
          <tr key={r.key}>
            <td className="py-1.5">{r.key}</td>
            <td className="py-1.5 text-right tabular-nums">{r.count}</td>
            <td className="py-1.5 text-right tabular-nums">{centsToZar(r.cents)}</td>
            <td className="py-1.5 text-right tabular-nums">{r.pct.toFixed(1)}%</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** 30 thin columns anchored to the baseline; hover shows the day's total. */
function Daily({ days }: { days: { day: string; cents: number; count: number }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(...days.map((d) => d.cents), 1);
  const fmt = (k: string) => new Date(`${k}T12:00:00Z`).toLocaleDateString("en-ZA", { day: "numeric", month: "short" });
  const shown = hover !== null ? days[hover] : null;
  const total = days.reduce((s, d) => s + d.cents, 0);
  return (
    <div>
      <p className="mb-2 h-5 text-sm text-slate-600" aria-live="polite">
        {shown ? (
          <>
            <strong className="text-slate-900">{fmt(shown.day)}</strong>: {centsToZar(shown.cents)} · {shown.count} payment{shown.count === 1 ? "" : "s"}
          </>
        ) : (
          <>Total {centsToZar(total)} · hover or tap a day</>
        )}
      </p>
      <div className="relative flex h-36 items-end gap-[2px] border-b border-slate-200" onMouseLeave={() => setHover(null)}>
        {days.map((d, i) => (
          <button
            key={d.day}
            type="button"
            aria-label={`${fmt(d.day)}: ${centsToZar(d.cents)}`}
            onMouseEnter={() => setHover(i)}
            onFocus={() => setHover(i)}
            onClick={() => setHover(i)}
            className="flex h-full flex-1 items-end"
          >
            <span
              className="block w-full rounded-t-[3px]"
              style={{
                height: d.cents > 0 ? `${Math.max(3, (d.cents / max) * 100)}%` : "0%",
                background: BLUE,
                opacity: hover === null || hover === i ? 1 : 0.45,
              }}
            />
          </button>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-slate-400">
        <span>{fmt(days[0].day)}</span>
        <span>Today</span>
      </div>
    </div>
  );
}

/** Two-part split bar: 2px gap between parts, legend with values (identity never by colour alone). */
function Split({ rows, order }: { rows: Slice[]; order: [string, string] }) {
  const get = (k: string) => rows.find((r) => r.key === k) ?? { key: k, cents: 0, count: 0, pct: 0 };
  const parts = order.map(get);
  const colors = [BLUE, TURQ];
  return (
    <div className="space-y-3">
      <div className="flex h-3 gap-[2px] overflow-hidden rounded">
        {parts.map((p, i) =>
          p.pct > 0 ? <div key={p.key} style={{ width: `${p.pct}%`, background: colors[i] }} title={`${p.key}: ${p.pct.toFixed(0)}%`} /> : null,
        )}
      </div>
      <ul className="space-y-1.5 text-sm">
        {parts.map((p, i) => (
          <li key={p.key} className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: colors[i] }} aria-hidden />
            <span className="min-w-0 flex-1 truncate text-slate-700">{p.key}</span>
            <span className="shrink-0 whitespace-nowrap tabular-nums text-slate-900">{centsToZar(p.cents)}</span>
            <span className="w-10 shrink-0 text-right text-xs tabular-nums text-slate-500">{p.pct.toFixed(0)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
