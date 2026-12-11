"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Building2, CheckCircle2, Loader2, ShieldCheck, UserRound, Zap } from "lucide-react";
import { Button, Input, Label, Segmented } from "@/components/ui";
import { Disclaimer, Logo } from "@/components/Logo";
import { centsToZar, parseToCents } from "@/lib/money";

type Recipient = { displayName: string; minCents: number; maxCents: number };
type Done = { to: string; amountCents: number; method: "PAYSHAP" | "INSTANT_EFT"; receipt: string; at: number };

/**
 * Public pay page: pay someone's CoveyPay wallet from any bank. No account needed.
 * Prototype: the bank payment is simulated; nothing real is charged.
 */
export default function PayPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params);
  const [who, setWho] = useState<Recipient | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [name, setName] = useState("");
  const [ref, setRef] = useState("");
  const [method, setMethod] = useState<"PAYSHAP" | "INSTANT_EFT">("PAYSHAP");
  const [step, setStep] = useState<"form" | "confirm" | "paying" | "done">("form");
  const [done, setDone] = useState<Done | null>(null);
  const [fixedAmount, setFixedAmount] = useState(false);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const a = Number(q.get("a"));
    if (Number.isSafeInteger(a) && a > 0) {
      setAmount((a / 100).toFixed(2));
      setFixedAmount(true);
    }
    const r = q.get("r");
    if (r) setRef(r.slice(0, 40));
    fetch(`/api/pay/${encodeURIComponent(code)}`)
      .then(async (res) => {
        const j = await res.json();
        if (!res.ok) throw new Error(j.error);
        setWho(j);
      })
      .catch((e) => setErr((e as Error).message || "This pay link isn't working."));
  }, [code]);

  const cents = parseToCents(amount);
  const validAmount = !!who && cents !== null && cents >= who.minCents && cents <= who.maxCents;
  const validName = name.trim().length >= 2;

  async function pay() {
    if (!validAmount || !validName) return;
    setStep("paying");
    setErr(null);
    try {
      // Simulates the bank confirming the transfer.
      await new Promise((r) => setTimeout(r, method === "PAYSHAP" ? 1200 : 1800));
      const res = await fetch(`/api/pay/${encodeURIComponent(code)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ amountCents: cents, payerName: name, reference: ref, method }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? "Payment failed. Nothing was paid.");
      setDone(j);
      setStep("done");
    } catch (e) {
      setErr((e as Error).message);
      setStep("confirm");
    }
  }

  return (
    <div className="min-h-dvh bg-mist">
      <header className="weave relative bg-gradient-to-r from-navy-900 via-navy-800 to-navy-700">
        <div className="mx-auto flex h-14 max-w-md items-center px-4">
          <Logo dark href="/" />
        </div>
      </header>

      <main className="mx-auto max-w-md space-y-4 px-4 py-6">
        {!who && !err && <Loader2 className="mx-auto h-6 w-6 animate-spin text-slate-500" aria-label="Loading" />}
        {!who && err && (
          <p role="alert" className="rounded-2xl bg-white p-4 text-sm text-slate-700">
            {err}
          </p>
        )}

        {who && step !== "done" && (
          <>
            <div className="flex items-center gap-3 rounded-2xl bg-white p-4 shadow-sm">
              <span className="grid h-12 w-12 place-items-center rounded-full bg-sky-50 text-sky-700">
                <UserRound className="h-6 w-6" aria-hidden />
              </span>
              <div>
                <p className="text-sm text-slate-600">You&apos;re paying</p>
                <h1 className="text-xl font-semibold text-slate-900">{who.displayName}</h1>
                <p className="text-xs text-slate-600">CoveyPay wallet</p>
              </div>
            </div>

            {step === "form" && (
              <form
                className="space-y-4 rounded-2xl border border-mist-deep bg-white p-4 shadow-sm"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (validAmount && validName) setStep("confirm");
                }}
              >
                <div className="space-y-1">
                  <Label htmlFor="p-amt">Amount</Label>
                  <Input
                    id="p-amt"
                    inputMode="decimal"
                    placeholder="R 0.00"
                    value={amount}
                    readOnly={fixedAmount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="h-14 text-2xl font-semibold tabular-nums"
                  />
                  {amount && !validAmount && (
                    <p className="text-xs text-rose-700">Enter between {centsToZar(who.minCents)} and {centsToZar(who.maxCents)}.</p>
                  )}
                  {fixedAmount && <p className="text-xs text-slate-600">Amount set by {who.displayName}.</p>}
                </div>
                <div className="space-y-1">
                  <Label htmlFor="p-name">Your name</Label>
                  <Input id="p-name" autoComplete="name" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
                  <p className="text-xs text-slate-600">{who.displayName} will see this name.</p>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="p-ref">Reference (optional)</Label>
                  <Input id="p-ref" maxLength={40} placeholder="e.g. Rent December" value={ref} onChange={(e) => setRef(e.target.value)} />
                </div>
                <fieldset className="space-y-1">
                  <legend className="mb-1 text-sm font-medium text-slate-700">Pay from your bank with</legend>
                  <Segmented
                    value={method}
                    onChange={setMethod}
                    options={[
                      { value: "PAYSHAP", label: "PayShap" },
                      { value: "INSTANT_EFT", label: "Instant EFT" },
                    ]}
                  />
                </fieldset>
                <Button type="submit" variant="teal" size="lg" className="w-full" disabled={!validAmount || !validName}>
                  Continue
                </Button>
                <p className="text-center text-sm text-slate-600">
                  Have CoveyPay?{" "}
                  <Link href={`/dashboard/send?to=${encodeURIComponent(code)}`} className="font-medium text-lagoon-700 underline">
                    Pay from your CoveyPay wallet
                  </Link>
                </p>
              </form>
            )}

            {(step === "confirm" || step === "paying") && cents !== null && (
              <div className="space-y-4 rounded-2xl border border-mist-deep bg-white p-4 shadow-sm">
                <h2 className="font-semibold text-slate-900">Check before you pay</h2>
                <dl className="divide-y divide-mist-deep text-sm">
                  <div className="flex justify-between py-2">
                    <dt className="text-slate-600">To</dt>
                    <dd className="font-semibold text-slate-900">{who.displayName}</dd>
                  </div>
                  <div className="flex justify-between py-2">
                    <dt className="text-slate-600">Amount</dt>
                    <dd className="text-lg font-semibold tabular-nums text-slate-900">{centsToZar(cents)}</dd>
                  </div>
                  <div className="flex justify-between py-2">
                    <dt className="text-slate-600">From</dt>
                    <dd className="font-medium text-slate-900">{name.trim()}</dd>
                  </div>
                  {ref.trim() && (
                    <div className="flex justify-between py-2">
                      <dt className="text-slate-600">Reference</dt>
                      <dd className="font-medium text-slate-900">{ref.trim()}</dd>
                    </div>
                  )}
                  <div className="flex justify-between py-2">
                    <dt className="text-slate-600">Method</dt>
                    <dd className="flex items-center gap-1 font-medium text-slate-900">
                      {method === "PAYSHAP" ? <Zap className="h-4 w-4 text-amber-700" aria-hidden /> : <Building2 className="h-4 w-4 text-navy-700" aria-hidden />}
                      {method === "PAYSHAP" ? "PayShap" : "Instant EFT"}
                    </dd>
                  </div>
                </dl>
                <p className="flex gap-2 rounded-xl bg-amber-50 p-3 text-xs text-amber-950">
                  <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden /> Only pay people you know. Money sent to the wrong person is hard to get back.
                </p>
                {err && (
                  <p role="alert" className="text-sm text-rose-700">
                    {err}
                  </p>
                )}
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="outline" size="lg" disabled={step === "paying"} onClick={() => setStep("form")}>
                    <ArrowLeft className="h-4 w-4" aria-hidden /> Back
                  </Button>
                  <Button variant="emerald" size="lg" loading={step === "paying"} onClick={pay}>
                    Pay {centsToZar(cents)}
                  </Button>
                </div>
                {step === "paying" && (
                  <p className="text-center text-sm text-slate-600" role="status">
                    Waiting for your bank to confirm…
                  </p>
                )}
              </div>
            )}
          </>
        )}

        {step === "done" && done && (
          <div className="space-y-4 rounded-2xl border border-mist-deep bg-white p-6 text-center shadow-sm" role="status">
            <CheckCircle2 className="mx-auto h-16 w-16 text-emerald-600" aria-hidden />
            <div>
              <h1 className="text-xl font-semibold text-slate-900">
                {centsToZar(done.amountCents)} paid to {done.to}
              </h1>
              <p className="text-sm text-slate-600">It&apos;s in their CoveyPay wallet now.</p>
            </div>
            <div className="rounded-2xl bg-mist p-4">
              <p className="text-xs text-slate-600">Receipt code</p>
              <p className="font-mono text-2xl font-semibold tracking-[0.3em] text-navy-900">{done.receipt}</p>
              <p className="mt-1 text-xs text-slate-600">
                {done.method === "PAYSHAP" ? "PayShap" : "Instant EFT"} ·{" "}
                {new Intl.DateTimeFormat("en-ZA", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Johannesburg" }).format(done.at)}
              </p>
            </div>
            <p className="text-sm text-slate-600">
              Want your own wallet with Scam Shield?{" "}
              <Link href="/" className="font-medium text-lagoon-700 underline">
                Try CoveyPay
              </Link>
            </p>
          </div>
        )}

        <p className="text-center text-xs text-slate-600">Prototype: this payment is simulated. No real money moves.</p>
        <Disclaimer />
      </main>
    </div>
  );
}
