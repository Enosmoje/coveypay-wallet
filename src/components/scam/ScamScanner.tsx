"use client";

import { useState } from "react";
import { AlertTriangle, CheckCircle2, Info, Loader2, ScanSearch, ShieldAlert, ShieldCheck, ShieldX, XCircle } from "lucide-react";
import { Button, Input } from "@/components/ui";
import type { ScanResult } from "@/lib/wallet/client";
import { cn } from "@/lib/cn";

const EXAMPLES = ["takealot.com", "nike-factory-sale-za.shop", "superbalist.com"];

const STEPS = ["Checking address & SSL", "Looking up domain age", "Checking threat lists", "Reading the storefront"];

export function ScamScanner({
  compact,
  renderAction,
  initialUrl = "",
}: {
  compact?: boolean;
  renderAction?: (r: ScanResult) => React.ReactNode;
  initialUrl?: string;
}) {
  const [url, setUrl] = useState(initialUrl);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState(0);
  const [result, setResult] = useState<ScanResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function scan(target = url) {
    if (!target.trim()) return;
    setUrl(target);
    setBusy(true);
    setError(null);
    setResult(null);
    setStep(0);
    const timer = setInterval(() => setStep((s) => Math.min(s + 1, STEPS.length - 1)), 900);
    try {
      const res = await fetch("/api/scan-store", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: target }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || "Scan failed");
      setResult(j);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      clearInterval(timer);
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void scan();
        }}
        className="flex gap-2"
      >
        <div className="relative flex-1">
          <ScanSearch className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="Paste a store link…"
            inputMode="url"
            autoCapitalize="none"
            autoCorrect="off"
            className="pl-9"
            aria-label="Store URL"
          />
        </div>
        <Button type="submit" variant="emerald" className="h-11" loading={busy} disabled={!url.trim()}>
          Scan
        </Button>
      </form>
      {!result && !busy && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
          Try:
          {EXAMPLES.map((ex) => (
            <button key={ex} onClick={() => scan(ex)} className="rounded-full bg-slate-100 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-200">
              {ex}
            </button>
          ))}
        </div>
      )}

      {busy && (
        <ul className="space-y-2 rounded-2xl bg-slate-50 p-4 text-sm">
          {STEPS.map((s, i) => (
            <li key={s} className={cn("flex items-center gap-2", i > step ? "text-slate-400" : "text-slate-700")}>
              {i < step ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : i === step ? <Loader2 className="h-4 w-4 animate-spin text-emerald-600" /> : <span className="h-4 w-4 rounded-full border border-slate-300" />}
              {s}
            </li>
          ))}
        </ul>
      )}

      {error && <p className="flex items-center gap-2 rounded-xl bg-rose-50 p-3 text-sm text-rose-700"><XCircle className="h-4 w-4" /> {error}</p>}

      {result && <ScanReport result={result} compact={compact} action={renderAction?.(result)} />}
    </div>
  );
}

export function ScanReport({ result, compact, action }: { result: ScanResult; compact?: boolean; action?: React.ReactNode }) {
  const v = result.verdict;
  const tone = {
    SAFE: { bg: "bg-emerald-50", ring: "ring-emerald-200", text: "text-emerald-700", bar: "stroke-emerald-500", icon: ShieldCheck, title: "Looks safe" },
    CAUTION: { bg: "bg-amber-50", ring: "ring-amber-200", text: "text-amber-700", bar: "stroke-amber-500", icon: ShieldAlert, title: "Be careful" },
    DANGER: { bg: "bg-rose-50", ring: "ring-rose-200", text: "text-rose-700", bar: "stroke-rose-500", icon: ShieldX, title: "High scam risk" },
  }[v];
  const C = 2 * Math.PI * 26;
  const groups = Object.entries(
    result.findings.reduce<Record<string, ScanResult["findings"]>>((acc, f) => {
      (acc[f.category] ??= []).push(f);
      return acc;
    }, {}),
  );
  const shown = compact ? result.findings.filter((f) => f.severity !== "info").slice(0, 4) : null;

  return (
    <div className={cn("space-y-4 rounded-2xl p-4 ring-1", tone.bg, tone.ring)}>
      <div className="flex items-center gap-4">
        <div className="relative h-16 w-16 shrink-0">
          <svg viewBox="0 0 64 64" className="h-16 w-16 -rotate-90">
            <circle cx="32" cy="32" r="26" fill="none" strokeWidth="6" className="stroke-white" />
            <circle cx="32" cy="32" r="26" fill="none" strokeWidth="6" strokeLinecap="round" className={tone.bar} strokeDasharray={C} strokeDashoffset={C * (1 - result.riskScore / 100)} />
          </svg>
          <span className="absolute inset-0 grid place-items-center text-lg font-bold tabular-nums">{result.riskScore}</span>
        </div>
        <div className="min-w-0">
          <span className={cn("inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-xs font-bold", tone.text)}>
            <tone.icon className="h-3.5 w-3.5" /> {v}
          </span>
          <p className="mt-1 font-semibold text-slate-900">{tone.title}</p>
          <p className="truncate text-sm text-slate-600">{result.domain} · trust score {result.riskScore}/100</p>
        </div>
      </div>

      {shown ? (
        <ul className="space-y-1.5">
          {shown.map((f) => <FindingRow key={`${f.category}:${f.label}:${f.detail}`} f={f} />)}
        </ul>
      ) : (
        <div className="space-y-3">
          {groups.map(([cat, fs]) => (
            <div key={cat}>
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{cat}</p>
              <ul className="space-y-1.5">{fs.map((f) => <FindingRow key={`${f.category}:${f.label}:${f.detail}`} f={f} />)}</ul>
            </div>
          ))}
        </div>
      )}

      {action}

      {!compact && (
        <p className="text-[11px] text-slate-500">
          Checks run: address & SSL · {result.checks.rdap ? "domain age (RDAP)" : "domain age unavailable"} ·{" "}
          {result.checks.safeBrowsingStatus === "ok"
            ? "Google Safe Browsing"
            : result.checks.safeBrowsingStatus === "error"
              ? "Safe Browsing error"
              : "Safe Browsing off (no key)"} ·{" "}
          {result.checks.storefront ? "storefront audit" : "storefront not loaded"}
          {result.checks.ai ? " · Claude AI audit" : ""}. A score is a guide, not a guarantee.
        </p>
      )}
      {!compact && result.checks.safeBrowsingStatus === "error" && result.checks.safeBrowsingError && (
        <p className="rounded-lg bg-white/70 p-2 text-[11px] text-rose-700">Safe Browsing: {result.checks.safeBrowsingError}</p>
      )}
    </div>
  );
}

function FindingRow({ f }: { f: ScanResult["findings"][number] }) {
  const Icon = f.severity === "good" ? CheckCircle2 : f.severity === "bad" ? XCircle : f.severity === "warn" ? AlertTriangle : Info;
  const color = f.severity === "good" ? "text-emerald-600" : f.severity === "bad" ? "text-rose-600" : f.severity === "warn" ? "text-amber-600" : "text-slate-400";
  return (
    <li className="flex gap-2 text-sm">
      <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", color)} />
      <span>
        <span className="font-medium text-slate-900">{f.label}</span>
        <span className="text-slate-600"> · {f.detail}</span>
      </span>
    </li>
  );
}
