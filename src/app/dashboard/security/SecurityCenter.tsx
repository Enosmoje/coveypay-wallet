"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRight, Eye, Fingerprint, Lock, ScanFace, ShieldCheck, Siren } from "lucide-react";
import { PasskeyPanel } from "@/components/security/PasskeyPanel";
import { LivenessScanner } from "@/components/security/LivenessScanner";
import { IrisScanDemo } from "@/components/security/IrisScanDemo";
import { cn } from "@/lib/cn";
import { PaymentSettings } from "@/components/wallet/PaymentSettings";
import { AccountCard } from "@/components/wallet/AccountCard";
import { AdminInboxCard } from "@/components/AdminInboxLink";
import { InstallCard } from "@/components/app/InstallCard";
import { NotificationSettings } from "@/components/app/NotificationSettings";
import { AccessibilitySettings } from "@/components/app/AccessibilitySettings";

type Factor = { lastAt: number | null; fresh: boolean };
type Status = {
  passkeys: { label: string; createdAt: number }[];
  factors: { passkey: Factor; face: Factor; eye: Factor };
  stepUpWindowMin: number;
};

const TABS = [
  { id: "passkey", label: "Fingerprint", icon: Fingerprint, color: "text-lagoon-700", on: "text-lagoon-300" },
  { id: "face", label: "Face scan", icon: ScanFace, color: "text-violet-700", on: "text-violet-300" },
  { id: "eye", label: "Eye scan", icon: Eye, color: "text-sky-700", on: "text-sky-300" },
] as const;
type TabId = (typeof TABS)[number]["id"];

export function SecurityCenter() {
  const [tab, setTab] = useState<TabId>("passkey");
  const [status, setStatus] = useState<Status | null>(null);
  const [eyePassed, setEyePassed] = useState(false);

  const refresh = useCallback(async () => {
    const res = await fetch("/api/auth/status", { cache: "no-store" });
    if (!res.ok) return; // keep showing the last known status
    setStatus(await res.json());
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const level = status ? Object.values(status.factors).filter((f) => f.fresh).length : 0;

  return (
    <div className="mx-auto max-w-md space-y-5">
      <header className="space-y-1">
        <h1 className="flex items-center gap-2 text-2xl font-semibold text-slate-900">
          <ShieldCheck className="h-6 w-6 text-emerald-600" /> Security Center
        </h1>
        <p className="text-sm text-slate-500">
          Prove it&apos;s you before big or risky payments. Your fingerprint and face are checked on your device and are
          never sent to us.
        </p>
      </header>
      <AdminInboxCard />

      <Link
        href="/dashboard/safety"
        className="flex items-center gap-3 rounded-2xl border-2 border-rose-200 bg-white p-4 shadow-sm transition hover:border-rose-300"
      >
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-rose-100 text-rose-700">
          <Siren className="h-6 w-6" aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-slate-900">Safety PIN &amp; contacts</span>
          <span className="block text-sm text-slate-600">Protection if you&apos;re ever forced to pay. Alerts your family silently.</span>
        </span>
        <ChevronRight className="h-5 w-5 text-slate-500" aria-hidden />
      </Link>

      <section className="weave relative rounded-2xl bg-gradient-to-br from-navy-900 to-navy-700 p-4 text-white">
        <div className="flex items-center justify-between">
          <span className="text-sm text-white/90">Verification level</span>
          <span className="flex items-center gap-1 text-sm font-medium">
            <Lock className="h-3.5 w-3.5" /> {level}/3 active
          </span>
        </div>
        <div className="mt-3 grid grid-cols-3 gap-2">
          {TABS.map((t) => {
            const f = status?.factors[t.id];
            return (
              <div key={t.id} className="rounded-lg bg-white/5 p-2 text-center">
                <t.icon className={cn("mx-auto h-5 w-5", f?.fresh ? t.on : "text-white/50")} aria-hidden />
                <p className="mt-1 text-[11px] text-white/90">{t.label}</p>
                <p className={cn("text-[10px]", f?.fresh ? "text-emerald-200" : "text-white/70")}>
                  {f?.fresh ? "Verified" : f?.lastAt ? "Expired" : "Not done"}
                </p>
              </div>
            );
          })}
        </div>
        <p className="mt-3 text-[11px] text-white/80">
          Checks stay valid for {status?.stepUpWindowMin ?? 15} minutes, then you&apos;ll be asked again.
        </p>
      </section>

      <nav className="grid grid-cols-3 gap-1 rounded-xl bg-mist-deep p-1" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              "flex items-center justify-center gap-1.5 rounded-lg py-2 text-sm font-medium",
              tab === t.id ? "bg-white text-slate-900 shadow-sm" : "text-slate-500",
            )}
          >
            <t.icon className={cn("h-4 w-4", t.color)} /> {t.label}
          </button>
        ))}
      </nav>

      <section className="rounded-2xl border border-mist-deep bg-white p-4 shadow-sm">
        {tab === "passkey" && <PasskeyPanel passkeys={status?.passkeys ?? []} onChange={refresh} />}
        {tab === "face" && <LivenessScanner key="face" kind="face" onPassed={refresh} />}
        {tab === "eye" && (
          <div className="space-y-6">
            <LivenessScanner
              key="eye"
              kind="eye"
              onPassed={() => {
                setEyePassed(true);
                void refresh();
              }}
            />
            {(eyePassed || status?.factors.eye.fresh) && (
              <div className="border-t border-slate-100 pt-5">
                <IrisScanDemo />
              </div>
            )}
          </div>
        )}
      </section>

      <NotificationSettings />

      <PaymentSettings />

      <InstallCard />

      <AccessibilitySettings />

      <AccountCard />

      <details className="rounded-xl bg-white/60 p-3 text-xs text-slate-600">
        <summary className="cursor-pointer font-medium text-slate-700">How does this work?</summary>
        <ul className="mt-2 list-disc space-y-1 pl-4">
          <li>
            <strong>Fingerprint / Face ID</strong> uses passkeys (WebAuthn), the same standard banks use. Your phone
            checks your finger or face and signs a one-time code. We only store a public key.
          </li>
          <li>
            <strong>Face scan</strong> runs Google MediaPipe in your browser and asks for random moves so a photo or
            replayed video can&apos;t pass. Video never leaves your device.
          </li>
          <li>
            <strong>Eye scan</strong> checks real blinks and eye movement. The iris animation after it is a simulated
            demo; normal cameras can&apos;t read iris patterns.
          </li>
        </ul>
      </details>
    </div>
  );
}
