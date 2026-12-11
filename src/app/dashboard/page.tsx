"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowDownLeft, ArrowUpRight, ChevronRight, Flame, Globe2, Plus, QrCode, ScanSearch, ShoppingCart, Siren } from "lucide-react";
import { Card } from "@/components/ui";
import { useWallet } from "@/components/wallet/WalletProvider";
import { TopUpDialog } from "@/components/wallet/TopUpDialog";
import { FxEstimator } from "@/components/wallet/FxEstimator";
import { TransactionFeed } from "@/components/wallet/TransactionFeed";
import { InstallCard } from "@/components/app/InstallCard";
import { BudgetWarning } from "@/components/wallet/Budgets";
import { centsToZar } from "@/lib/money";
import { SARB_SDA_YEAR_CENTS } from "@/lib/wallet/rules";

export default function WalletHome() {
  const { data, loading, setCheckoutOpen } = useWallet();
  const [topUp, setTopUp] = useState(false);

  if (loading || !data) return <Skeleton />;
  const { wallet, cards, ledger, fx } = data;
  const c = wallet.counters;
  const sdaPct = Math.min(100, (c.crossBorderYearCents / SARB_SDA_YEAR_CENTS) * 100);
  const activeCards = cards.filter((x) => x.status !== "BURNED").length;

  const actions = [
    { label: "Add ZAR", icon: Plus, onClick: () => setTopUp(true), tint: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
    { label: "Send", icon: ArrowUpRight, href: "/dashboard/send", tint: "bg-indigo-50 text-indigo-700 ring-indigo-200" },
    { label: "Receive", icon: ArrowDownLeft, href: "/dashboard/receive", tint: "bg-sky-50 text-sky-700 ring-sky-200" },
    { label: "Pay in store", icon: QrCode, href: "/dashboard/pay", tint: "bg-lagoon-100 text-lagoon-700 ring-lagoon-300" },
    { label: "Test purchase", icon: ShoppingCart, onClick: () => setCheckoutOpen(true), tint: "bg-rose-50 text-rose-700 ring-rose-200" },
    { label: "Burnable card", icon: Flame, href: "/dashboard/cards?new=single", tint: "bg-amber-50 text-amber-700 ring-amber-200" },
    { label: "Scan a store", icon: ScanSearch, href: "/dashboard/scanner", tint: "bg-violet-50 text-violet-700 ring-violet-200" },
  ];

  return (
    <div className="space-y-5">
      <h1 className="sr-only">Wallet</h1>
      <section className="relative overflow-hidden rounded-3xl weave bg-gradient-to-br from-navy-900 via-navy-800 to-lagoon-700 p-5 text-white shadow-lg sm:p-6">
        <div aria-hidden className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-lagoon-400/25 blur-3xl" />
        <p className="text-sm text-silver-200">Available balance</p>
        <p className="mt-1 whitespace-nowrap text-[clamp(1.75rem,9vw,2.25rem)] font-semibold leading-tight tracking-tight tabular-nums sm:text-5xl">{centsToZar(wallet.balanceZarCents)}</p>
        <p className="mt-1 text-xs text-white/80">ZAR wallet · {activeCards} active card{activeCards === 1 ? "" : "s"}</p>

        <div className="mt-5 grid grid-cols-2 gap-3 [&>*]:min-w-0">
          <div className="rounded-2xl bg-white/5 p-3">
            <p className="text-xs text-white/80">Spent today</p>
            <p className="whitespace-nowrap text-[clamp(0.85rem,4vw,1rem)] font-semibold tabular-nums">{centsToZar(c.dayKey === todayKey() ? c.dayCents : 0)}</p>
          </div>
          <div className="rounded-2xl bg-white/5 p-3">
            <p className="text-xs text-white/80">Spent this month</p>
            <p className="whitespace-nowrap text-[clamp(0.85rem,4vw,1rem)] font-semibold tabular-nums">{centsToZar(c.monthCents)}</p>
          </div>
        </div>

        <div className="mt-3 rounded-2xl bg-white/5 p-3">
          <div className="flex items-start justify-between gap-2 text-xs">
            <span className="flex min-w-0 items-center gap-1.5 text-white/90">
              <Globe2 className="h-3.5 w-3.5" /> SARB cross-border allowance {c.yearKey}
            </span>
            <span className="tabular-nums text-white/80">{sdaPct.toFixed(sdaPct < 1 ? 2 : 0)}%</span>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/10">
            <div className="h-full rounded-full bg-lagoon-400" style={{ width: `${Math.max(sdaPct, 0.8)}%` }} />
          </div>
          <p className="mt-1.5 text-xs tabular-nums text-white/80">
            {centsToZar(c.crossBorderYearCents)} / {centsToZar(SARB_SDA_YEAR_CENTS)} single discretionary allowance
          </p>
        </div>
      </section>

      <div className="grid grid-cols-4 gap-x-1.5 gap-y-3 sm:grid-cols-7">
        {actions.map((a) => {
          const inner = (
            <>
              <span className={`grid h-12 w-12 place-items-center rounded-2xl shadow-sm ring-1 ${a.tint}`}>
                <a.icon className="h-5 w-5" />
              </span>
              <span className="text-center text-[11px] font-medium leading-tight text-slate-700">{a.label}</span>
            </>
          );
          return a.href ? (
            <Link key={a.label} href={a.href} className="flex flex-col items-center gap-1.5">
              {inner}
            </Link>
          ) : (
            <button key={a.label} onClick={a.onClick} className="flex flex-col items-center gap-1.5">
              {inner}
            </button>
          );
        })}
      </div>

      <BudgetWarning />

      {!data.settings.safety?.pinSet && (
        <Link
          href="/dashboard/safety"
          className="flex items-center gap-3 rounded-2xl border border-rose-200 bg-white p-3 shadow-sm transition hover:border-rose-300"
        >
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-rose-100 text-rose-700">
            <Siren className="h-5 w-5" aria-hidden />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-slate-900">Set up your Safety PIN</span>
            <span className="block text-xs text-slate-600">If you&apos;re ever forced to pay, your money is protected and your family is alerted.</span>
          </span>
          <ChevronRight className="h-5 w-5 text-slate-500" aria-hidden />
        </Link>
      )}

      <InstallCard compact />

      <div className="grid min-w-0 gap-5 lg:grid-cols-[1fr_1.2fr] [&>*]:min-w-0">
        <FxEstimator fx={fx} />
        <TransactionFeed ledger={ledger} cards={cards} limit={12} />
      </div>

      <TopUpDialog open={topUp} onOpenChange={setTopUp} />
    </div>
  );
}

function todayKey() {
  return new Date(Date.now() + 2 * 3600_000).toISOString().slice(0, 10);
}

function Skeleton() {
  return (
    <div className="space-y-5">
      <div className="h-64 animate-pulse rounded-3xl bg-slate-200" />
      <div className="h-20 animate-pulse rounded-2xl bg-slate-200" />
      <Card className="h-64 animate-pulse bg-slate-100" />
    </div>
  );
}
