"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Check, Copy, Eye, EyeOff, Flame, Globe2, Lock, Plus, ShoppingCart, Snowflake } from "lucide-react";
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

  // Deep links: ?new=single[&lock=domain&cap=cents]
  useEffect(() => {
    if (params.get("new") === "single") {
      setPreset({ domain: params.get("lock") || undefined, cap: Number(params.get("cap")) || undefined });
      setNewOpen(true);
      router.replace("/dashboard/cards");
    }
  }, [params, router]);

  const cards = data?.cards ?? [];
  const visible = [...cards].sort((a, b) => rank(a.status) - rank(b.status) || b.createdAt - a.createdAt);
  const selected = cards.find((c) => c.id === selectedId) ?? visible[0];

  useEffect(() => {
    setLimit(null);
  }, [selected?.id]);

  if (!data || !selected) return <div className="h-64 animate-pulse rounded-3xl bg-slate-200" />;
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
      let r = await act<{ pan?: string; cvv?: string; expiry?: string; stepUp?: boolean; reasons?: string[] }>("reveal", { cardId: selected.id });
      if (r.stepUp) {
        const ok = await stepUp(r.reasons ?? ["Showing full card details"]);
        if (!ok) return;
        r = await act("reveal", { cardId: selected.id });
      }
      if (r.pan) {
        const id = selected.id;
        setRevealed((x) => ({ ...x, [id]: { pan: r.pan!, cvv: r.cvv!, expiry: r.expiry! } }));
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
      await act("updateCard", { cardId: selected.id, ...patch });
      toast(msg);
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
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Virtual cards</h1>
        <Button variant="amber" size="sm" onClick={() => { setPreset({}); setNewOpen(true); }}>
          <Plus className="h-4 w-4" /> Single-use card
        </Button>
      </div>

      {/* card rail */}
      <div className="-mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-2 pt-1 md:mx-0 md:grid md:grid-cols-3 md:overflow-visible md:px-0">
        {visible.map((c) => (
          <div key={c.id} className="w-[82%] shrink-0 snap-start sm:w-[340px] md:w-auto">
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
        <Card className="space-y-5 p-5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="mr-auto font-semibold">{selected.label}</h2>
            <Badge tone={single ? "amber" : "slate"}>{single ? "SINGLE_USE" : "STANDARD"}</Badge>
            <Badge tone={selected.status === "ACTIVE" ? "emerald" : selected.status === "FROZEN" ? "sky" : "rose"}>{selected.status}</Badge>
          </div>

          {rev ? (
            <div className="space-y-2 rounded-xl bg-slate-50 p-3">
              {[
                ["Card number", rev.pan, rev.pan.replace(/(\d{4})(?=\d)/g, "$1 ")],
                ["Expiry", rev.expiry, rev.expiry],
                ["CVV", rev.cvv, rev.cvv],
              ].map(([k, raw, shown]) => (
                <div key={k} className="flex items-center justify-between gap-2">
                  <span className="text-xs text-slate-500">{k}</span>
                  <span className="ml-auto font-mono text-sm font-semibold">{shown}</span>
                  <button onClick={() => copy(raw, k)} className="rounded-lg p-1.5 text-slate-500 hover:bg-white" aria-label={`Copy ${k}`}>
                    {copied === k ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
                  </button>
                </div>
              ))}
              <p className="text-[11px] text-slate-400">Simulated test numbers. Hides automatically in 30 seconds.</p>
            </div>
          ) : null}

          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" onClick={reveal} loading={busy === "reveal"} disabled={burned}>
              {rev ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              {rev ? "Hide details" : "Reveal details"}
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
              <Row icon={Snowflake} title="Freeze card" desc="Blocks all payments until you unfreeze.">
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
              {selected.lockedDomain && (
                <Row icon={Lock} title="Store lock" desc={`Only works at ${selected.lockedDomain}`}>
                  <span />
                </Row>
              )}
            </div>
          ) : (
            <p className="flex items-center gap-2 rounded-xl bg-orange-50 p-3 text-sm text-orange-800">
              <Flame className="h-4 w-4" /> Used once and burned{selected.burnedAt ? ` on ${new Date(selected.burnedAt).toLocaleString("en-ZA")}` : ""}. It can never be charged again.
            </p>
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
