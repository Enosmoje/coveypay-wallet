"use client";

import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { CheckCircle2, Loader2, Monitor, RotateCcw, XCircle } from "lucide-react";
import { Button, Input, Label } from "@/components/ui";
import { Disclaimer, Logo } from "@/components/Logo";
import { centsToZar, parseToCents } from "@/lib/money";

type Sale = { token: string; expiresAt: number; merchant: string; amountCents: number; qr: string };

/**
 * Till / point-of-sale simulator. Open on a laptop or second phone, ring up
 * an amount, and the customer scans the QR with CoveyPay.
 */
export default function PosPage() {
  const [merchant, setMerchant] = useState("Kasi Corner Café");
  const [amount, setAmount] = useState("85.50");
  const [sale, setSale] = useState<Sale | null>(null);
  const [status, setStatus] = useState<"waiting" | "paid" | "expired">("waiting");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [receipt, setReceipt] = useState("");
  const [receiptState, setReceiptState] = useState<"idle" | "ok" | "bad">("idle");
  const [left, setLeft] = useState(0);
  const poll = useRef<ReturnType<typeof setInterval> | null>(null);

  const cents = parseToCents(amount);

  async function create() {
    if (cents === null) return;
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch("/api/pos", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "create", merchant, amountCents: cents }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error);
      const payUrl = `${window.location.origin}/dashboard/pay?r=${encodeURIComponent(j.token)}`;
      const qr = await QRCode.toDataURL(payUrl, { margin: 1, width: 560, errorCorrectionLevel: "M", color: { dark: "#1d2747", light: "#ffffff" } });
      setSale({ token: j.token, expiresAt: j.expiresAt, merchant: j.merchant, amountCents: j.amountCents, qr });
      setStatus("waiting");
      setReceipt("");
      setReceiptState("idle");
    } catch (e) {
      setErr((e as Error).message || "Couldn't create the payment.");
    } finally {
      setBusy(false);
    }
  }

  // Live status (best effort) + countdown.
  useEffect(() => {
    if (!sale || status !== "waiting") return;
    const tick = setInterval(() => {
      const l = Math.max(0, Math.round((sale.expiresAt - Date.now()) / 1000));
      setLeft(l);
      if (l === 0) setStatus("expired");
    }, 500);
    poll.current = setInterval(async () => {
      const r = await fetch("/api/pos", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "status", token: sale.token }) }).catch(() => null);
      const j = await r?.json().catch(() => null);
      if (j?.paid) setStatus("paid");
    }, 2000);
    return () => {
      clearInterval(tick);
      if (poll.current) clearInterval(poll.current);
    };
  }, [sale, status]);

  async function checkReceipt() {
    if (!sale) return;
    const r = await fetch("/api/pos", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "verify", token: sale.token, receipt }) });
    const j = await r.json();
    setReceiptState(j.valid ? "ok" : "bad");
    if (j.valid) setStatus("paid");
  }

  return (
    <div className="flex min-h-dvh flex-col bg-mist">
      <header className="weave relative bg-gradient-to-r from-navy-900 via-navy-800 to-navy-700 shadow-sm">
        <div className="mx-auto flex h-14 max-w-3xl items-center justify-between px-4">
          <Logo href="/" dark />
          <span className="flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-silver-200">
            <Monitor className="h-3.5 w-3.5" /> Till simulator
          </span>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-6">
        {!sale ? (
          <div className="mx-auto max-w-sm space-y-4 rounded-3xl border border-mist-deep bg-white p-5 shadow-sm">
            <h1 className="text-xl font-semibold">New sale</h1>
            <div>
              <Label htmlFor="pos-m">Shop name</Label>
              <Input id="pos-m" value={merchant} onChange={(e) => setMerchant(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="pos-a">Amount (ZAR)</Label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500">R</span>
                <Input id="pos-a" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className="pl-7 text-2xl font-semibold" />
              </div>
            </div>
            {err && <p className="text-sm text-rose-600">{err}</p>}
            <Button size="lg" className="w-full" loading={busy} disabled={cents === null || !merchant.trim()} onClick={create}>
              Charge {cents !== null ? centsToZar(cents) : ""}
            </Button>
            <p className="text-center text-xs text-slate-500">The customer scans the QR with CoveyPay and approves on their phone.</p>
          </div>
        ) : (
          <div className="grid items-start gap-5 md:grid-cols-2">
            <div className="rounded-3xl border border-mist-deep bg-white p-5 text-center shadow-sm">
              <p className="text-sm text-slate-500">{sale.merchant}</p>
              <p className="text-4xl font-semibold tabular-nums text-navy-900">{centsToZar(sale.amountCents)}</p>
              {status === "waiting" && (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={sale.qr} alt="Scan with CoveyPay to pay" className="mx-auto mt-4 w-full max-w-[280px] rounded-xl" />
                  <p className="mt-3 flex items-center justify-center gap-2 text-sm text-slate-600">
                    <Loader2 className="h-4 w-4 animate-spin text-lagoon-600" /> Waiting for customer · {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}
                  </p>
                </>
              )}
              {status === "paid" && (
                <div className="py-8">
                  <CheckCircle2 className="mx-auto h-20 w-20 text-emerald-500" />
                  <p className="mt-2 text-xl font-semibold text-emerald-700">Payment received</p>
                </div>
              )}
              {status === "expired" && (
                <div className="py-8">
                  <XCircle className="mx-auto h-16 w-16 text-slate-400" />
                  <p className="mt-2 font-semibold text-slate-600">QR expired. Start a new sale.</p>
                </div>
              )}
              <Button variant="outline" className="mt-4 w-full" onClick={() => setSale(null)}>
                <RotateCcw className="h-4 w-4" /> New sale
              </Button>
            </div>

            <div className="space-y-3 rounded-3xl border border-mist-deep bg-white p-5 shadow-sm">
              <h2 className="font-semibold">Check the customer&apos;s receipt</h2>
              <p className="text-sm text-slate-600">After paying, the customer&apos;s phone shows a 6-character code. Type it here to confirm the payment is real.</p>
              <Input
                value={receipt}
                onChange={(e) => {
                  setReceipt(e.target.value.toUpperCase());
                  setReceiptState("idle");
                }}
                maxLength={6}
                placeholder="e.g. 7KQ2MX"
                className="text-center font-mono text-xl tracking-[0.3em]"
                aria-label="Receipt code"
              />
              <Button className="w-full" variant="teal" disabled={receipt.length !== 6} onClick={checkReceipt}>
                Verify receipt
              </Button>
              {receiptState === "ok" && <p className="flex items-center gap-1.5 text-sm font-medium text-emerald-700"><CheckCircle2 className="h-4 w-4" /> Genuine CoveyPay payment</p>}
              {receiptState === "bad" && <p className="flex items-center gap-1.5 text-sm font-medium text-rose-700"><XCircle className="h-4 w-4" /> Code doesn&apos;t match this sale</p>}
            </div>
          </div>
        )}
      </main>
      <footer className="px-4 pb-5">
        <Disclaimer />
      </footer>
    </div>
  );
}
