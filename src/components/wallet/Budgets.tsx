"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Lock, PiggyBank, Plus, Target, Trash2 } from "lucide-react";
import { Badge, Button, Card, Dialog, DialogContent, Input, Label, Switch } from "@/components/ui";
import { useWallet } from "./WalletProvider";
import { centsToZar, parseToCents } from "@/lib/money";
import type { WalletSnapshot } from "@/lib/wallet/client";
import type { Budget } from "@/lib/wallet/types";
import { cn } from "@/lib/cn";

// Keep in sync with BUDGET_CATEGORIES in engine.ts (that file is server-only).
const CATEGORIES = ["Groceries & food", "Shopping", "Entertainment", "Travel", "Software", "Airtime & data", "In-store", "Online purchase"];
const ALL = "ALL";
const label = (c: string) => (c === ALL ? "All spending" : c);

const sast = () => new Date(Date.now() + 2 * 3600_000);
const thisMonth = () => sast().toISOString().slice(0, 7);
function daysLeft() {
  const d = sast();
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  return last - d.getUTCDate() + 1;
}

/** Month-to-date spend counted toward a budget. */
export function spentFor(data: WalletSnapshot, category: string) {
  const c = data.wallet.counters;
  if (c.monthKey !== thisMonth()) return 0;
  return category === ALL ? c.monthCents : (c.categoryMonth?.[category] ?? 0);
}

type Row = Budget & { spent: number; pct: number };

export function budgetRows(data: WalletSnapshot): Row[] {
  return (data.settings.budgets ?? [])
    .map((b) => {
      const spent = spentFor(data, b.category);
      return { ...b, spent, pct: (spent / b.limitCents) * 100 };
    })
    .sort((a, b) => (a.category === ALL ? -1 : b.category === ALL ? 1 : b.pct - a.pct));
}

const tone = (pct: number) => (pct >= 100 ? "rose" : pct >= 80 ? "amber" : "emerald");
const bar = { rose: "bg-rose-500", amber: "bg-amber-500", emerald: "bg-emerald-500" } as const;

/** Budgets card for the Spending page. */
export function BudgetsCard() {
  const { data } = useWallet();
  const [edit, setEdit] = useState<Budget | "new" | null>(null);
  if (!data) return null;
  const rows = budgetRows(data);
  const left = daysLeft();

  return (
    <Card className="p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-semibold">
          <Target className="h-4 w-4 text-lagoon-600" /> Monthly budgets
        </h2>
        <Button size="sm" variant="teal" className="shrink-0" onClick={() => setEdit("new")}>
          <Plus className="h-4 w-4" /> Add budget
        </Button>
      </div>

      {rows.length === 0 ? (
        <div className="rounded-xl bg-mist p-4 text-center text-sm text-slate-600">
          <PiggyBank className="mx-auto mb-2 h-8 w-8 text-lagoon-600" />
          Set a monthly limit for a category (like R 2,000 on Entertainment) or for all your spending. We&apos;ll warn you at 80% and 100%.
        </div>
      ) : (
        <ul className="space-y-4">
          {rows.map((r) => {
            const t = tone(r.pct);
            const remaining = r.limitCents - r.spent;
            return (
              <li key={r.category}>
                <button className="w-full text-left" onClick={() => setEdit(r)} aria-label={`Edit ${label(r.category)} budget`}>
                  <div className="mb-1 flex items-center justify-between gap-2 text-sm">
                    <span className="flex items-center gap-1.5 font-medium text-slate-800">
                      {label(r.category)}
                      {r.strict && (
                        <Badge tone="slate">
                          <Lock className="h-3 w-3" /> Strict
                        </Badge>
                      )}
                    </span>
                    <span className="tabular-nums text-slate-900">
                      {centsToZar(r.spent)} <span className="text-slate-400">/ {centsToZar(r.limitCents)}</span>
                    </span>
                  </div>
                  <div className="h-2.5 overflow-hidden rounded-full bg-slate-100">
                    <div className={cn("h-full rounded-full", bar[t])} style={{ width: `${Math.min(100, Math.max(1, r.pct))}%` }} />
                  </div>
                  <p className={cn("mt-1 flex items-center gap-1 text-xs", t === "rose" ? "text-rose-700" : t === "amber" ? "text-amber-700" : "text-slate-500")}>
                    {t !== "emerald" && <AlertTriangle className="h-3.5 w-3.5" />}
                    {remaining >= 0
                      ? `${centsToZar(remaining)} left · ${left} day${left === 1 ? "" : "s"} to go · about ${centsToZar(Math.floor(remaining / left))} a day`
                      : `${centsToZar(-remaining)} over budget${r.strict ? " · new payments here are declined" : ""}`}
                  </p>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <BudgetDialog
        budget={edit === "new" ? null : edit}
        open={edit !== null}
        onOpenChange={(v) => !v && setEdit(null)}
        taken={rows.map((r) => r.category)}
      />
    </Card>
  );
}

function BudgetDialog({ budget, open, onOpenChange, taken }: { budget: Budget | null; open: boolean; onOpenChange: (v: boolean) => void; taken: string[] }) {
  const { data, act, toast } = useWallet();
  const [category, setCategory] = useState(ALL);
  const [amount, setAmount] = useState("");
  const [strict, setStrict] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const choices = [ALL, ...CATEGORIES].filter((c) => c === budget?.category || !taken.includes(c));

  useEffect(() => {
    if (!open) return;
    setErr(null);
    setCategory(budget?.category ?? choices[0] ?? ALL);
    setAmount(budget ? String(budget.limitCents / 100) : "2000");
    setStrict(budget?.strict ?? false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, budget]);

  const cents = parseToCents(amount);
  const spent = data ? spentFor(data, category) : 0;

  async function save() {
    if (cents === null) return;
    setBusy(true);
    setErr(null);
    try {
      await act("setBudget", { category, limitCents: cents, strict });
      toast(`${label(category)} budget saved`);
      onOpenChange(false);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!budget) return;
    setBusy(true);
    try {
      await act("removeBudget", { category: budget.category });
      toast(`${label(budget.category)} budget removed`);
      onOpenChange(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={budget ? `Edit ${label(budget.category)} budget` : "New monthly budget"} description="Resets on the 1st of every month.">
        <div className="space-y-4">
          {!budget && (
            <div>
              <Label htmlFor="bud-cat">Category</Label>
              <select id="bud-cat" value={category} onChange={(e) => setCategory(e.target.value)} className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-base sm:text-sm">
                {choices.map((c) => (
                  <option key={c} value={c}>
                    {label(c)}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div>
            <Label htmlFor="bud-amt">Monthly limit (ZAR)</Label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500">R</span>
              <Input id="bud-amt" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className="pl-7 text-lg font-semibold" />
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              {[500, 1000, 2000, 5000, 10000].map((v) => (
                <button key={v} type="button" onClick={() => setAmount(String(v))} className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-200">
                  {centsToZar(v * 100)}
                </button>
              ))}
            </div>
            <p className="mt-2 text-xs text-slate-500">
              Spent on {label(category).toLowerCase()} so far this month: <strong>{centsToZar(spent)}</strong>
            </p>
          </div>
          <label className="flex items-start gap-3 rounded-xl border border-slate-200 p-3">
            <div className="flex-1">
              <p className="text-sm font-medium text-slate-900">Strict budget</p>
              <p className="text-xs text-slate-500">Decline payments that would go over. Off = warnings only (at 80% and 100%).</p>
            </div>
            <Switch checked={strict} onCheckedChange={setStrict} aria-label="Strict budget" />
          </label>
          {err && <p className="text-sm text-rose-600">{err}</p>}
          <div className={cn("grid gap-2", budget ? "grid-cols-2" : "grid-cols-1")}>
            {budget && (
              <Button variant="outline" onClick={remove} disabled={busy} className="border-rose-200 text-rose-700 hover:bg-rose-50">
                <Trash2 className="h-4 w-4" /> Remove
              </Button>
            )}
            <Button variant="teal" onClick={save} loading={busy} disabled={cents === null}>
              Save budget
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Small warning on the wallet home when a budget is at 80% or more. */
export function BudgetWarning() {
  const { data } = useWallet();
  if (!data) return null;
  const hot = budgetRows(data).filter((r) => r.pct >= 80);
  if (!hot.length) return null;
  const worst = hot[0].category === ALL && hot.length > 1 ? hot[1] : hot[0];
  const over = worst.pct >= 100;
  return (
    <Link
      href="/dashboard/spending"
      className={cn(
        "flex items-center gap-3 rounded-2xl border p-3 text-sm",
        over ? "border-rose-200 bg-rose-50 text-rose-900" : "border-amber-200 bg-amber-50 text-amber-900",
      )}
    >
      <AlertTriangle className={cn("h-5 w-5 shrink-0", over ? "text-rose-600" : "text-amber-600")} />
      <span className="flex-1">
        {over ? "Over" : `${Math.round(worst.pct)}% of`} your {label(worst.category).toLowerCase()} budget
        {hot.length > 1 ? ` (+${hot.length - 1} more)` : ""}: {centsToZar(worst.spent)} of {centsToZar(worst.limitCents)}
      </span>
      <span className="text-xs font-medium underline">View</span>
    </Link>
  );
}
