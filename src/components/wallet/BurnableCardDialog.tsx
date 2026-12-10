"use client";

import { useEffect, useState } from "react";
import { Flame, Lock } from "lucide-react";
import { Button, Dialog, DialogContent, Input, Label } from "@/components/ui";
import { useWallet } from "./WalletProvider";
import { centsToZar, parseToCents } from "@/lib/money";
import { SINGLE_USE_MAX_CENTS } from "@/lib/wallet/rules";
import { cn } from "@/lib/cn";

const QUICK = [200_00, 500_00, 1_000_00, 2_500_00];

export function BurnableCardDialog({
  open,
  onOpenChange,
  presetDomain,
  presetCapCents,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  presetDomain?: string;
  presetCapCents?: number;
  onCreated?: (cardId: string) => void;
}) {
  const { act, toast, stepUp } = useWallet();
  const [label, setLabel] = useState("");
  const [cap, setCap] = useState("500");
  const [lock, setLock] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setLabel(presetDomain ? `For ${presetDomain}` : "");
    setCap(presetCapCents ? String(presetCapCents / 100) : "500");
    setLock(!!presetDomain);
    setErr(null);
  }, [open, presetDomain, presetCapCents]);

  const cents = parseToCents(cap);
  const valid = cents !== null && cents >= 100_00 && cents <= SINGLE_USE_MAX_CENTS;

  async function create() {
    setBusy(true);
    setErr(null);
    try {
      const payload = {
        cardType: "SINGLE_USE",
        label: label || "Single-use card",
        limitCents: cents,
        lockedDomain: lock && presetDomain ? presetDomain : undefined,
      };
      // New single-use cards need a fingerprint / face scan first (the server insists).
      let r = await act<{ cardId?: string; stepUp?: boolean; reasons?: string[] }>("createCard", payload);
      if (r.stepUp) {
        const ok = await stepUp(r.reasons ?? ["Creating a single-use card"]);
        if (!ok) return;
        r = await act("createCard", payload);
        if (r.stepUp || !r.cardId) throw new Error("Verification didn't go through. Please try again.");
      }
      toast("Single-use card ready. It burns after one payment.");
      onOpenChange(false);
      onCreated?.(r.cardId!);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="New single-use card" description="Works for exactly one payment up to your cap, then burns forever.">
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
            <Flame className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            If the store turns out to be a scam, it can&apos;t take more than the cap, and it can&apos;t charge you again.
          </div>
          <div>
            <Label htmlFor="bc-label">Name (optional)</Label>
            <Input id="bc-label" value={label} maxLength={32} placeholder="e.g. Sneaker site" onChange={(e) => setLabel(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="bc-cap">Spend cap (ZAR)</Label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500">R</span>
              <Input id="bc-cap" inputMode="decimal" value={cap} onChange={(e) => setCap(e.target.value)} className="pl-7 text-lg font-semibold" />
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              {QUICK.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => setCap(String(q / 100))}
                  className={cn("rounded-full px-3 py-1 text-xs font-medium", cents === q ? "bg-amber-500 text-slate-950" : "bg-slate-100 text-slate-700 hover:bg-slate-200")}
                >
                  {centsToZar(q)}
                </button>
              ))}
            </div>
            {!valid && <p className="mt-2 text-xs text-rose-600">Cap must be between R 100.00 and {centsToZar(SINGLE_USE_MAX_CENTS)}.</p>}
          </div>
          {presetDomain && (
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={lock} onChange={(e) => setLock(e.target.checked)} className="h-4 w-4 accent-emerald-600" />
              <Lock className="h-4 w-4 text-slate-500" /> Only works at <strong>{presetDomain}</strong>
            </label>
          )}
          {err && <p className="text-sm text-rose-600">{err}</p>}
          <p className="text-center text-xs text-slate-500">You&apos;ll confirm with your fingerprint or a quick face scan.</p>
          <Button variant="amber" size="lg" className="w-full" disabled={!valid} loading={busy} onClick={create}>
            <Flame className="h-4 w-4" /> Create card{valid ? ` · ${centsToZar(cents!)} cap` : ""}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
