"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { CheckCircle2, Info, Monitor, QrCode, ScanLine, Store, XCircle } from "lucide-react";
import { Badge, Button, Card } from "@/components/ui";
import { QrScanner, extractPosToken } from "@/components/pay/QrScanner";
import { useWallet } from "@/components/wallet/WalletProvider";
import { PinInput } from "@/components/security/PinInput";
import { centsToZar } from "@/lib/money";
import type { LedgerEntry } from "@/lib/wallet/types";

type Req = { merchant: string; amountCents: number; expiresAt: number };
type PayResp = {
  outcome: "approved" | "declined" | "step_up";
  entry?: LedgerEntry;
  receipt?: string | null;
  reasons?: string[];
  budgetAlerts?: { category: string; threshold: 80 | 100 }[];
};

export function PayInStore() {
  const params = useSearchParams();
  const router = useRouter();
  const { data, act, stepUp, toast } = useWallet();
  const [phase, setPhase] = useState<"idle" | "scanning" | "loading" | "review" | "paying" | "paid" | "declined">("idle");
  const [token, setToken] = useState<string | null>(null);
  const [pin, setPin] = useState("");
  const [req, setReq] = useState<Req | null>(null);
  const [cardId, setCardId] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [result, setResult] = useState<{ entry: LedgerEntry; receipt: string | null } | null>(null);
  const [left, setLeft] = useState(0);

  const cards = (data?.cards ?? []).filter((c) => c.status === "ACTIVE");

  const load = useCallback(async (t: string) => {
    setErr(null);
    setPhase("loading");
    const res = await fetch("/api/pos", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "peek", token: t }) });
    const j = await res.json();
    if (!res.ok) {
      setErr(j.error || "That code isn't valid.");
      setPhase("idle");
      return;
    }
    setToken(t);
    setReq(j);
    setPhase("review");
  }, []);

  // Opened from the phone's normal camera app: /dashboard/pay?r=<token>
  useEffect(() => {
    const r = params.get("r");
    if (r) {
      void load(r);
      router.replace("/dashboard/pay");
    }
  }, [params, router, load]);

  useEffect(() => {
    if (!cardId && cards[0]) setCardId(cards.find((c) => c.cardType === "STANDARD")?.id ?? cards[0].id);
  }, [cards, cardId]);

  useEffect(() => {
    if (phase !== "review" || !req) return;
    const t = setInterval(() => setLeft(Math.max(0, Math.round((req.expiresAt - Date.now()) / 1000))), 500);
    return () => clearInterval(t);
  }, [phase, req]);

  const needPin = !!data?.settings.safety?.pinSet;

  async function pay() {
    if (!token) return;
    if (needPin && pin.length < 4) return;
    setErr(null);
    setPhase("paying");
    const withPin = needPin ? { pin } : {};
    try {
      let r = await act<PayResp>("payInStore", { requestToken: token, cardId, ...withPin });
      if (r.outcome === "step_up") {
        const ok = await stepUp(r.reasons ?? []);
        if (!ok) {
          setPhase("review");
          return;
        }
        r = await act<PayResp>("payInStore", { requestToken: token, cardId, ...withPin });
      }
      if (r.entry) {
        setResult({ entry: r.entry, receipt: r.receipt ?? null });
        setPhase(r.outcome === "approved" ? "paid" : "declined");
        if (r.outcome === "approved") {
          navigator.vibrate?.([30, 50, 30]);
          toast(`Paid ${centsToZar(r.entry.zarAmountCents)} at ${r.entry.merchantName}`);
          for (const a of r.budgetAlerts ?? []) {
            const name = a.category === "ALL" ? "total spending" : a.category;
            setTimeout(() => toast(a.threshold === 100 ? `${name} budget reached` : `80% of your ${name} budget used`, a.threshold === 100 ? "err" : "ok"), 1200);
          }
        }
      } else setPhase("review");
    } catch (e) {
      setErr((e as Error).message);
      setPhase("review");
    }
  }

  const reset = () => {
    setPin("");
    setPhase("idle");
    setToken(null);
    setReq(null);
    setResult(null);
    setErr(null);
  };

  return (
    <div className="mx-auto max-w-md space-y-5">
      <div>
        <h1 className="text-2xl font-semibold">Pay in store</h1>
        <p className="text-sm text-slate-500">Scan the QR code at the till and approve on your phone.</p>
      </div>

      {phase === "idle" && (
        <Card className="space-y-4 p-5 text-center">
          <span className="mx-auto grid h-20 w-20 place-items-center rounded-3xl bg-lagoon-100 text-lagoon-700">
            <QrCode className="h-10 w-10" />
          </span>
          <Button variant="default" size="lg" className="w-full" onClick={() => setPhase("scanning")}>
            <ScanLine className="h-5 w-5" /> Scan to pay
          </Button>
          {err && <p className="text-sm text-rose-600">{err}</p>}
          <p className="text-xs text-slate-500">You can also point your phone&apos;s normal camera at the till&apos;s QR code. It opens CoveyPay with the amount filled in.</p>
        </Card>
      )}

      {phase === "scanning" && (
        <Card className="space-y-4 p-5">
          <QrScanner
            onResult={(text) => {
              const t = extractPosToken(text);
              if (t) void load(t);
              else {
                setErr("That QR code isn't a CoveyPay till code.");
                setPhase("idle");
              }
            }}
            onError={(m) => {
              setErr(m);
              setPhase("idle");
            }}
          />
          <p className="text-center text-sm text-slate-600">Point the camera at the till&apos;s QR code</p>
          <Button variant="ghost" className="w-full" onClick={() => setPhase("idle")}>
            Cancel
          </Button>
        </Card>
      )}

      {phase === "loading" && <Card className="h-48 animate-pulse bg-white/70" />}

      {(phase === "review" || phase === "paying") && req && (
        <Card className="space-y-4 p-5">
          <div className="text-center">
            <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-mist text-navy-700">
              <Store className="h-6 w-6" />
            </span>
            <p className="mt-2 text-sm text-slate-500">{req.merchant}</p>
            <p className="text-4xl font-semibold tabular-nums text-navy-900">{centsToZar(req.amountCents)}</p>
            <p className="mt-1 text-xs text-slate-400">In-store payment · code expires in {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</p>
          </div>
          <div>
            <label htmlFor="pay-card" className="mb-1.5 block text-sm font-medium text-slate-700">
              Pay with
            </label>
            <select id="pay-card" value={cardId} onChange={(e) => setCardId(e.target.value)} className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-base sm:text-sm">
              {cards.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label} ••{c.panLast4}
                  {c.cardType === "SINGLE_USE" ? ` · single-use, cap ${centsToZar(c.spendLimitZarCents)}` : ""}
                </option>
              ))}
            </select>
            {data && <p className="mt-1.5 text-xs text-slate-500">Wallet balance {centsToZar(data.wallet.balanceZarCents)}</p>}
          </div>
          {req.amountCents >= 2_000_00 && <p className="text-xs text-amber-700">R 2,000 or more: you&apos;ll be asked for fingerprint or face.</p>}
          {needPin && <PinInput id="store-pin" label="Your PIN" value={pin} onChange={setPin} onEnter={pay} />}
          {err && (
            <p role="alert" className="text-sm text-rose-600">
              {err}
            </p>
          )}
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" size="lg" onClick={reset} disabled={phase === "paying"}>
              Cancel
            </Button>
            <Button variant="emerald" size="lg" onClick={pay} loading={phase === "paying"} disabled={!cardId || left === 0 || (needPin && pin.length < 4)}>
              Pay {centsToZar(req.amountCents)}
            </Button>
          </div>
        </Card>
      )}

      {phase === "paid" && result && (
        <Card className="space-y-4 p-6 text-center">
          <CheckCircle2 className="mx-auto h-16 w-16 text-emerald-500" />
          <div>
            <p className="text-xl font-semibold">Paid {centsToZar(result.entry.zarAmountCents)}</p>
            <p className="text-sm text-slate-500">{result.entry.merchantName}</p>
          </div>
          {result.receipt && (
            <div className="rounded-2xl bg-mist p-4">
              <p className="text-xs uppercase tracking-wide text-slate-500">Show the cashier this code</p>
              <p className="mt-1 font-mono text-4xl font-bold tracking-[0.3em] text-navy-900">{result.receipt}</p>
            </div>
          )}
          {result.entry.cardBurned && <Badge tone="amber">Single-use card burned</Badge>}
          <Button className="w-full" onClick={reset}>
            Done
          </Button>
        </Card>
      )}

      {phase === "declined" && result && (
        <Card className="space-y-3 p-6 text-center">
          <XCircle className="mx-auto h-14 w-14 text-rose-500" />
          <p className="text-lg font-semibold">Payment declined</p>
          <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{result.entry.declineReason}</p>
          <Button className="w-full" onClick={reset}>
            Try again
          </Button>
        </Card>
      )}

      <Card className="space-y-2 p-4 text-sm">
        <p className="flex items-center gap-2 font-medium text-slate-900">
          <Monitor className="h-4 w-4 text-lagoon-600" /> Demo the till side
        </p>
        <p className="text-slate-600">
          Open the till simulator on a laptop or second phone, type an amount and scan its QR code here.
        </p>
        <Link href="/pos" target="_blank" className="inline-flex text-sm font-medium text-lagoon-700 underline">
          Open till simulator
        </Link>
      </Card>

      <p className="flex items-start gap-2 px-1 text-xs text-slate-500">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        Tap-to-pay (NFC) needs a native Android/iPhone app linked to Google Pay or Apple Pay through the card network, so this web version uses QR, the same way SnapScan and Zapper work.
      </p>
    </div>
  );
}
