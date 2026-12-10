"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, RefreshCcw, ShieldAlert } from "lucide-react";
import { Button, Dialog, DialogContent } from "@/components/ui";
import { useWallet } from "./WalletProvider";
import type { PublicCard } from "@/lib/wallet/types";
import { cn } from "@/lib/cn";

const REASONS = [
  { id: "SUSPICIOUS_SITE", label: "I used it on a shady / suspicious website" },
  { id: "DETAILS_LEAKED", label: "My card details may have leaked" },
  { id: "UNKNOWN_CHARGE", label: "I don't recognise a charge" },
  { id: "LOST_DEVICE", label: "I lost my phone or device" },
  { id: "OTHER", label: "Other reason" },
] as const;

type Resp = { cardId?: string; oldLast4?: string; newLast4?: string; stepUp?: boolean; reasons?: string[] };

export function ReplaceCardDialog({
  card,
  open,
  onOpenChange,
  onReplaced,
}: {
  card: PublicCard;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onReplaced: (newCardId: string) => void;
}) {
  const { act, stepUp, toast } = useWallet();
  const [reason, setReason] = useState<(typeof REASONS)[number]["id"]>("SUSPICIOUS_SITE");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<{ oldLast4: string; newLast4: string } | null>(null);

  useEffect(() => {
    if (open) {
      setDone(null);
      setErr(null);
    }
  }, [open]);

  async function replace() {
    setBusy(true);
    setErr(null);
    try {
      let r = await act<Resp>("replaceCard", { cardId: card.id, reason });
      if (r.stepUp) {
        const ok = await stepUp(r.reasons ?? ["Replacing your card"]);
        if (!ok) return;
        r = await act<Resp>("replaceCard", { cardId: card.id, reason });
        if (r.stepUp) throw new Error("Verification didn't go through. Please try again.");
      }
      if (!r.cardId) throw new Error("Couldn't replace the card.");
      setDone({ oldLast4: r.oldLast4!, newLast4: r.newLast4! });
      toast(`New card ••${r.newLast4} is ready`);
      onReplaced(r.cardId);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={done ? "Card replaced" : "Replace this card"} description={done ? undefined : `${card.label} ••${card.panLast4}`}>
        {done ? (
          <div className="space-y-4 text-center">
            <CheckCircle2 className="mx-auto h-14 w-14 text-emerald-500" />
            <p className="text-sm text-slate-700">
              Your new card <strong>••{done.newLast4}</strong> is ready with the same limit and settings. The old card <strong>••{done.oldLast4}</strong> is
              burned and can never be charged again.
            </p>
            <p className="rounded-xl bg-amber-50 p-3 text-left text-xs text-amber-900">
              Shops and subscriptions that had your old card saved (Netflix, Takealot, etc.) will need the new number. Use <strong>Show card details</strong> to copy it.
            </p>
            <Button className="w-full" onClick={() => onOpenChange(false)}>
              Done
            </Button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex gap-3 rounded-xl bg-rose-50 p-3 text-sm text-rose-900">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
              <p>
                You&apos;ll get a <strong>new card number, expiry date and security code (CVV)</strong>. The current card stops working{" "}
                <strong>immediately</strong>, so anyone who copied it can&apos;t use it.
              </p>
            </div>
            <fieldset className="space-y-2">
              <legend className="mb-1 text-sm font-medium text-slate-700">Why are you replacing it?</legend>
              {REASONS.map((r) => (
                <label
                  key={r.id}
                  className={cn(
                    "flex cursor-pointer items-center gap-3 rounded-xl border p-3 text-sm",
                    reason === r.id ? "border-lagoon-500 bg-lagoon-100/60" : "border-slate-200 hover:bg-slate-50",
                  )}
                >
                  <input type="radio" name="reason" value={r.id} checked={reason === r.id} onChange={() => setReason(r.id)} className="h-4 w-4 accent-lagoon-600" />
                  {r.label}
                </label>
              ))}
            </fieldset>
            {reason === "UNKNOWN_CHARGE" && (
              <p className="text-xs text-slate-500">Replacing stops future charges. To dispute a charge you didn&apos;t make, a real bank would open a chargeback; this prototype doesn&apos;t move real money.</p>
            )}
            {err && <p className="text-sm text-rose-600">{err}</p>}
            <p className="text-center text-xs text-slate-500">You&apos;ll confirm with your fingerprint or a quick face scan.</p>
            <Button variant="danger" size="lg" className="w-full" loading={busy} onClick={replace}>
              <RefreshCcw className="h-4 w-4" /> Replace card now
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
