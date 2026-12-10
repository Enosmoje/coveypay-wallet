"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Archive, ArchiveRestore, Check, Copy, CopyCheck, Eye, EyeOff, Flame, Globe2, Lock, Plus, RefreshCcw, ShieldCheck, ShoppingCart, Snowflake } from "lucide-react";
import { ReplaceCardDialog } from "@/components/wallet/ReplaceCardDialog";
import { Badge, Button, Card, Slider, Switch } from "@/components/ui";
import { useWallet } from "@/components/wallet/WalletProvider";
import { VirtualCardView, type Revealed } from "@/components/wallet/VirtualCardView";
import { BurnableCardDialog } from "@/components/wallet/BurnableCardDialog";
import { centsToZar } from "@/lib/money";
import { STANDARD_LIMIT_MAX_CENTS } from "@/lib/wallet/rules";
import { cn } from "@/lib/cn";

const REVEAL_MS = 30_000;

export function CardsManager() {
  const { data, act, stepUp, toast, setCheckoutOpen } = useWallet();
  const params = useSearchParams();
  const router = useRouter();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [revealed, setRevealed] = useState<Record<string, Revealed>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [limit, setLimit] = useState<number | null>(null);
  const [newOpen, setNewOpen] = useState(false);
  const [preset, setPreset] = useState<{ domain?: string; cap?: number }>({});
  const [copied, setCopied] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [replaceOpen, setReplaceOpen] = useState(false);

  // Deep links: ?new=single[&lock=domain&cap=cents]
  useEffect(() => {
    if (params.get("new") === "single") {
      setPreset({ domain: params.get("lock") || undefined, cap: Number(params.get("cap")) || undefined });
      setNewOpen(true);
      router.replace("/dashboard/cards");
    }
  }, [params, router]);

  const cards = data?.cards ?? [];
  const archivedCount = cards.filter((c) => c.archivedAt).length;
  const visible = [...cards]
    .filter((c) => (showArchived ? !!c.archivedAt : !c.archivedAt))
    .sort((a, b) => rank(a.status) - rank(b.status) || b.createdAt - a.createdAt);
  const selected = visible.find((c) => c.id === selectedId) ?? visible[0];

  useEffect(() => {
    setLimit(null);
  }, [selected?.id]);

  if (!data) return <div className="h-64 animate-pulse rounded-3xl bg-white/60" />;
  if (!selected) {
    // e.g. the archive is empty after restoring the last card
    if (showArchived) setTimeout(() => setShowArchived(false), 0);
    return <div className="h-64 animate-pulse rounded-3xl bg-white/60" />;
  }
  const rev = revealed[selected.id] ?? null;
  const single = selected.cardType === "SINGLE_USE";
  const burned = selected.status === "BURNED";

  async function reveal() {
    if (rev) {
      setRevealed((r) => ({ ...r, [selected.id]: null }));
      return;
    }
    setBusy("reveal");
    try {
      let r = await act<{ pan?: string; cvv?: string; expiry?: string; name?: string; stepUp?: boolean; reasons?: string[] }>("reveal", { cardId: selected.id });
      if (r.stepUp) {
        const ok = await stepUp(r.reasons ?? ["Showing full card details"]);
        if (!ok) return;
        r = await act("reveal", { cardId: selected.id });
      }
      if (r.pan) {
        const id = selected.id;
        setRevealed((x) => ({ ...x, [id]: { pan: r.pan!, cvv: r.cvv!, expiry: r.expiry!, name: r.name } }));
        setTimeout(() => setRevealed((x) => ({ ...x, [id]: null })), REVEAL_MS);
      }
    } catch (e) {
      toast((e as Error).message, "err");
    } finally {
      setBusy(null);
    }
  }

  async function update(patch: Record<string, unknown>, msg: string) {
    setBusy(Object.keys(patch)[0]);
    try {
      // Unfreezing asks for a fingerprint / face scan first (the server insists).
      let r = await act<{ stepUp?: boolean; reasons?: string[] }>("updateCard", { cardId: selected.id, ...patch });
      if (r.stepUp) {
        const ok = await stepUp(r.reasons ?? ["Confirming it's you"]);
        if (!ok) return;
        r = await act("updateCard", { cardId: selected.id, ...patch });
        if (r.stepUp) throw new Error("Verification didn't go through. Please try again.");
      }
      toast(msg);
    } catch (e) {
      toast((e as Error).message, "err");
    } finally {
      setBusy(null);
    }
  }

  async function archive(archived: boolean) {
    setBusy("archive");
    try {
      await act("archiveCard", { cardId: selected.id, archived });
      toast(archived ? "Card archived" : "Card moved back to your list");
      setSelectedId(null);
    } catch (e) {
      toast((e as Error).message, "err");
    } finally {
      setBusy(null);
    }
  }

  function copy(text: string, what: string) {
    void navigator.clipboard?.writeText(text);
    setCopied(what);
    setTimeout(() => setCopied(null), 1500);
  }

  const spentPct = Math.min(100, (selected.spentMonthCents / selected.spendLimitZarCents) * 100);
  const limitShown = limit ?? selected.spendLimitZarCents;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold">{showArchived ? "Archived cards" : "Virtual cards"}</h1>
          {(archivedCount > 0 || showArchived) && (
            <button onClick={() => { setShowArchived((v) => !v); setSelectedId(null); }} className="text-xs font-medium text-lagoon-700 underline">
              {showArchived ? "← Back to my cards" : `Archived (${archivedCount})`}
            </button>
          )}
        </div>
        <Button variant="amber" size="sm" onClick={() => { setPreset({}); setNewOpen(true); }}>
          <Plus className="h-4 w-4" /> Single-use card <ShieldCheck className="h-3.5 w-3.5 opacity-70" />
        </Button>
      </div>

      {/* card rail */}
      <div className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-[12%] pb-2 pt-1 sm:px-[calc(50%-160px)] md:mx-0 md:grid md:grid-cols-3 md:overflow-visible md:px-0">
        {visible.map((c) => (
          <div key={c.id} className="w-full max-w-[320px] shrink-0 snap-center sm:w-[320px] md:w-auto md:max-w-none">
            <VirtualCardView
              card={c}
              holder={data.wallet.ownerName}
              revealed={revealed[c.id]}
              selected={c.id === selected.id}
              onClick={() => setSelectedId(c.id)}
            />
          </div>
        ))}
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="min-w-0 space-y-5 p-5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="mr-auto font-semibold">{selected.label}</h2>
            <Badge tone={single ? "amber" : "slate"}>{single ? "SINGLE_USE" : "STANDARD"}</Badge>
            <Badge tone={selected.status === "ACTIVE" ? "emerald" : selected.status === "FROZEN" ? "sky" : "rose"}>{selected.status}</Badge>
          </div>

          {rev ? (
            <div className="space-y-1 rounded-2xl border border-mist-deep bg-mist/60 p-3">
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Card details</p>
              {[
                ["Name on card", (rev.name ?? data.wallet.ownerName).toUpperCase(), (rev.name ?? data.wallet.ownerName).toUpperCase(), false],
                ["Card number", rev.pan, rev.pan.replace(/(\d{4})(?=\d)/g, "$1 "), true],
                ["Expiry date", rev.expiry, rev.expiry, true],
                ["Security code (CVV)", rev.cvv, rev.cvv, true],
              ].map(([k, raw, shown, mono]) => (
                <div key={k as string} className="flex min-w-0 items-center gap-2 rounded-lg bg-white px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs leading-tight text-slate-500">{k}</p>
                    <p className={`mt-0.5 font-semibold text-slate-900 ${mono ? "whitespace-nowrap font-mono text-[clamp(12.5px,4vw,15px)] tracking-wide" : "break-words text-sm"}`}>{shown}</p>
                  </div>
                  <button onClick={() => copy(raw as string, k as string)} className="rounded-lg p-1.5 text-slate-500 hover:bg-mist" aria-label={`Copy ${k}`}>
                    {copied === k ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
                  </button>
                </div>
              ))}
              <div className="flex items-center justify-between pt-1">
                <p className="text-[11px] text-slate-400">Simulated numbers · hides in 30 seconds</p>
                <button
                  onClick={() =>
                    copy(`Name: ${(rev.name ?? data.wallet.ownerName).toUpperCase()}\nCard: ${rev.pan}\nExpiry: ${rev.expiry}\nCVV: ${rev.cvv}`, "all")
                  }
                  className="flex items-center gap-1 text-xs font-medium text-lagoon-700"
                >
                  {copied === "all" ? <Check className="h-3.5 w-3.5" /> : <CopyCheck className="h-3.5 w-3.5" />} Copy all
                </button>
              </div>
            </div>
          ) : null}

          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" onClick={reveal} loading={busy === "reveal"} disabled={burned}>
              {rev ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              {rev ? "Hide details" : "Show card details"}
            </Button>
            <Button
              variant="outline"
              disabled={burned || selected.status === "FROZEN"}
              onClick={() => setCheckoutOpen(true, { cardId: selected.id, merchantUrl: selected.lockedDomain ? `https://${selected.lockedDomain}` : undefined })}
            >
              <ShoppingCart className="h-4 w-4" /> Pay with it
            </Button>
          </div>

          {!burned ? (
            <div className="divide-y divide-slate-100">
              <Row
                icon={Snowflake}
                title="Freeze card"
                desc={selected.status === "FROZEN" ? "Unfreezing needs your fingerprint or a face scan." : "Blocks all payments until you unfreeze."}
              >
                <Switch
                  checked={selected.status === "FROZEN"}
                  disabled={busy === "frozen"}
                  onCheckedChange={(v) => update({ frozen: v }, v ? "Card frozen" : "Card unfrozen")}
                  aria-label="Freeze card"
                />
              </Row>
              <Row icon={Globe2} title="International (USD) spend" desc="Allow payments in US dollars.">
                <Switch
                  checked={selected.internationalEnabled}
                  disabled={busy === "internationalEnabled"}
                  onCheckedChange={(v) => update({ internationalEnabled: v }, v ? "USD payments on" : "USD payments off")}
                  aria-label="International spend"
                />
              </Row>
              {selected.cardType === "STANDARD" && (
                <Row icon={RefreshCcw} title="Replace card" desc="Used it somewhere shady? Get a new number, expiry and CVV.">
                  <Button variant="outline" size="sm" onClick={() => setReplaceOpen(true)} className="border-rose-200 text-rose-700 hover:bg-rose-50">
                    Replace
                  </Button>
                </Row>
              )}
              {selected.lockedDomain && (
                <Row icon={Lock} title="Store lock" desc={`Only works at ${selected.lockedDomain}`}>
                  <span />
                </Row>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <p className="flex items-center gap-2 rounded-xl bg-orange-50 p-3 text-sm text-orange-800">
                <Flame className="h-4 w-4 shrink-0" /> Used once and burned{selected.burnedAt ? ` on ${new Date(selected.burnedAt).toLocaleString("en-ZA")}` : ""}. It can never be charged again.
              </p>
              {selected.archivedAt ? (
                <Button variant="outline" className="w-full" loading={busy === "archive"} onClick={() => archive(false)}>
                  <ArchiveRestore className="h-4 w-4" /> Move back to my cards
                </Button>
              ) : (
                <Button variant="outline" className="w-full" loading={busy === "archive"} onClick={() => archive(true)}>
                  <Archive className="h-4 w-4" /> Archive card
                </Button>
              )}
              <p className="text-center text-[11px] text-slate-400">Archived cards stay in your transaction history.</p>
            </div>
          )}
        </Card>

        <Card className="space-y-4 p-5">
          <h2 className="font-semibold">{single ? "Spend cap" : "Monthly spend limit"}</h2>
          <div className="flex flex-wrap items-end justify-between gap-x-3">
            <p className="whitespace-nowrap text-3xl font-semibold tabular-nums">{centsToZar(limitShown)}</p>
            {!single && <p className="text-xs text-slate-500">{centsToZar(selected.spentMonthCents)} used this month</p>}
          </div>
          {!single && !burned && (
            <Slider
              min={1_000_00}
              max={STANDARD_LIMIT_MAX_CENTS}
              step={500_00}
              value={[limitShown]}
              onValueChange={([v]) => setLimit(v)}
              onValueCommit={([v]) => update({ limitCents: v }, `Monthly limit set to ${centsToZar(v)}`)}
            />
          )}
          <div>
            <div className="h-2 overflow-hidden rounded-full bg-slate-100">
              <div
                className={cn("h-full rounded-full", spentPct > 90 ? "bg-rose-500" : spentPct > 70 ? "bg-amber-500" : "bg-emerald-500")}
                style={{ width: `${single && burned ? 100 : spentPct}%` }}
              />
            </div>
            <p className="mt-1.5 text-xs text-slate-500">
              {single
                ? burned
                  ? "Cap used, card burned."
                  : "One payment up to this amount, then the card burns."
                : `${centsToZar(Math.max(0, selected.spendLimitZarCents - selected.spentMonthCents))} left this month`}
            </p>
          </div>
        </Card>
      </div>

      <ReplaceCardDialog
        card={selected}
        open={replaceOpen}
        onOpenChange={setReplaceOpen}
        onReplaced={(id) => {
          setRevealed({});
          setSelectedId(id);
        }}
      />

      <BurnableCardDialog
        open={newOpen}
        onOpenChange={setNewOpen}
        presetDomain={preset.domain}
        presetCapCents={preset.cap}
        onCreated={(id) => setSelectedId(id)}
      />
    </div>
  );
}

function rank(s: string) {
  return s === "ACTIVE" ? 0 : s === "FROZEN" ? 1 : 2;
}

function Row({ icon: Icon, title, desc, children }: { icon: typeof Snowflake; title: string; desc: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 py-3">
      <Icon className="h-5 w-5 shrink-0 text-slate-500" />
      <div className="flex-1">
        <p className="text-sm font-medium">{title}</p>
        <p className="text-xs text-slate-500">{desc}</p>
      </div>
      {children}
    </div>
  );
}
