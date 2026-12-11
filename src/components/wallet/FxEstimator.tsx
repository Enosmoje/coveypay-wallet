"use client";

import { useState } from "react";
import { ArrowRightLeft, Info } from "lucide-react";
import { Card, Input, Label } from "@/components/ui";
import { centsToUsd, centsToZar, parseToCents } from "@/lib/money";
import { FX_FEE_BPS, quoteUsd } from "@/lib/wallet/rules";
import type { FxQuote } from "@/lib/wallet/types";

export function FxEstimator({ fx }: { fx: FxQuote | undefined }) {
  const [usd, setUsd] = useState("49.99");
  const cents = parseToCents(usd);
  const q = fx && cents !== null ? quoteUsd(cents, fx.rateMicro) : null;

  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex min-w-0 items-center gap-2 font-semibold">
          <ArrowRightLeft className="h-4 w-4 text-emerald-600" /> USD → ZAR estimator
        </h2>
        {fx && (
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
            R{Number(fx.rate).toFixed(2)}/$ · {fx.source === "fallback" ? "offline estimate" : "live"}
          </span>
        )}
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-2 sm:items-end [&>*]:min-w-0">
        <div>
          <Label htmlFor="fx-usd">Price in USD</Label>
          <div className="relative">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500">$</span>
            <Input id="fx-usd" inputMode="decimal" value={usd} onChange={(e) => setUsd(e.target.value)} className="pl-7 text-lg font-semibold" />
          </div>
        </div>
        <div className="rounded-xl bg-navy-800 p-3 text-white">
          <p className="text-xs text-white/85">You&apos;ll pay</p>
          <p className="whitespace-nowrap text-2xl font-semibold tabular-nums">{q ? centsToZar(q.totalZarCents) : "-"}</p>
        </div>
      </div>

      {q && cents !== null && (
        <dl className="mt-4 space-y-1.5 text-sm">
          <div className="flex justify-between gap-3 text-slate-600">
            <dt>{centsToUsd(cents)} × R{fx!.rate}</dt>
            <dd className="shrink-0 tabular-nums">{centsToZar(q.baseZarCents)}</dd>
          </div>
          <div className="flex justify-between gap-3 text-slate-600">
            <dt>FX fee ({(FX_FEE_BPS / 100).toFixed(1)}%)</dt>
            <dd className="shrink-0 tabular-nums">{centsToZar(q.feeZarCents)}</dd>
          </div>
          <div className="flex justify-between gap-3 border-t border-slate-100 pt-1.5 font-semibold">
            <dt>Total from your ZAR balance</dt>
            <dd className="shrink-0 tabular-nums">{centsToZar(q.totalZarCents)}</dd>
          </div>
        </dl>
      )}
      {cents === null && usd && <p className="mt-2 text-xs text-rose-600">Enter a price like 49.99</p>}

      <p className="mt-3 flex items-start gap-1.5 text-[11px] text-slate-400">
        <Info className="mt-px h-3 w-3 shrink-0" />
        {fx?.source === "fallback" ? (
          "Live rate unavailable; showing an estimate."
        ) : (
          <span>
            <a href="https://www.exchangerate-api.com" target="_blank" rel="noreferrer" className="underline">
              Rates by Exchange Rate API
            </a>
            , updated daily. Final rate is locked at checkout.
          </span>
        )}
      </p>
    </Card>
  );
}
