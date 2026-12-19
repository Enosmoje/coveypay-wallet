"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ShieldAlert, ShieldCheck, Unlock } from "lucide-react";
import { Button } from "@/components/ui";

type Event = { id: number; at: string; source: string; kind: string; detail: string | null; actor: string | null; ip: string | null; user_agent: string | null };
type Block = { at: string; reason: string | null; expires_at: string | null };

const KIND: Record<string, string> = {
  decoy_function: "Decoy database function",
  honeytoken: "Read fake credentials",
  honeytoken_used: "Used the canary API key",
  decoy_route: "Decoy API route",
};
const when = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat("en-ZA", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Johannesburg" }).format(Date.parse(iso)) : "";

export function SecurityPanel({ events, actors, ips }: { events: Event[]; actors: (Block & { actor: string })[]; ips: (Block & { ip: string })[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function lift(action: "unblock_ip" | "unblock_account", value: string) {
    setBusy(value);
    setErr(null);
    const r = await fetch("/api/admin/security", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, value }) });
    const j = await r.json().catch(() => ({}));
    setBusy(null);
    if (!r.ok) return setErr(j.error ?? "Couldn't unblock.");
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold text-slate-900">
          <ShieldAlert className="h-6 w-6 text-rose-600" aria-hidden /> Security tripwires
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Decoys nobody legitimate ever touches. A trip blocks the IP for 24 hours (public pages only) and a signed-in account until you lift it. Blocked
          callers just see slow &ldquo;try again&rdquo; errors. Safety PIN, guardian and check-in alerts are never blocked.
        </p>
      </div>
      {err && (
        <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">
          {err}
        </p>
      )}

      <section aria-labelledby="ba" className="rounded-2xl border border-mist-deep bg-white p-4 shadow-sm">
        <h2 id="ba" className="text-sm font-semibold uppercase tracking-wide text-slate-500">
          Blocked accounts · {actors.length}
        </h2>
        {actors.length === 0 ? (
          <p className="mt-2 flex items-center gap-2 text-sm text-emerald-700">
            <ShieldCheck className="h-4 w-4" aria-hidden /> None
          </p>
        ) : (
          <ul className="mt-2 divide-y divide-mist-deep">
            {actors.map((a) => (
              <li key={a.actor} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div className="min-w-0">
                  <p className="break-all font-mono text-xs text-slate-900">{a.actor}</p>
                  <p className="text-xs text-slate-600">
                    {a.reason} · {when(a.at)}
                  </p>
                </div>
                <Button size="sm" variant="outline" onClick={() => void lift("unblock_account", a.actor)} loading={busy === a.actor} disabled={!!busy}>
                  <Unlock className="h-4 w-4" aria-hidden /> Unblock
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="bi" className="rounded-2xl border border-mist-deep bg-white p-4 shadow-sm">
        <h2 id="bi" className="text-sm font-semibold uppercase tracking-wide text-slate-500">
          Blocked IP addresses (24 hours) · {ips.length}
        </h2>
        {ips.length === 0 ? (
          <p className="mt-2 flex items-center gap-2 text-sm text-emerald-700">
            <ShieldCheck className="h-4 w-4" aria-hidden /> None
          </p>
        ) : (
          <ul className="mt-2 divide-y divide-mist-deep">
            {ips.map((b) => (
              <li key={b.ip} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div className="min-w-0">
                  <p className="break-all font-mono text-xs text-slate-900">{b.ip}</p>
                  <p className="text-xs text-slate-600">
                    {b.reason} · until {when(b.expires_at)}
                  </p>
                </div>
                <Button size="sm" variant="outline" onClick={() => void lift("unblock_ip", b.ip)} loading={busy === b.ip} disabled={!!busy}>
                  <Unlock className="h-4 w-4" aria-hidden /> Unblock
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="ev" className="rounded-2xl border border-mist-deep bg-white p-4 shadow-sm">
        <h2 id="ev" className="text-sm font-semibold uppercase tracking-wide text-slate-500">
          Recent trips · {events.length}
        </h2>
        {events.length === 0 ? (
          <p className="mt-2 text-sm text-slate-600">Nothing yet.</p>
        ) : (
          <ul className="mt-2 divide-y divide-mist-deep">
            {events.map((e) => (
              <li key={e.id} className="py-2 text-sm">
                <p className="font-medium text-slate-900">
                  {KIND[e.kind] ?? e.kind} <span className="font-normal text-slate-600">· {e.detail}</span>
                </p>
                <p className="break-all text-xs text-slate-600">
                  {when(e.at)} · {e.source} · IP {e.ip ?? "?"}
                  {e.actor ? ` · account ${e.actor}` : ""}
                  {e.user_agent ? ` · ${e.user_agent}` : ""}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
