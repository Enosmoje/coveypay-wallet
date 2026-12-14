"use client";

import { use, useCallback, useEffect, useState } from "react";
import { Bell, BellRing, CheckCircle2, Clock, Loader2, MapPin, Phone, ShieldAlert, ShieldCheck, Siren, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui";
import { Disclaimer, Logo } from "@/components/Logo";
import { rememberGuardianLink } from "../links";

type Alert = {
  id: string;
  kind: "DURESS" | "ANOMALY" | "SAFE" | "TEST" | "PIN_LOCK" | "CHECKIN" | "RESPONSE";
  title: string;
  body: string;
  createdAt: number;
  location: { lat: number; lng: number; accuracyM: number | null; map: string } | null;
};
type View = {
  owner: string;
  /** Set when the alerts come from a partner bank's app through the Safety API. */
  brand?: string | null;
  contact: { name: string; relation: string | null };
  devices: number;
  pushAvailable: boolean;
  vapidKey: string | null;
  alerts: Alert[];
};

const ENDPOINT_KEY = "cp_guardian_endpoint";

function b64ToUint8(base64: string) {
  const pad = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

const when = (ts: number) =>
  new Intl.DateTimeFormat("en-ZA", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Johannesburg" }).format(ts);

const STYLE: Record<Alert["kind"], { box: string; icon: React.ReactNode; label: string }> = {
  DURESS: { box: "border-rose-300 bg-rose-50", icon: <ShieldAlert className="h-5 w-5 text-rose-700" aria-hidden />, label: "Emergency" },
  PIN_LOCK: { box: "border-amber-300 bg-amber-50", icon: <TriangleAlert className="h-5 w-5 text-amber-700" aria-hidden />, label: "Warning" },
  CHECKIN: { box: "border-rose-300 bg-rose-50", icon: <Clock className="h-5 w-5 text-rose-700" aria-hidden />, label: "Missed check-in" },
  ANOMALY: { box: "border-amber-300 bg-amber-50", icon: <TriangleAlert className="h-5 w-5 text-amber-700" aria-hidden />, label: "Unusual spending" },
  RESPONSE: { box: "border-sky-300 bg-sky-50", icon: <Siren className="h-5 w-5 text-sky-700" aria-hidden />, label: "Response update" },
  SAFE: { box: "border-emerald-300 bg-emerald-50", icon: <CheckCircle2 className="h-5 w-5 text-emerald-700" aria-hidden />, label: "All clear" },
  TEST: { box: "border-slate-200 bg-white", icon: <Bell className="h-5 w-5 text-slate-600" aria-hidden />, label: "Test" },
};

/**
 * The safety contact's page. Opened from the private link the wallet owner
 * shared, and from alert notifications. No account needed.
 */
export default function GuardianPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const [view, setView] = useState<View | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [thisPhone, setThisPhone] = useState(false);

  const load = useCallback(async () => {
    const r = await fetch(`/api/guardian?t=${encodeURIComponent(token)}`, { cache: "no-store" });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      setErr(j.error ?? "Couldn't load the alerts.");
      return;
    }
    setErr(null);
    setView(j);
    rememberGuardianLink(token, j.owner);
  }, [token]);

  useEffect(() => {
    void load();
    const t = setInterval(load, 20_000);
    try {
      setThisPhone(!!localStorage.getItem(`${ENDPOINT_KEY}:${token.slice(0, 8)}`));
    } catch {}
    return () => clearInterval(t);
  }, [load, token]);

  async function turnOn() {
    if (!view?.vapidKey) return;
    setBusy(true);
    setMsg(null);
    try {
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
        throw new Error("This browser can't show alerts. On iPhone, tap Share › Add to Home Screen, open it from there, then try again.");
      }
      const p = await Notification.requestPermission();
      if (p !== "granted") throw new Error("Notifications were blocked. Allow them for this site in your phone's settings.");
      const reg = (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.register("/sw.js"));
      await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToUint8(view.vapidKey) }));
      const r = await fetch("/api/guardian", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ t: token, op: "subscribe", subscription: sub.toJSON() }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "Couldn't turn on alerts.");
      setView(j);
      localStorage.setItem(`${ENDPOINT_KEY}:${token.slice(0, 8)}`, sub.endpoint);
      setThisPhone(true);
      setMsg("Alerts are on for this phone.");
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (err) {
    return (
      <main className="mx-auto max-w-md space-y-4 p-5">
        <Logo />
        <p role="alert" className="rounded-2xl bg-white p-4 text-sm text-slate-700">{err}</p>
      </main>
    );
  }
  if (!view) {
    return (
      <main className="grid min-h-dvh place-items-center">
        <Loader2 className="h-6 w-6 animate-spin text-slate-500" aria-label="Loading" />
      </main>
    );
  }

  // Response updates (dispatched, on scene…) keep the emergency banner up until the incident is closed.
  const closedByResponder = view.alerts[0]?.kind === "RESPONSE" && /incident is closed$/.test(view.alerts[0].title);
  const latest = closedByResponder ? undefined : view.alerts.find((a) => a.kind !== "RESPONSE");
  const danger = latest && (latest.kind === "DURESS" || latest.kind === "PIN_LOCK") && Date.now() - latest.createdAt < 12 * 60 * 60 * 1000;
  const lastPlace = view.alerts.find((a) => a.location)?.location;
  const missed = latest?.kind === "CHECKIN";

  return (
    <div className="min-h-dvh bg-mist">
      <header className="weave relative bg-gradient-to-r from-navy-900 via-navy-800 to-navy-700">
        <div className="mx-auto flex h-14 max-w-md items-center px-4">
          <Logo dark href={`/guardian/${token}`} />
        </div>
      </header>

      <main className="mx-auto max-w-md space-y-4 px-4 py-5">
        <div>
          {view.brand && (
            <p className="mb-1 text-xs font-medium uppercase tracking-wide text-slate-500">
              Protected by {view.brand} · powered by CoveyPay Safety
            </p>
          )}
          <h1 className="text-2xl font-semibold text-slate-900">Safety alerts for {view.owner}</h1>
          <p className="mt-1 text-sm text-slate-600">
            {view.contact.name}, {view.owner} chose you as a safety contact{view.contact.relation ? ` (${view.contact.relation})` : ""}. You&apos;ll be alerted if {view.owner} uses the
            secret Safety PIN{view.brand ? "" : ", doesn't open the app for the days they chose"}, or if {view.brand ? `their ${view.brand} account` : "the wallet"} shows spending that looks forced.
          </p>
        </div>

        {missed && (
          <section aria-labelledby="missed" className="space-y-3 rounded-2xl border-2 border-rose-400 bg-rose-50 p-4" role="alert">
            <h2 id="missed" className="flex items-center gap-2 text-lg font-semibold text-rose-900">
              <Clock className="h-6 w-6" aria-hidden /> {view.owner} hasn&apos;t checked in
            </h2>
            <ol className="list-decimal space-y-1 pl-5 text-sm text-rose-950">
              <li>
                <strong>Try to reach {view.owner}</strong>, and people they&apos;re likely to be with (family, work, friends).
              </li>
              <li>If nobody has heard from {view.owner}, report it to the police on 10111 (or 112 from a cellphone). You don&apos;t have to wait 24 hours.</li>
              <li>Give them the time {view.owner} was last active{lastPlace ? " and the last known location below" : ""}.</li>
              <li>If {view.owner} opens CoveyPay again, you&apos;ll get a message here.</li>
            </ol>
            <div className="flex flex-wrap gap-2">
              <a href="tel:10111" className="inline-flex h-11 items-center gap-2 rounded-xl bg-rose-700 px-4 font-semibold text-white">
                <Phone className="h-4 w-4" aria-hidden /> Call SAPS 10111
              </a>
              {lastPlace && (
                <a href={lastPlace.map} target="_blank" rel="noreferrer noopener" className="inline-flex h-11 items-center gap-2 rounded-xl border border-rose-300 bg-white px-4 font-semibold text-rose-800">
                  <MapPin className="h-4 w-4" aria-hidden /> Open last known location
                </a>
              )}
            </div>
          </section>
        )}

        {danger && (
          <section aria-labelledby="now" className="space-y-3 rounded-2xl border-2 border-rose-400 bg-rose-50 p-4" role="alert">
            <h2 id="now" className="flex items-center gap-2 text-lg font-semibold text-rose-900">
              <ShieldAlert className="h-6 w-6" aria-hidden /> {view.owner} may be in danger now
            </h2>
            <ol className="list-decimal space-y-1 pl-5 text-sm text-rose-950">
              <li>
                <strong>Don&apos;t phone or message {view.owner}.</strong> Someone may be watching the phone.
              </li>
              <li>Call the police on 10111 (or 112 from a cellphone). Read them the alert and the location below.</li>
              <li>Keep this page open: it updates by itself every 20 seconds.</li>
            </ol>
            <div className="flex flex-wrap gap-2">
              <a href="tel:10111" className="inline-flex h-11 items-center gap-2 rounded-xl bg-rose-700 px-4 font-semibold text-white">
                <Phone className="h-4 w-4" aria-hidden /> Call SAPS 10111
              </a>
              {lastPlace && (
                <a href={lastPlace.map} target="_blank" rel="noreferrer noopener" className="inline-flex h-11 items-center gap-2 rounded-xl border border-rose-300 bg-white px-4 font-semibold text-rose-800">
                  <MapPin className="h-4 w-4" aria-hidden /> Open last location
                </a>
              )}
            </div>
          </section>
        )}

        <section aria-labelledby="notif" className="space-y-2 rounded-2xl border border-mist-deep bg-white p-4">
          <h2 id="notif" className="flex items-center gap-2 font-semibold text-slate-900">
            <BellRing className="h-5 w-5 text-lagoon-700" aria-hidden /> Alerts on this phone
          </h2>
          {!view.pushAvailable ? (
            <p className="text-sm text-slate-600">Phone notifications aren&apos;t set up on this server yet. Keep this page saved and check it if you&apos;re worried.</p>
          ) : thisPhone ? (
            <p className="flex items-center gap-2 text-sm text-emerald-800">
              <ShieldCheck className="h-4 w-4" aria-hidden /> On. You&apos;ll get a notification the moment something happens.
            </p>
          ) : (
            <>
              <p className="text-sm text-slate-600">Turn on notifications so an emergency reaches you straight away, even when this page is closed.</p>
              <Button variant="teal" size="lg" className="w-full" loading={busy} onClick={turnOn}>
                <Bell className="h-5 w-5" aria-hidden /> Turn on alerts
              </Button>
            </>
          )}
          {msg && <p className="text-sm text-slate-700" role="status">{msg}</p>}
          <p className="text-xs text-slate-500">
            {view.devices} {view.devices === 1 ? "phone has" : "phones have"} alerts on for you. Bookmark this page or add it to your home screen.
          </p>
        </section>

        <section aria-labelledby="hist" className="space-y-2">
          <h2 id="hist" className="font-semibold text-slate-900">Alerts</h2>
          {view.alerts.length === 0 ? (
            <p className="rounded-2xl border border-mist-deep bg-white p-4 text-sm text-slate-600">No alerts yet. That&apos;s good news.</p>
          ) : (
            <ul className="space-y-2">
              {view.alerts.map((a) => {
                const st = STYLE[a.kind];
                return (
                  <li key={a.id} className={`rounded-2xl border p-3 ${st.box}`}>
                    <div className="flex items-start gap-2">
                      {st.icon}
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                          {st.label} · {when(a.createdAt)}
                        </p>
                        <p className="font-semibold text-slate-900">{a.title}</p>
                        <p className="mt-0.5 text-sm text-slate-700">{a.body}</p>
                        {a.location && (
                          <a href={a.location.map} target="_blank" rel="noreferrer noopener" className="mt-1 inline-flex items-center gap-1 text-sm font-medium text-lagoon-700 underline">
                            <MapPin className="h-4 w-4" aria-hidden /> Location{a.location.accuracyM ? ` (within ${a.location.accuracyM} m)` : ""}
                          </a>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <p className="text-xs text-slate-500">This link is private to you. Don&apos;t forward it. If you lose it, ask {view.owner} for a new one.</p>
        <Disclaimer />
      </main>
    </div>
  );
}
