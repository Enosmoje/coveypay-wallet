"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowUpRight, CheckCircle2, QrCode, ShieldCheck, UserRound, XCircle } from "lucide-react";
import { Button, Input, Label } from "@/components/ui";
import { QrScanner } from "@/components/pay/QrScanner";
import { PinInput } from "@/components/security/PinInput";
import { useWallet } from "@/components/wallet/WalletProvider";
import { centsToZar, parseToCents } from "@/lib/money";
import type { LedgerEntry } from "@/lib/wallet/types";

type Recipient = { code: string; displayName: string };
type SendResp =
  | { outcome: "approved"; entry: LedgerEntry; to: string; receipt: string }
  | { outcome: "declined"; entry: LedgerEntry }
  | { outcome: "step_up"; reasons: string[]; totalZarCents: number };

const RECENT_KEY = "cp_recent_recipients";
const MAX = 50_000_00;

function recentRecipients(): Recipient[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x?.code === "string" && typeof x?.displayName === "string").slice(0, 5) : [];
  } catch {
    return [];
  }
}
function rememberRecipient(r: Recipient) {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify([r, ...recentRecipients().filter((x) => x.code !== r.code)].slice(0, 5)));
  } catch {}
}

/** Wallet-to-wallet: send money to another CoveyPay user, instantly and free. */
export function SendMoney() {
  const { data, act, stepUp, toast } = useWallet();
  const [step, setStep] = useState<"who" | "scan" | "amount" | "review" | "done">("who");
  const [to, setTo] = useState("");
  const [who, setWho] = useState<Recipient | null>(null);
  const [recent, setRecent] = useState<Recipient[]>([]);
  const [amount, setAmount] = useState("");
  const [ref, setRef] = useState("");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [result, setResult] = useState<SendResp | null>(null);

  useEffect(() => {
    setRecent(recentRecipients());
    // Opened from someone's pay link with ?to=CODE
    const q = new URLSearchParams(window.location.search).get("to");
    if (q) void lookup(q);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const balance = data?.wallet.balanceZarCents ?? 0;
  const needPin = !!data?.settings.safety?.pinSet;
  const cents = parseToCents(amount);
  const amountOk = cents !== null && cents >= 1_00 && cents <= MAX;
  const overBalance = amountOk && cents! > balance;

  async function lookup(value: string) {
    setErr(null);
    setBusy(true);
    try {
      const r = await act<Recipient>("lookupRecipient", { to: value });
      setWho(r);
      setStep("amount");
    } catch (e) {
      setErr((e as Error).message);
      setStep("who");
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    if (!who || !amountOk) return;
    setErr(null);
    setBusy(true);
    const payload = { to: who.code, amountCents: cents, reference: ref, ...(needPin ? { pin } : {}) };
    try {
      let r = await act<SendResp>("sendMoney", payload);
      if (r.outcome === "step_up") {
        if (!(await stepUp(r.reasons))) return;
        r = await act<SendResp>("sendMoney", payload);
      }
      if (r.outcome === "step_up") throw new Error("Verify it's you, then try again.");
      setResult(r);
      setStep("done");
      if (r.outcome === "approved") {
        rememberRecipient(who);
        navigator.vibrate?.([30, 50, 30]);
        toast(`Sent ${centsToZar(r.entry.zarAmountCents)} to ${r.to}`);
      }
    } catch (e) {
      setErr((e as Error).message);
      setPin("");
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    setStep("who");
    setWho(null);
    setTo("");
    setAmount("");
    setRef("");
    setPin("");
    setErr(null);
    setResult(null);
    setRecent(recentRecipients());
  }

  return (
    <div className="mx-auto max-w-md space-y-5">
      <header className="space-y-1">
        <h1 className="flex items-center gap-2 text-2xl font-semibold text-slate-900">
          <ArrowUpRight className="h-6 w-6 text-indigo-700" aria-hidden /> Send money
        </h1>
        <p className="text-sm text-slate-600">To another CoveyPay wallet. Instant and free.</p>
      </header>

      {err && (
        <p role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">
          {err}
        </p>
      )}

      {step === "who" && (
        <section aria-labelledby="who-h" className="space-y-4 rounded-2xl border border-mist-deep bg-white p-4 shadow-sm">
          <h2 id="who-h" className="font-semibold text-slate-900">
            Who are you sending to?
          </h2>
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (to.trim()) void lookup(to);
            }}
          >
            <Label htmlFor="send-to">Their pay link, pay code or PayShap ID</Label>
            <Input id="send-to" value={to} onChange={(e) => setTo(e.target.value)} placeholder="e.g. K7P3MQ2X" autoCapitalize="characters" autoComplete="off" />
            <div className="grid grid-cols-2 gap-2">
              <Button type="button" variant="outline" onClick={() => setStep("scan")}>
                <QrCode className="h-4 w-4" aria-hidden /> Scan their QR
              </Button>
              <Button type="submit" variant="teal" loading={busy} disabled={!to.trim()}>
                Find
              </Button>
            </div>
          </form>
          <p className="text-xs text-slate-600">They&apos;ll find their code under Receive in their CoveyPay app.</p>
          {recent.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-slate-900">Recent</h3>
              <ul className="grid gap-2">
                {recent.map((r) => (
                  <li key={r.code}>
                    <button
                      type="button"
                      onClick={() => void lookup(r.code)}
                      className="flex w-full items-center gap-3 rounded-xl border border-mist-deep p-3 text-left hover:bg-mist"
                    >
                      <span className="grid h-9 w-9 place-items-center rounded-full bg-indigo-50 text-indigo-700">
                        <UserRound className="h-4 w-4" aria-hidden />
                      </span>
                      <span className="font-medium text-slate-900">{r.displayName}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {step === "scan" && (
        <section className="space-y-3 rounded-2xl border border-mist-deep bg-white p-4 shadow-sm">
          <h2 className="font-semibold text-slate-900">Scan their CoveyPay QR code</h2>
          <QrScanner
            onResult={(text) => {
              void lookup(text);
            }}
            onError={(m) => {
              setErr(m);
              setStep("who");
            }}
          />
          <Button variant="ghost" className="w-full" onClick={() => setStep("who")}>
            Cancel
          </Button>
        </section>
      )}

      {(step === "amount" || step === "review") && who && (
        <div className="flex items-center gap-3 rounded-2xl bg-white p-4 shadow-sm">
          <span className="grid h-12 w-12 place-items-center rounded-full bg-indigo-50 text-indigo-700">
            <UserRound className="h-6 w-6" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm text-slate-600">Sending to</p>
            <p className="text-xl font-semibold text-slate-900">{who.displayName}</p>
            <p className="text-xs text-slate-600">Check this is the person you mean.</p>
          </div>
          <button type="button" className="text-sm font-medium text-lagoon-700 underline" onClick={reset}>
            Change
          </button>
        </div>
      )}

      {step === "amount" && who && (
        <form
          className="space-y-4 rounded-2xl border border-mist-deep bg-white p-4 shadow-sm"
          onSubmit={(e) => {
            e.preventDefault();
            if (amountOk && !overBalance) setStep("review");
          }}
        >
          <div className="space-y-1">
            <Label htmlFor="send-amt">Amount</Label>
            <Input id="send-amt" inputMode="decimal" placeholder="R 0.00" value={amount} onChange={(e) => setAmount(e.target.value)} className="h-14 text-2xl font-semibold tabular-nums" />
            <p className={`text-xs ${overBalance || (amount && !amountOk) ? "text-rose-700" : "text-slate-600"}`}>
              {amount && !amountOk ? `Send between R 1.00 and ${centsToZar(MAX)}.` : overBalance ? `More than your balance of ${centsToZar(balance)}.` : `Balance ${centsToZar(balance)}`}
            </p>
          </div>
          <div className="space-y-1">
            <Label htmlFor="send-ref">Reference (optional)</Label>
            <Input id="send-ref" maxLength={40} placeholder="e.g. Lunch" value={ref} onChange={(e) => setRef(e.target.value)} />
            <p className="text-xs text-slate-600">{who.displayName} will see this.</p>
          </div>
          <Button type="submit" variant="teal" size="lg" className="w-full" disabled={!amountOk || overBalance}>
            Continue
          </Button>
        </form>
      )}

      {step === "review" && who && cents !== null && (
        <section aria-labelledby="rev-h" className="space-y-4 rounded-2xl border border-mist-deep bg-white p-4 shadow-sm">
          <h2 id="rev-h" className="font-semibold text-slate-900">
            Check and send
          </h2>
          <dl className="divide-y divide-mist-deep text-sm">
            <div className="flex justify-between py-2">
              <dt className="text-slate-600">To</dt>
              <dd className="font-semibold text-slate-900">{who.displayName}</dd>
            </div>
            <div className="flex justify-between py-2">
              <dt className="text-slate-600">Amount</dt>
              <dd className="text-lg font-semibold tabular-nums text-slate-900">{centsToZar(cents)}</dd>
            </div>
            {ref.trim() && (
              <div className="flex justify-between py-2">
                <dt className="text-slate-600">Reference</dt>
                <dd className="font-medium text-slate-900">{ref.trim()}</dd>
              </div>
            )}
            <div className="flex justify-between py-2">
              <dt className="text-slate-600">Fee</dt>
              <dd className="font-medium text-slate-900">Free</dd>
            </div>
          </dl>
          <p className="flex gap-2 rounded-xl bg-amber-50 p-3 text-xs text-amber-950">
            <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden /> Money sent arrives instantly and can&apos;t be reversed. Never send money to someone you haven&apos;t met because they asked online.
          </p>
          {cents >= 2_000_00 && <p className="text-xs text-amber-800">R 2,000 or more: you&apos;ll be asked for your fingerprint or face.</p>}
          {needPin && <PinInput id="send-pin" label="Your PIN" value={pin} onChange={setPin} onEnter={send} />}
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" size="lg" disabled={busy} onClick={() => setStep("amount")}>
              <ArrowLeft className="h-4 w-4" aria-hidden /> Back
            </Button>
            <Button variant="emerald" size="lg" loading={busy} disabled={needPin && pin.length < 4} onClick={send}>
              Send {centsToZar(cents)}
            </Button>
          </div>
        </section>
      )}

      {step === "done" && result && result.outcome !== "step_up" && (
        <section className="space-y-4 rounded-2xl border border-mist-deep bg-white p-6 text-center shadow-sm" role="status">
          {result.outcome === "approved" ? (
            <>
              <CheckCircle2 className="mx-auto h-16 w-16 text-emerald-600" aria-hidden />
              <div>
                <h2 className="text-xl font-semibold text-slate-900">
                  {centsToZar(result.entry.zarAmountCents)} sent to {result.to}
                </h2>
                <p className="text-sm text-slate-600">It&apos;s in their wallet now.</p>
              </div>
              <div className="rounded-2xl bg-mist p-4">
                <p className="text-xs text-slate-600">Receipt code</p>
                <p className="font-mono text-2xl font-semibold tracking-[0.3em] text-navy-900">{result.receipt}</p>
                <p className="mt-1 text-xs text-slate-600">Balance {centsToZar(data?.wallet.balanceZarCents ?? 0)}</p>
              </div>
            </>
          ) : (
            <>
              <XCircle className="mx-auto h-16 w-16 text-rose-600" aria-hidden />
              <div>
                <h2 className="text-xl font-semibold text-slate-900">Not sent</h2>
                <p className="text-sm text-rose-700">{result.entry.declineReason}</p>
              </div>
            </>
          )}
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" onClick={reset}>
              Send more
            </Button>
            <Link href="/dashboard" className="inline-flex h-10 items-center justify-center rounded-xl bg-navy-800 text-sm font-semibold text-white">
              Done
            </Link>
          </div>
        </section>
      )}
    </div>
  );
}
