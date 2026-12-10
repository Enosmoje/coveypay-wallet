"use client";

import { Flame, Globe2, ShieldAlert, Store, XCircle } from "lucide-react";
import { categoryStyle } from "@/lib/categoryStyle";
import Link from "next/link";
import { Badge, Card } from "@/components/ui";
import { centsToUsd, centsToZar } from "@/lib/money";
import type { LedgerEntry, PublicCard } from "@/lib/wallet/types";
import { cn } from "@/lib/cn";

function when(t: number) {
  const d = new Date(t);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  return sameDay
    ? d.toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString("en-ZA", { day: "numeric", month: "short" });
}

export function TransactionFeed({ ledger, cards, limit }: { ledger: LedgerEntry[]; cards: PublicCard[]; limit?: number }) {
  const rows = limit ? ledger.slice(0, limit) : ledger;
  const cardName = (id: string | null) => {
    const c = cards.find((x) => x.id === id);
    return c ? `${c.label} ••${c.panLast4}` : id ? "Removed card" : null;
  };

  return (
    <Card className="divide-y divide-slate-100">
      <div className="flex items-center justify-between px-5 py-4">
        <h2 className="font-semibold">Transactions</h2>
        <Link href="/dashboard/statements" className="text-xs font-medium text-lagoon-700 underline">
          Statements
        </Link>
      </div>
      {rows.length === 0 && <p className="px-5 py-8 text-center text-sm text-slate-500">No transactions yet.</p>}
      {rows.map((e) => {
        const isDeposit = e.type === "DEPOSIT";
        const declined = e.status === "DECLINED";
        const usd = e.originalCurrency === "USD";
        const inStore = e.channel === "IN_STORE";
        const style = categoryStyle(isDeposit ? "Top-up" : e.category);
        const Icon = declined ? XCircle : style.icon;
        return (
          <div key={e.id} className="flex gap-3 px-5 py-3.5">
            <span
              className={cn(
                "mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-full",
                declined ? "bg-rose-50 text-rose-700" : `${style.bg} ${style.fg}`,
              )}
            >
              <Icon className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-2">
                <p className="truncate font-medium text-slate-900">{e.merchantName}</p>
                <p
                  className={cn(
                    "shrink-0 font-semibold tabular-nums",
                    isDeposit ? "text-emerald-700" : declined ? "text-slate-400 line-through" : "text-slate-900",
                  )}
                >
                  {isDeposit ? "+" : "-"}
                  {centsToZar(e.zarAmountCents)}
                </p>
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                <span>{when(e.createdAt)}</span>
                <span>·</span>
                <span>{e.category}</span>
                {usd && (
                  <>
                    <span>·</span>
                    <span className="inline-flex items-center gap-0.5">
                      <Globe2 className="h-3 w-3" /> USD
                    </span>
                  </>
                )}
                {inStore && (
                  <>
                    <span>·</span>
                    <span className="inline-flex items-center gap-0.5">
                      <Store className="h-3 w-3" /> In store
                    </span>
                  </>
                )}
                {cardName(e.cardId) && (
                  <>
                    <span>·</span>
                    <span>{cardName(e.cardId)}</span>
                  </>
                )}
              </div>
              {usd && (
                <p className="mt-1 font-mono text-[11px] text-slate-500">
                  -{centsToUsd(e.originalAmountCents)} USD → -{centsToZar(e.zarAmountCents)} ZAR @ R{Number(e.fxRate).toFixed(2)}/$
                  {e.fxFeeZarCents > 0 && ` (incl. ${centsToZar(e.fxFeeZarCents)} fee)`}
                </p>
              )}
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {isDeposit ? (
                  <Badge tone="emerald">DEPOSIT</Badge>
                ) : declined ? (
                  <Badge tone="rose">DECLINED</Badge>
                ) : (
                  <Badge tone="emerald">APPROVED</Badge>
                )}
                {e.cardBurned && (
                  <Badge tone="amber">
                    <Flame className="h-3 w-3" /> BURNED
                  </Badge>
                )}
                {e.scamVerdict && e.scamVerdict !== "SAFE" && (
                  <Badge tone={e.scamVerdict === "DANGER" ? "rose" : "amber"}>
                    <ShieldAlert className="h-3 w-3" /> {e.scamVerdict}
                  </Badge>
                )}
              </div>
              {declined && e.declineReason && <p className="mt-1 text-xs text-rose-600">{e.declineReason}</p>}
            </div>
          </div>
        );
      })}
    </Card>
  );
}
