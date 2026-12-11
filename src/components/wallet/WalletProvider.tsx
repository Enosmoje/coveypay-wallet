"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { CheckCircle2, XCircle } from "lucide-react";
import type { WalletSnapshot } from "@/lib/wallet/client";
import { pushHeaders } from "@/lib/pushClient";
import { locationHeaders } from "@/lib/safety/clientLocation";
import { StepUpDialog } from "./StepUpDialog";
import { cn } from "@/lib/cn";
import { centsToZar } from "@/lib/money";

type Toast = { id: number; tone: "ok" | "err"; text: string };

type Ctx = {
  data: WalletSnapshot | null;
  loading: boolean;
  /** Signed-in account that hasn't passed a fingerprint / face / eye check yet. */
  locked: boolean;
  refresh: () => Promise<void>;
  /** POST /api/wallet; throws Error(message) on failure; updates state if a snapshot comes back. */
  act: <T = Record<string, unknown>>(action: string, payload?: Record<string, unknown>) => Promise<T>;
  /** Opens the fingerprint / face check. Resolves true when verified. */
  stepUp: (reasons: string[]) => Promise<boolean>;
  toast: (text: string, tone?: Toast["tone"]) => void;
  checkoutOpen: boolean;
  setCheckoutOpen: (v: boolean, preset?: CheckoutPreset) => void;
  checkoutPreset: CheckoutPreset | null;
};

export type CheckoutPreset = { merchantName?: string; merchantUrl?: string; cardId?: string; currency?: "ZAR" | "USD"; amount?: string };

const WalletCtx = createContext<Ctx | null>(null);

export function useWallet() {
  const c = useContext(WalletCtx);
  if (!c) throw new Error("useWallet must be inside <WalletProvider>");
  return c;
}

export function WalletProvider({ children }: { children: React.ReactNode }) {
  const [data, setData] = useState<WalletSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [locked, setLocked] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [stepUpReq, setStepUpReq] = useState<string[] | null>(null);
  const stepUpResolve = useRef<((ok: boolean) => void) | null>(null);
  const [checkoutOpen, setOpen] = useState(false);
  const [checkoutPreset, setPreset] = useState<CheckoutPreset | null>(null);

  const refresh = useCallback(async () => {
    const res = await fetch("/api/wallet", { cache: "no-store" });
    if (res.status === 423) {
      setLocked(true);
      setData(null);
    } else if (res.ok) {
      setLocked(false);
      const j = await res.json();
      setData(j);
      // Money someone sent since the wallet last loaded.
      for (const e of (j.received ?? []) as { zarAmountCents: number; merchantName: string }[]) {
        toastRef.current?.(`${centsToZar(e.zarAmountCents)} received ${e.merchantName.replace(/^From /, "from ")}`);
      }
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const act = useCallback(async <T,>(action: string, payload: Record<string, unknown> = {}) => {
    // Payments carry the phone's location only if the owner allowed it in advance (never prompts).
    const loc = action === "purchase" || action === "payInStore" ? await locationHeaders() : {};
    const res = await fetch("/api/wallet", {
      method: "POST",
      headers: { "content-type": "application/json", ...pushHeaders(), ...loc },
      body: JSON.stringify({ action, ...payload }),
    });
    const json = await res.json().catch(() => ({}));
    if (res.status === 423) {
      setLocked(true);
      setData(null);
      throw new Error(json.error || "Verify it's you first.");
    }
    if (json.wallet && json.cards) {
      const { wallet, cards, ledger, fx, security, settings, account } = json;
      setData({ wallet, cards, ledger, fx, security, settings, account });
    }
    if (!res.ok && !json.stepUp) throw Object.assign(new Error(json.error || "Request failed"), { data: json });
    return json as T;
  }, []);

  const toastRef = useRef<((text: string) => void) | null>(null);
  const toast = useCallback((text: string, tone: Toast["tone"] = "ok") => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, tone, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4000);
  }, []);
  toastRef.current = toast;

  // Pick up money received while the app was in the background.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refresh]);

  const stepUp = useCallback((reasons: string[]) => {
    setStepUpReq(reasons);
    return new Promise<boolean>((resolve) => {
      stepUpResolve.current = resolve;
    });
  }, []);

  const finishStepUp = (ok: boolean) => {
    setStepUpReq(null);
    stepUpResolve.current?.(ok);
    stepUpResolve.current = null;
    if (ok) void refresh();
  };

  const setCheckoutOpen = (v: boolean, preset?: CheckoutPreset) => {
    setPreset(v ? preset ?? null : null);
    setOpen(v);
  };

  return (
    <WalletCtx.Provider
      value={{ data, loading, locked, refresh, act, stepUp, toast, checkoutOpen, setCheckoutOpen, checkoutPreset }}
    >
      {children}
      <StepUpDialog
        reasons={stepUpReq}
        hasPasskeys={data?.security.hasPasskeys ?? false}
        onDone={finishStepUp}
      />
      <div className="pointer-events-none fixed inset-x-0 top-3 z-[60] flex flex-col items-center gap-2 px-4">
        {toasts.map((t) => (
          <div
            key={t.id}
            role={t.tone === "err" ? "alert" : "status"}
            className={cn(
              "pointer-events-auto flex max-w-sm items-center gap-2 rounded-xl px-4 py-3 text-sm font-medium shadow-lg",
              t.tone === "ok" ? "bg-slate-900 text-white" : "bg-rose-600 text-white",
            )}
          >
            {t.tone === "ok" ? <CheckCircle2 className="h-4 w-4 text-emerald-400" /> : <XCircle className="h-4 w-4" />}
            {t.text}
          </div>
        ))}
      </div>
    </WalletCtx.Provider>
  );
}
