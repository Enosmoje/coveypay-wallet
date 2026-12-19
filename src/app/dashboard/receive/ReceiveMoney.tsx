"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import { ArrowDownLeft, Building2, Check, Copy, ExternalLink, Info, Loader2, MessageCircle, Share2, ShieldAlert, Zap } from "lucide-react";
import { Button, Input, Label } from "@/components/ui";
import { useWallet } from "@/components/wallet/WalletProvider";
import { centsToZar, parseToCents } from "@/lib/money";

type Info = {
  code: string;
  displayName: string;
  payLink: string;
  shapId: string;
  eft: { bank: string; accountName: string; accountNumber: string; branchCode: string; reference: string };
  maxCents: number;
  recent: { id: string; amountCents: number; payerName: string; reference: string | null; method: "PAYSHAP" | "INSTANT_EFT"; createdAt: number }[];
};

const when = (ts: number) =>
  new Intl.DateTimeFormat("en-ZA", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Johannesburg" }).format(ts);

function CopyRow({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  const [done, setDone] = useState(false);
  return (
    <div className="flex items-center gap-2 rounded-lg bg-white px-3 py-2">
      <div className="min-w-0 flex-1">
        <p className="text-xs text-slate-600">{label}</p>
        <p className={`break-all text-sm font-semibold text-slate-900 ${mono ? "font-mono" : ""}`}>{value}</p>
      </div>
      <button
        type="button"
        aria-label={`Copy ${label}`}
        className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-slate-600 hover:bg-slate-100"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            setDone(true);
            setTimeout(() => setDone(false), 1500);
          } catch {
            window.prompt("Copy this:", value); // clipboard blocked (older browsers / no permission)
          }
        }}
      >
        {done ? <Check className="h-4 w-4 text-emerald-700" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
      </button>
    </div>
  );
}

/**
 * Receive money: a personal pay link + QR anyone can use from any bank,
 * plus a PayShap ID and EFT details (simulated until the sponsor bank is live).
 */
export function ReceiveMoney() {
  const { refresh, toast } = useWallet();
  const [info, setInfo] = useState<Info | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [qr, setQr] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await fetch("/api/receive", { cache: "no-store" });
    const j = await r.json().catch(() => ({}));
    if (r.ok) setInfo(j);
    else setErr(j.error ?? "Couldn't load your pay details.");
  }, []);

  useEffect(() => {
    void load();
    // While this page is open, money that arrives shows up within a few seconds.
    const t = setInterval(async () => {
      await refresh();
      await load();
    }, 8000);
    return () => clearInterval(t);
  }, [load, refresh]);

  const cents = parseToCents(amount);
  const amountOk = amount.trim() === "" || (cents !== null && cents >= 1_00 && cents <= (info?.maxCents ?? 0));
  const link = useMemo(() => {
    if (!info) return "";
    const u = new URL(info.payLink);
    if (cents && amountOk) u.searchParams.set("a", String(cents));
    if (reason.trim()) u.searchParams.set("r", reason.trim().slice(0, 40));
    return u.toString();
  }, [info, cents, amountOk, reason]);

  useEffect(() => {
    if (!link) return;
    QRCode.toDataURL(link, { margin: 1, width: 520, errorCorrectionLevel: "M", color: { dark: "#2b3966", light: "#ffffff" } })
      .then(setQr)
      .catch(() => setQr(null));
  }, [link]);

  const message = info
    ? `Hi, you can pay me${cents && amountOk ? ` ${centsToZar(cents)}` : ""}${reason.trim() ? ` for ${reason.trim()}` : ""} with CoveyPay from any bank: ${link}`
    : "";

  if (err) return <p role="alert" className="mx-auto max-w-md rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{err}</p>;
  if (!info) {
    return (
      <div className="grid place-items-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-slate-500" aria-label="Loading" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md space-y-5">
      <header className="space-y-1">
        <h1 className="flex items-center gap-2 text-2xl font-semibold text-slate-900">
          <ArrowDownLeft className="h-6 w-6 text-sky-700" aria-hidden /> Receive money
        </h1>
        <p className="text-sm text-slate-600">Anyone can pay you from any bank, even without CoveyPay. Money lands in your wallet straight away.</p>
      </header>

      <section aria-labelledby="link-h" className="space-y-4 rounded-2xl border border-mist-deep bg-white p-4 shadow-sm">
        <h2 id="link-h" className="font-semibold text-slate-900">Your pay link and QR code</h2>
        <div className="mx-auto w-56 max-w-full rounded-2xl border border-mist-deep bg-white p-2">
          {qr ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={qr} alt={`QR code to pay ${info.displayName}`} width={208} height={208} className="aspect-square h-auto w-full" />
          ) : (
            <div className="grid aspect-square w-full place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-slate-500" aria-hidden />
            </div>
          )}
        </div>
        <p className="text-center text-sm text-slate-700">
          People paying you will see <strong className="text-slate-900">{info.displayName}</strong>
          {cents && amountOk ? (
            <>
              {" "}
              and <strong className="text-slate-900">{centsToZar(cents)}</strong>
            </>
          ) : null}
          .
        </p>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label htmlFor="rq-amt">Amount (optional)</Label>
            <Input id="rq-amt" inputMode="decimal" placeholder="R 0.00" value={amount} onChange={(e) => setAmount(e.target.value)} aria-invalid={!amountOk} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="rq-for">What for (optional)</Label>
            <Input id="rq-for" placeholder="e.g. Rent" maxLength={40} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
        </div>
        {!amountOk && <p className="text-xs text-rose-700">Enter an amount between R 1.00 and {centsToZar(info.maxCents)}.</p>}

        <div className="grid grid-cols-2 gap-2">
          <a
            href={`https://wa.me/?text=${encodeURIComponent(message)}`}
            target="_blank"
            rel="noreferrer noopener"
            className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-emerald-700 text-sm font-semibold text-white"
          >
            <MessageCircle className="h-4 w-4" aria-hidden /> WhatsApp
          </a>
          <Button
            variant="outline"
            size="lg"
            onClick={async () => {
              try {
                if (navigator.share) await navigator.share({ title: `Pay ${info.displayName}`, text: message });
                else {
                  await navigator.clipboard.writeText(message);
                  toast("Pay link copied");
                }
              } catch (e) {
                if ((e as Error).name !== "AbortError") toast("Couldn't share or copy. Long-press the link to copy it.");
              }
            }}
          >
            <Share2 className="h-4 w-4" aria-hidden /> Share or copy
          </Button>
        </div>
        <a href={link} target="_blank" rel="noreferrer" className="flex items-center justify-center gap-1 text-sm font-medium text-lagoon-700 underline">
          Open the pay page (try paying yourself) <ExternalLink className="h-3.5 w-3.5" aria-hidden />
        </a>
      </section>

      <section aria-labelledby="ids-h" className="space-y-3 rounded-2xl border border-mist-deep bg-mist p-4">
        <h2 id="ids-h" className="flex items-center gap-2 font-semibold text-slate-900">
          <Zap className="h-5 w-5 text-amber-700" aria-hidden /> PayShap
        </h2>
        <CopyRow label="Your PayShap ID" value={info.shapId} mono />
        <h2 className="flex items-center gap-2 pt-1 font-semibold text-slate-900">
          <Building2 className="h-5 w-5 text-navy-700" aria-hidden /> Bank transfer (EFT)
        </h2>
        <div className="space-y-2">
          <CopyRow label="Bank" value={info.eft.bank} />
          <CopyRow label="Account name" value={info.eft.accountName} />
          <CopyRow label="Account number" value={info.eft.accountNumber} mono />
          <CopyRow label="Branch code" value={info.eft.branchCode} />
          <CopyRow label="Reference (important)" value={info.eft.reference} mono />
        </div>
        <p className="flex gap-2 text-xs text-slate-700">
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> Prototype: the PayShap ID and bank details are simulated. They become real once our sponsor bank is live. Until then, use your pay link.
        </p>
      </section>

      <section aria-labelledby="in-h" className="space-y-2 rounded-2xl border border-mist-deep bg-white p-4 shadow-sm">
        <h2 id="in-h" className="font-semibold text-slate-900">Money received</h2>
        {info.recent.length === 0 ? (
          <p className="text-sm text-slate-600">Nothing yet. Payments show up here within seconds.</p>
        ) : (
          <ul className="divide-y divide-mist-deep">
            {info.recent.map((r) => (
              <li key={r.id} className="flex items-center gap-3 py-2">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-emerald-50 text-emerald-700">
                  <ArrowDownLeft className="h-4 w-4" aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-slate-900">
                    {r.payerName}
                    {r.reference && <span className="font-normal text-slate-600"> · {r.reference}</span>}
                  </p>
                  <p className="text-xs text-slate-600">
                    {r.method === "PAYSHAP" ? "PayShap" : "Instant EFT"} · {when(r.createdAt)}
                  </p>
                </div>
                <span className="text-sm font-semibold tabular-nums text-emerald-700">+{centsToZar(r.amountCents)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="scam-h" className="space-y-1 rounded-2xl border border-amber-200 bg-amber-50 p-4">
        <h2 id="scam-h" className="flex items-center gap-2 font-semibold text-amber-950">
          <ShieldAlert className="h-5 w-5" aria-hidden /> Watch out for &quot;paid you too much&quot; scams
        </h2>
        <p className="text-sm text-amber-950">
          If someone says they paid you by mistake and asks for money back, check this list first. A screenshot or SMS is not proof of payment; only money shown here is real.
        </p>
      </section>
    </div>
  );
}
