"use client";

import { useState } from "react";
import { Building2, CheckCircle2, Landmark, Zap } from "lucide-react";
import { Button, Dialog, DialogContent, Input, Label } from "@/components/ui";
import { useWallet } from "./WalletProvider";
import { centsToZar, parseToCents } from "@/lib/money";
import { TOPUP_MAX_CENTS, TOPUP_MIN_CENTS } from "@/lib/wallet/rules";
import type { DepositMethod } from "@/lib/wallet/types";
import { cn } from "@/lib/cn";

const METHODS: { id: DepositMethod; name: string; desc: string; eta: string; icon: typeof Zap }[] = [
  { id: "PAYSHAP", name: "PayShap", desc: "Pay with your phone number or ShapID", eta: "Instant", icon: Zap },
  { id: "INSTANT_EFT", name: "Instant EFT", desc: "Ozow / Payfast-style bank login", eta: "Instant", icon: Landmark },
  { id: "BANK_TRANSFER", name: "Bank transfer", desc: "Normal EFT with your reference", eta: "Simulated as instant", icon: Building2 },
];

const QUICK = [500_00, 1_000_00, 5_000_00, 10_000_00, 50_000_00, 100_000_00];

export function TopUpDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const { act, toast } = useWallet();
  const [method, setMethod] = useState<DepositMethod>("PAYSHAP");
  const [amount, setAmount] = useState("500");
  const [stage, setStage] = useState<"form" | "processing" | "done">("form");
  const [error, setError] = useState<string | null>(null);
  const cents = parseToCents(amount);
  const valid = cents !== null && cents >= TOPUP_MIN_CENTS && cents <= TOPUP_MAX_CENTS;

  async function submit() {
    if (!valid) return;
    setError(null);
    setStage("processing");
    await new Promise((r) => setTimeout(r, method === "BANK_TRANSFER" ? 1400 : 900)); // feel like a bank round-trip
    try {
      await act("topup", { method, amountCents: cents });
      setStage("done");
      toast(`${centsToZar(cents!)} added to your wallet`);
    } catch (e) {
      setError((e as Error).message);
      setStage("form");
    }
  }

  const close = (v: boolean) => {
    onOpenChange(v);
    if (!v) setTimeout(() => setStage("form"), 300);
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent title="Add ZAR" description="Simulated top-up. No real money moves.">
        {stage === "done" ? (
          <div className="space-y-4 py-4 text-center">
            <CheckCircle2 className="mx-auto h-14 w-14 text-emerald-500" />
            <p className="text-lg font-semibold">{centsToZar(cents ?? 0)} added</p>
            <p className="text-sm text-slate-500">Recorded as a DEPOSIT in your ledger.</p>
            <Button className="w-full" onClick={() => close(false)}>
              Done
            </Button>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="space-y-2">
              {METHODS.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMethod(m.id)}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-xl border p-3 text-left transition",
                    method === m.id ? "border-emerald-500 bg-emerald-50/60 ring-1 ring-emerald-500" : "border-slate-200 hover:bg-slate-50",
                  )}
                >
                  <span className={cn("grid h-10 w-10 place-items-center rounded-lg", method === m.id ? "bg-emerald-600 text-white" : "bg-slate-100 text-slate-600")}>
                    <m.icon className="h-5 w-5" />
                  </span>
                  <span className="flex-1">
                    <span className="block text-sm font-semibold text-slate-900">{m.name}</span>
                    <span className="block text-xs text-slate-500">{m.desc}</span>
                  </span>
                  <span className="text-[11px] font-medium text-emerald-700">{m.eta}</span>
                </button>
              ))}
            </div>

            <div>
              <Label htmlFor="topup-amt">
                Custom amount (ZAR) <span className="font-normal text-slate-400">up to {centsToZar(TOPUP_MAX_CENTS)}</span>
              </Label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500">R</span>
                <Input
                  id="topup-amt"
                  inputMode="decimal"
                  value={amount}
                  placeholder="Type any amount, e.g. 12 500"
                  onChange={(e) => setAmount(e.target.value)}
                  onFocus={(e) => e.target.select()}
                  className="pl-7 text-lg font-semibold"
                />
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                {QUICK.map((q) => (
                  <button key={q} type="button" onClick={() => setAmount(String(q / 100))} className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-200">
                    {centsToZar(q)}
                  </button>
                ))}
              </div>
              {cents !== null && cents > TOPUP_MAX_CENTS && (
                <p className="mt-2 text-xs text-rose-600">The most you can add at once is {centsToZar(TOPUP_MAX_CENTS)}.</p>
              )}
              {!valid && amount && !(cents !== null && cents > TOPUP_MAX_CENTS) && (
                <p className="mt-2 text-xs text-rose-600">
                  Enter between {centsToZar(TOPUP_MIN_CENTS)} and {centsToZar(TOPUP_MAX_CENTS)}.
                </p>
              )}
            </div>

            {error && <p className="text-sm text-rose-600">{error}</p>}
            <Button variant="emerald" size="lg" className="w-full" disabled={!valid} loading={stage === "processing"} onClick={submit}>
              {stage === "processing" ? "Contacting bank…" : `Add ${valid ? centsToZar(cents!) : "funds"}`}
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
