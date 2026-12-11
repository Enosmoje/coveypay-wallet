"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Flame, ShieldCheck, XCircle } from "lucide-react";
import { Button, Dialog, DialogContent, Input, Label, Segmented } from "@/components/ui";
import { useWallet } from "./WalletProvider";
import { ScanReport } from "@/components/scam/ScamScanner";
import { centsToUsd, centsToZar, parseToCents } from "@/lib/money";
import { quoteUsd } from "@/lib/wallet/rules";
import type { PurchaseConfirm, PurchaseResponse, ScanResult } from "@/lib/wallet/client";
import { ConfirmPurchaseView } from "./ConfirmPurchaseView";
import type { Currency, LedgerEntry } from "@/lib/wallet/types";

type Result = { outcome: "approved" | "declined"; entry: LedgerEntry; scan: ScanResult | null };

export function CheckoutDialog() {
  const router = useRouter();
  const { data, act, stepUp, checkoutOpen, setCheckoutOpen, checkoutPreset, toast } = useWallet();
  const [merchant, setMerchant] = useState("");
  const [storeUrl, setStoreUrl] = useState("");
  const [currency, setCurrency] = useState<Currency>("ZAR");
  const [amount, setAmount] = useState("");
  const [cardId, setCardId] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ c: PurchaseConfirm; scan: ScanResult | null } | null>(null);

  const usable = (data?.cards ?? []).filter((c) => c.status !== "BURNED");

  useEffect(() => {
    if (!checkoutOpen) return;
    setResult(null);
    setConfirm(null);
    setErr(null);
    setMerchant(checkoutPreset?.merchantName ?? "");
    setStoreUrl(checkoutPreset?.merchantUrl ?? "");
    setCurrency(checkoutPreset?.currency ?? "ZAR");
    setAmount(checkoutPreset?.amount ?? "");
    setCardId(checkoutPreset?.cardId ?? usable.find((c) => c.status === "ACTIVE")?.id ?? usable[0]?.id ?? "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checkoutOpen]);

  const cents = parseToCents(amount);
  const card = data?.cards.find((c) => c.id === cardId);
  const zarPreview = cents !== null && data ? (currency === "USD" ? quoteUsd(cents, data.fx.rateMicro).totalZarCents : cents) : null;

  const hints: string[] = [];
  if (card?.status === "FROZEN") hints.push("This card is frozen. The payment will be declined.");
  if (card && currency === "USD" && !card.internationalEnabled) hints.push("USD spend is off for this card.");
  if (zarPreview !== null && data && zarPreview > data.wallet.balanceZarCents) hints.push("More than your wallet balance.");

  /** Sends the payment; handles fingerprint / face prompts. Returns the final response. */
  async function send(payload: Record<string, unknown>): Promise<PurchaseResponse | null> {
    let r = await act<PurchaseResponse>("purchase", payload);
    if (r.outcome === "step_up") {
      setBusy(null);
      const ok = await stepUp(r.reasons);
      if (!ok) {
        setErr("Payment not sent. Verification was cancelled.");
        return null;
      }
      setBusy("Authorising…");
      r = await act<PurchaseResponse>("purchase", payload);
    }
    return r;
  }

  function finish(r: PurchaseResponse | null) {
    if (!r) return;
    if (r.outcome === "confirm") {
      setConfirm({ c: r.confirm, scan: r.scan });
      return;
    }
    if (r.outcome === "approved" || r.outcome === "declined") {
      setConfirm(null);
      setResult({ outcome: r.outcome, entry: r.entry, scan: r.scan });
      if (r.outcome === "approved") {
        toast(`Paid ${centsToZar(r.entry.zarAmountCents)} to ${r.entry.merchantName}`);
        for (const a of r.budgetAlerts ?? []) {
          const name = a.category === "ALL" ? "total spending" : a.category;
          setTimeout(() => toast(a.threshold === 100 ? `${name} budget reached` : `80% of your ${name} budget used`, a.threshold === 100 ? "err" : "ok"), 1200);
        }
      }
    }
  }

  async function pay() {
    if (cents === null || !cardId) return;
    setErr(null);
    setBusy(storeUrl.trim() ? "Running Scam Shield…" : "Sending to bank…");
    try {
      finish(await send({ cardId, merchantName: merchant, merchantUrl: storeUrl, currency, amountCents: cents }));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  // While waiting, the user may approve from a notification on another device.
  useEffect(() => {
    if (!confirm || result) return;
    const token = confirm.c.token;
    const t = setInterval(async () => {
      try {
        const r = await act<{ status: string; entry?: LedgerEntry }>("confirmStatus", { confirmToken: token });
        if ((r.status === "approved" || r.status === "declined") && r.entry) {
          clearInterval(t);
          setConfirm(null);
          setResult({ outcome: r.status, entry: r.entry, scan: confirm.scan });
          toast(r.status === "approved" ? "Approved on your other device" : "Declined on your other device", r.status === "approved" ? "ok" : "err");
        }
      } catch {
        /* keep waiting */
      }
    }, 2500);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [confirm?.c.token, result]);

  async function approve(pin?: string) {
    if (!confirm) return;
    setErr(null);
    try {
      // Risky payments: prove it's you before approving.
      if (confirm.c.stepUpReasons.length && !data?.security.fresh) {
        const ok = await stepUp(confirm.c.stepUpReasons);
        if (!ok) return;
      }
      setBusy("Approving…");
      finish(await send({ confirmToken: confirm.c.token, ...(pin ? { pin } : {}) }));
    } catch (e) {
      setErr((e as Error).message);
      // A wrong PIN keeps the request open so it can be typed again.
      if (!(e as { data?: { needPin?: boolean } }).data?.needPin) setConfirm(null);
    } finally {
      setBusy(null);
    }
  }

  async function reject() {
    if (!confirm) return;
    setBusy("Declining…");
    try {
      finish(await act<PurchaseResponse>("rejectPurchase", { confirmToken: confirm.c.token }));
    } catch (e) {
      setErr((e as Error).message);
      setConfirm(null);
    } finally {
      setBusy(null);
    }
  }

  const close = () => setCheckoutOpen(false);

  return (
    <Dialog open={checkoutOpen} onOpenChange={(v) => setCheckoutOpen(v)}>
      <DialogContent title="Test online purchase" description="Simulates a card payment at any online store.">
        {confirm && !result ? (
          <ConfirmPurchaseView
            confirm={confirm.c}
            scan={confirm.scan}
            busy={busy}
            error={err}
            onApprove={approve}
            onReject={reject}
            onExpired={() => {
              setConfirm(null);
              setErr("The approval request expired. Nothing was charged.");
            }}
          />
        ) : result ? (
          <ResultView
            r={result}
            onAgain={() => setResult(null)}
            onClose={close}
            onBurnable={(domain) => {
              close();
              router.push(`/dashboard/cards?new=single&lock=${encodeURIComponent(domain)}&cap=${Math.max(100_00, result.entry.zarAmountCents)}`);
            }}
          />
        ) : (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void pay();
            }}
          >
            <div>
              <Label htmlFor="co-merchant">Merchant name</Label>
              <Input id="co-merchant" required value={merchant} onChange={(e) => setMerchant(e.target.value)} placeholder="e.g. Takealot, Netflix" />
            </div>
            <div>
              <Label htmlFor="co-url">
                Store URL <span className="font-normal text-slate-400">(optional, runs Scam Shield)</span>
              </Label>
              <Input id="co-url" inputMode="url" autoCapitalize="none" value={storeUrl} onChange={(e) => setStoreUrl(e.target.value)} placeholder="https://…" />
            </div>
            <div className="grid grid-cols-[1fr_1.3fr] gap-3">
              <div>
                <Label>Currency</Label>
                <Segmented value={currency} onChange={setCurrency} options={[{ value: "ZAR", label: "ZAR" }, { value: "USD", label: "USD" }]} />
              </div>
              <div>
                <Label htmlFor="co-amt">Amount</Label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500">{currency === "USD" ? "$" : "R"}</span>
                  <Input id="co-amt" required inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className="pl-7 font-semibold" placeholder="0.00" />
                </div>
              </div>
            </div>
            {currency === "USD" && zarPreview !== null && (
              <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">
                ≈ <strong className="text-slate-900">{centsToZar(zarPreview)}</strong> incl. 2% FX fee @ R{Number(data!.fx.rate).toFixed(2)}/$
              </p>
            )}
            <div>
              <Label htmlFor="co-card">Pay with</Label>
              <select
                id="co-card"
                value={cardId}
                onChange={(e) => setCardId(e.target.value)}
                className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-base sm:text-sm"
              >
                {usable.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label} ••{c.panLast4} · {c.cardType === "SINGLE_USE" ? `single-use, cap ${centsToZar(c.spendLimitZarCents)}` : c.status === "FROZEN" ? "frozen" : "standard"}
                  </option>
                ))}
              </select>
            </div>
            {hints.map((h) => (
              <p key={h} className="text-xs text-amber-700">⚠ {h}</p>
            ))}
            {err && <p className="text-sm text-rose-600">{err}</p>}
            <Button type="submit" variant="emerald" size="lg" className="w-full" loading={!!busy} disabled={cents === null || !cardId || !merchant.trim()}>
              {busy ?? (cents !== null ? `Pay ${currency === "USD" ? centsToUsd(cents) : centsToZar(cents)}` : "Pay")}
            </Button>
            <p className="flex items-center justify-center gap-1 text-center text-[11px] text-slate-400">
              <ShieldCheck className="h-3 w-3" /> USD, R 2,000+ and flagged stores ask for fingerprint or face.
            </p>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function ResultView({ r, onAgain, onClose, onBurnable }: { r: Result; onAgain: () => void; onClose: () => void; onBurnable: (domain: string) => void }) {
  const ok = r.outcome === "approved";
  const e = r.entry;
  const suggestBurnable = !ok && r.scan?.verdict === "CAUTION" && e.declineReason?.includes("single-use");
  return (
    <div className="space-y-4">
      <div className="py-2 text-center">
        {ok ? <CheckCircle2 className="mx-auto h-14 w-14 text-emerald-500" /> : <XCircle className="mx-auto h-14 w-14 text-rose-500" />}
        <p className="mt-2 text-xl font-semibold">{ok ? "Payment approved" : "Payment declined"}</p>
        <p className="text-sm text-slate-500">
          {e.merchantName} · {e.originalCurrency === "USD" ? `${centsToUsd(e.originalAmountCents)} → ` : ""}
          {centsToZar(e.zarAmountCents)}
        </p>
        {!ok && <p className="mt-2 rounded-lg bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">{e.declineReason}</p>}
        {ok && e.fxRate && (
          <p className="mt-1 font-mono text-xs text-slate-500">
            @ R{Number(e.fxRate).toFixed(2)}/$ incl. {centsToZar(e.fxFeeZarCents)} fee
          </p>
        )}
        {e.cardBurned && (
          <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-orange-50 px-3 py-1 text-sm font-medium text-orange-700">
            <Flame className="h-4 w-4" /> Single-use card burned. It can never be charged again.
          </p>
        )}
      </div>
      {r.scan && <ScanReport result={r.scan} compact />}
      {suggestBurnable && (
        <Button variant="amber" size="lg" className="w-full" onClick={() => onBurnable(r.scan!.domain)}>
          <Flame className="h-4 w-4" /> Create a burnable card for {r.scan!.domain}
        </Button>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" onClick={onAgain}>
          New payment
        </Button>
        <Button onClick={onClose}>Done</Button>
      </div>
    </div>
  );
}
