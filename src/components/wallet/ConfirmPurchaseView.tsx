"use client";

import { useEffect, useState } from "react";
import { BellRing, Check, Fingerprint, Globe2, ShieldCheck, X } from "lucide-react";
import { Button } from "@/components/ui";
import { PinInput } from "@/components/security/PinInput";
import { ScanReport } from "@/components/scam/ScamScanner";
import { centsToUsd, centsToZar } from "@/lib/money";
import type { PurchaseConfirm, ScanResult } from "@/lib/wallet/client";

/**
 * The cardholder's "Approve this purchase?" request: what banks send through
 * their app for 3-D Secure (Visa Secure / Mastercard Identity Check).
 */
export function ConfirmPurchaseView({
  confirm: c,
  scan,
  busy,
  error,
  onApprove,
  onReject,
  onExpired,
}: {
  confirm: PurchaseConfirm;
  scan: ScanResult | null;
  busy: string | null;
  error: string | null;
  onApprove: (pin?: string) => void;
  onReject: () => void;
  onExpired: () => void;
}) {
  const [left, setLeft] = useState(c.expiresInSec);
  const [pin, setPin] = useState("");
  const needPin = !!c.pinRequired;
  const approve = () => onApprove(needPin ? pin : undefined);

  useEffect(() => {
    setLeft(c.expiresInSec);
    const started = Date.now();
    const t = setInterval(() => {
      const l = c.expiresInSec - Math.floor((Date.now() - started) / 1000);
      setLeft(l);
      if (l <= 0) {
        clearInterval(t);
        onExpired();
      }
    }, 500);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c.token]);

  // Gentle buzz, like a real banking-app notification.
  useEffect(() => {
    navigator.vibrate?.([60, 40, 60]);
  }, [c.token]);

  const risky = c.stepUpReasons.length > 0;
  const mm = Math.floor(Math.max(0, left) / 60);
  const ss = String(Math.max(0, left) % 60).padStart(2, "0");

  return (
    <div className="space-y-4">
      {/* push-notification style header */}
      <div className="weave relative flex items-center gap-3 rounded-2xl bg-gradient-to-r from-navy-900 to-navy-700 p-3 text-white shadow">
        <span className="grid h-10 w-10 place-items-center rounded-xl bg-lagoon-500">
          <BellRing className="h-5 w-5" />
        </span>
        <div className="flex-1">
          <p className="text-sm font-semibold">CoveyPay · Approve this purchase?</p>
          <p className="text-xs text-silver-300">Online payment request · expires in {mm}:{ss}</p>
        </div>
      </div>

      <div className="rounded-2xl border border-mist-deep bg-white p-4 text-center">
        <p className="text-sm text-slate-500">{c.merchantName}</p>
        <p className="mt-1 text-4xl font-semibold tabular-nums text-navy-900">
          {c.currency === "USD" ? centsToUsd(c.amountCents) : centsToZar(c.totalZarCents)}
        </p>
        {c.currency === "USD" && (
          <p className="mt-1 flex items-center justify-center gap-1 text-sm text-slate-600">
            <Globe2 className="h-4 w-4" /> {centsToZar(c.totalZarCents)} at R{Number(c.rate).toFixed(2)}/$ incl. {centsToZar(c.feeZarCents)} fee
          </p>
        )}
        {c.currency === "USD" && <p className="mt-0.5 text-[11px] text-slate-400">Rate locked until this request expires</p>}
        <dl className="mt-4 grid grid-cols-2 gap-2 text-left text-xs">
          <div className="rounded-lg bg-mist p-2">
            <dt className="text-slate-500">Card</dt>
            <dd className="font-medium text-slate-900">
              {c.card.label} ••{c.card.panLast4}
            </dd>
          </div>
          <div className="rounded-lg bg-mist p-2">
            <dt className="text-slate-500">Where</dt>
            <dd className="truncate font-medium text-slate-900">{c.merchantUrl ? new URL(c.merchantUrl.startsWith("http") ? c.merchantUrl : `https://${c.merchantUrl}`).hostname : "Online store"}</dd>
          </div>
        </dl>
      </div>

      {risky && (
        <ul className="space-y-1 rounded-xl bg-amber-50 p-3 text-xs text-amber-900">
          {c.stepUpReasons.map((r) => (
            <li key={r} className="flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-amber-600" /> {r}: fingerprint or face needed to approve
            </li>
          ))}
        </ul>
      )}

      {c.budgetNotes && c.budgetNotes.length > 0 && (
        <ul className="space-y-1 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          {c.budgetNotes.map((n) => (
            <li key={n} className="flex gap-1.5">
              <span aria-hidden>🎯</span> {n}
            </li>
          ))}
        </ul>
      )}

      {scan && <ScanReport result={scan} compact />}

      <p className="text-center text-xs text-slate-500">
        Didn&apos;t try to buy this? Tap Decline. Nothing will be charged.
        <br />
        You can also approve from the notification on your phone.
      </p>

      {needPin && <PinInput id="approve-pin" label="Your PIN" value={pin} onChange={setPin} onEnter={approve} />}

      {error && (
        <p role="alert" className="text-center text-sm text-rose-600">
          {error}
        </p>
      )}

      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" size="lg" onClick={onReject} disabled={!!busy} className="border-rose-200 text-rose-700 hover:bg-rose-50">
          <X className="h-4 w-4" /> Decline
        </Button>
        <Button variant="emerald" size="lg" onClick={approve} loading={busy === "Approving…"} disabled={!!busy || (needPin && pin.length < 4)}>
          {risky ? <Fingerprint className="h-4 w-4" /> : <Check className="h-4 w-4" />} Approve
        </Button>
      </div>
    </div>
  );
}
