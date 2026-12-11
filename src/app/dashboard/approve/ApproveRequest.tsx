"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, Clock, XCircle } from "lucide-react";
import { Card } from "@/components/ui";
import { ConfirmPurchaseView } from "@/components/wallet/ConfirmPurchaseView";
import { useWallet } from "@/components/wallet/WalletProvider";
import { centsToZar } from "@/lib/money";
import type { PurchaseConfirm, PurchaseResponse } from "@/lib/wallet/client";
import type { LedgerEntry } from "@/lib/wallet/types";

type Peek =
  | { status: "pending"; confirm: PurchaseConfirm }
  | { status: "approved" | "declined"; entry: LedgerEntry | null }
  | { status: "expired" };

/** Opened from the "Approve R X at Y?" notification, usually on a different device. */
export function ApproveRequest() {
  const token = useSearchParams().get("t") ?? "";
  const { act, stepUp, data, toast } = useWallet();
  const [peek, setPeek] = useState<Peek | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [result, setResult] = useState<{ approved: boolean; entry: LedgerEntry } | null>(null);

  useEffect(() => {
    if (!token || !data) return;
    act<Peek>("peekConfirm", { confirmToken: token })
      .then(setPeek)
      .catch((e) => setErr((e as Error).message));
    // only once per token, after the wallet is unlocked
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, !!data]);

  async function send(payload: Record<string, unknown>) {
    let r = await act<PurchaseResponse>("purchase", payload);
    if (r.outcome === "step_up") {
      setBusy(null);
      if (!(await stepUp(r.reasons))) return null;
      setBusy("Approving…");
      r = await act<PurchaseResponse>("purchase", payload);
    }
    return r;
  }

  async function approve(pin?: string) {
    if (peek?.status !== "pending") return;
    setErr(null);
    try {
      if (peek.confirm.stepUpReasons.length && !data?.security.fresh) {
        if (!(await stepUp(peek.confirm.stepUpReasons))) return;
      }
      setBusy("Approving…");
      const r = await send({ confirmToken: token, ...(pin ? { pin } : {}) });
      if (r && (r.outcome === "approved" || r.outcome === "declined")) {
        setResult({ approved: r.outcome === "approved", entry: r.entry });
        if (r.outcome === "approved") toast(`Approved ${centsToZar(r.entry.zarAmountCents)} at ${r.entry.merchantName}`);
      }
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function reject() {
    setBusy("Declining…");
    try {
      const r = await act<PurchaseResponse>("rejectPurchase", { confirmToken: token });
      if (r.outcome === "declined") setResult({ approved: false, entry: r.entry });
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const shell = (children: React.ReactNode) => <div className="mx-auto max-w-md space-y-4">{children}</div>;

  if (!token) return shell(<Card className="p-6 text-center text-sm text-slate-600">No approval request here.</Card>);
  if (result)
    return shell(
      <Card className="space-y-3 p-6 text-center">
        {result.approved ? <CheckCircle2 className="mx-auto h-14 w-14 text-emerald-500" /> : <XCircle className="mx-auto h-14 w-14 text-rose-500" />}
        <p className="text-lg font-semibold">{result.approved ? "Payment approved" : "Payment declined"}</p>
        <p className="text-sm text-slate-500">
          {result.entry.merchantName} · {centsToZar(result.entry.zarAmountCents)}
        </p>
        {!result.approved && result.entry.declineReason && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{result.entry.declineReason}</p>}
        <p className="text-xs text-slate-500">The device you&apos;re shopping on has been updated.</p>
        <Link href="/dashboard" className="inline-flex h-10 items-center rounded-xl bg-navy-800 px-4 text-sm font-medium text-white">
          Go to wallet
        </Link>
      </Card>,
    );
  if (!peek) return shell(<div className="h-64 animate-pulse rounded-3xl bg-white/60" />);
  if (peek.status === "expired")
    return shell(
      <Card className="space-y-2 p-6 text-center">
        <Clock className="mx-auto h-12 w-12 text-slate-400" />
        <p className="font-semibold">This request has expired</p>
        <p className="text-sm text-slate-500">Approval requests last 2 minutes. Nothing was charged. Try the payment again.</p>
      </Card>,
    );
  if (peek.status !== "pending")
    return shell(
      <Card className="space-y-2 p-6 text-center">
        {peek.status === "approved" ? <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-500" /> : <XCircle className="mx-auto h-12 w-12 text-rose-500" />}
        <p className="font-semibold">Already {peek.status}</p>
        <p className="text-sm text-slate-500">This payment was already answered on another device.</p>
      </Card>,
    );

  return shell(
    <Card className="p-5">
      <ConfirmPurchaseView
        confirm={peek.confirm}
        scan={null}
        busy={busy}
        error={err}
        onApprove={approve}
        onReject={reject}
        onExpired={() => setPeek({ status: "expired" })}
      />
    </Card>,
  );
}
