"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Clock, CreditCard, KeyRound, MapPin, Pause, Play, Radio, ShieldAlert, Siren, TriangleAlert } from "lucide-react";
import { Button, Input } from "@/components/ui";

type Point = { lat: number; lng: number; accuracy_m: number | null; at: string };
type Entry = { at: string; event: string; text: string; by: "coveypay" | "partner" };
type Incident = {
  id: string;
  type: "DURESS" | "CHECKIN_MISSED" | "ANOMALY";
  status: "open" | "acknowledged" | "dispatched" | "on_scene" | "closed";
  title: string;
  customer: { ref: string; first_name: string };
  last_location: Point | null;
  location_trail: Point[];
  timeline: Entry[];
  responder: { name: string | null; reference: string | null } | null;
  outcome: string | null;
  created_at: string;
  updated_at: string;
};

const KEY_STORE = "cp-sandbox-key";
const POLL_MS = 8_000;
const IDLE_PAUSE_MS = 20 * 60_000;
const STEPS: Incident["status"][] = ["open", "acknowledged", "dispatched", "on_scene", "closed"];
const STEP_LABEL: Record<Incident["status"], string> = { open: "New", acknowledged: "Acknowledged", dispatched: "Dispatched", on_scene: "On scene", closed: "Closed" };
const TYPE_LABEL: Record<Incident["type"], string> = { DURESS: "Safety PIN", CHECKIN_MISSED: "Missed check-in", ANOMALY: "Unusual spending" };
const OUTCOMES = [
  ["safe", "Person is safe"],
  ["false_alarm", "False alarm"],
  ["referred_to_saps", "Handed to SAPS"],
  ["other", "Other"],
] as const;

const clock = (iso: string) =>
  new Intl.DateTimeFormat("en-ZA", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "Africa/Johannesburg" }).format(Date.parse(iso));
const mapUrl = (p: Point) => `https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lng}#map=16/${p.lat}/${p.lng}`;
const rid = () => Math.random().toString(36).slice(2, 10);

// Demo places in Johannesburg for the simulated phone.
const ROUTE = [
  { lat: -26.1076, lng: 28.0567, accuracy_m: 20 }, // Sandton
  { lat: -26.1452, lng: 28.0436, accuracy_m: 30 }, // Rosebank
  { lat: -26.1952, lng: 28.0341, accuracy_m: 25 }, // Braamfontein
];

export function ControlRoom() {
  const [key, setKeyState] = useState("");
  const [items, setItems] = useState<Incident[]>([]);
  const [sel, setSel] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [unit, setUnit] = useState("Unit 12");
  const [outcome, setOutcome] = useState<string>("safe");
  const [polledAt, setPolledAt] = useState<string | null>(null);
  const lastAction = useRef(Date.now());
  const routeStep = useRef(0);

  useEffect(() => {
    try {
      const k = sessionStorage.getItem(KEY_STORE);
      if (k) setKeyState(k);
    } catch {
      /* private mode */
    }
  }, []);
  const setKey = (k: string) => {
    setKeyState(k);
    try {
      if (k) sessionStorage.setItem(KEY_STORE, k);
    } catch {
      /* private mode */
    }
  };

  const api = useCallback(
    async (method: string, path: string, body?: unknown) => {
      const r = await fetch(`/api/partner/v1${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${key}`,
          ...(body !== undefined && { "Content-Type": "application/json" }),
          ...(method === "POST" && { "Idempotency-Key": `cr-${rid()}` }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.error?.message ?? `HTTP ${r.status}`);
      return j;
    },
    [key],
  );

  const refresh = useCallback(async () => {
    if (!key.startsWith("cps_")) return;
    try {
      const j = await api("GET", "/incidents?status=all&limit=20");
      setItems(j.data);
      setPolledAt(new Date().toISOString());
      setErr(null);
      setSel((s) => s ?? j.data.find((i: Incident) => i.status !== "closed")?.id ?? null);
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [api, key]);

  // Poll while the tab is visible; pause after 20 idle minutes to save the sandbox's daily quota.
  useEffect(() => {
    if (!key.startsWith("cps_") || paused) return;
    void refresh();
    const t = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastAction.current > IDLE_PAUSE_MS) return setPaused(true);
      void refresh();
    }, POLL_MS);
    return () => clearInterval(t);
  }, [key, paused, refresh]);

  async function act(label: string, fn: () => Promise<unknown>) {
    lastAction.current = Date.now();
    setBusy(label);
    setErr(null);
    try {
      await fn();
      await refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const ensureCustomer = (ref: string, first_name: string) => api("POST", "/customers", { ref, first_name });

  const simulateDuress = () =>
    act("duress", async () => {
      await ensureCustomer("demo_thandi", "Thandi");
      const loc = ROUTE[routeStep.current++ % ROUTE.length];
      await api("POST", "/customers/demo_thandi/duress", { action: "start", context: "login", location: loc });
      await api("POST", "/customers/demo_thandi/duress/authorize", { amount_cents: 500000, merchant: "Shell Sandton", location: loc });
    });
  const moveDuress = () =>
    act("move", async () => {
      const loc = ROUTE[routeStep.current++ % ROUTE.length];
      await api("POST", "/customers/demo_thandi/duress", { action: "start", context: "login", location: loc });
    });
  const simulateCheckin = () =>
    act("checkin", async () => {
      await ensureCustomer("demo_sipho", "Sipho");
      await api("POST", "/customers/demo_sipho/checkin");
      await api("POST", "/customers/demo_sipho/checkin/simulate-missed");
    });
  const simulateSpending = () =>
    act("spending", async () => {
      await ensureCustomer("demo_lerato", "Lerato");
      await api("POST", "/customers/demo_lerato/transactions", {
        id: `demo_${rid()}`,
        amount_cents: 850000,
        status: "APPROVED",
        merchant: "Unknown online store",
        channel: "ONLINE",
      });
    });

  const cur = items.find((i) => i.id === sel) ?? null;
  const update = (body: Record<string, unknown>) => act("update", () => api("PATCH", `/incidents/${cur!.id}`, body));
  const live = items.filter((i) => i.status !== "closed");

  if (!key.startsWith("cps_test_")) {
    return (
      <section className="mx-auto max-w-xl space-y-4 rounded-2xl border border-slate-700 bg-slate-900 p-6">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-white">
          <KeyRound className="h-5 w-5 text-lagoon-400" aria-hidden /> Use a sandbox key
        </h2>
        <p className="text-sm text-slate-200">
          The demo runs on your free sandbox. Nothing here is real: alerts are marked as tests and no SMS is sent.{" "}
          <Link href="/developers#sandbox" className="font-medium text-lagoon-300 underline">
            Get a key in 10 seconds
          </Link>
          .
        </p>
        <div className="space-y-1">
          <label htmlFor="cr-key" className="block text-slate-200">
            Sandbox key
          </label>
          <Input
            id="cr-key"
            placeholder="cps_test_…"
            autoComplete="off"
            spellCheck={false}
            className="font-mono text-xs"
            onChange={(e) => {
              const v = e.target.value.trim();
              if (v.startsWith("cps_test_") && v.length > 20) setKey(v);
            }}
          />
          <p className="text-xs text-slate-300">Sandbox keys only (cps_test_…). Kept in this browser tab until you close it.</p>
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-4">
      <section aria-labelledby="sim-h" className="rounded-2xl border border-slate-700 bg-slate-900 p-4">
        <h2 id="sim-h" className="text-sm font-semibold uppercase tracking-wide text-slate-300">
          Simulate an emergency (customer&apos;s side)
        </h2>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="danger" size="sm" onClick={simulateDuress} loading={busy === "duress"} disabled={!!busy}>
            <ShieldAlert className="h-4 w-4" aria-hidden /> Safety PIN used
          </Button>
          <Button variant="outline" size="sm" onClick={moveDuress} loading={busy === "move"} disabled={!!busy || !items.some((i) => i.customer.ref === "demo_thandi" && i.status !== "closed")}>
            <MapPin className="h-4 w-4" aria-hidden /> Phone moves
          </Button>
          <Button variant="amber" size="sm" onClick={simulateCheckin} loading={busy === "checkin"} disabled={!!busy}>
            <Clock className="h-4 w-4" aria-hidden /> Missed check-in
          </Button>
          <Button variant="outline" size="sm" onClick={simulateSpending} loading={busy === "spending"} disabled={!!busy}>
            <CreditCard className="h-4 w-4" aria-hidden /> Unusual spending
          </Button>
        </div>
        <p className="mt-2 text-xs text-slate-300">These call the Safety API the way a bank or insurer app would. Sandbox only: alerts are marked as tests.</p>
      </section>

      {err && (
        <p role="alert" className="flex items-start gap-2 rounded-xl bg-rose-950 p-3 text-sm text-rose-100">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> {err}
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-[22rem_1fr]">
        <section aria-labelledby="q-h" className="min-w-0 rounded-2xl border border-slate-700 bg-slate-900 p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 id="q-h" className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-slate-300">
              <Radio className={`h-4 w-4 ${paused ? "" : "animate-pulse text-emerald-400"}`} aria-hidden /> Incidents · {live.length} active
            </h2>
            <button
              type="button"
              onClick={() => {
                lastAction.current = Date.now();
                setPaused((p) => !p);
              }}
              className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs text-slate-200 ring-1 ring-slate-600 hover:bg-slate-800"
            >
              {paused ? <Play className="h-3.5 w-3.5" aria-hidden /> : <Pause className="h-3.5 w-3.5" aria-hidden />} {paused ? "Resume" : "Pause"}
            </button>
          </div>
          <p className="mt-1 text-xs text-slate-300" aria-live="polite">
            {paused ? "Paused" : "Live"}
            {polledAt ? ` · updated ${clock(polledAt)}` : ""}
          </p>
          <ul className="mt-3 space-y-2">
            {items.map((i) => (
              <li key={i.id}>
                <button
                  type="button"
                  onClick={() => {
                    lastAction.current = Date.now();
                    setSel(i.id);
                  }}
                  aria-current={i.id === sel}
                  className={`w-full rounded-xl border p-3 text-left ${
                    i.id === sel ? "border-lagoon-400 bg-slate-800" : "border-slate-700 hover:bg-slate-800"
                  } ${i.status === "closed" ? "border-dashed" : ""}`}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${i.type === "DURESS" ? "bg-rose-600 text-white" : i.type === "CHECKIN_MISSED" ? "bg-amber-400 text-slate-950" : "bg-slate-600 text-white"}`}>
                      {TYPE_LABEL[i.type]}
                    </span>
                    <span className="text-xs text-slate-300">{STEP_LABEL[i.status]}</span>
                  </span>
                  <span className="mt-1 block truncate text-sm font-medium text-white">{i.title}</span>
                  <span className="block text-xs text-slate-300">
                    {i.customer.ref} · {clock(i.created_at)}
                  </span>
                </button>
              </li>
            ))}
            {items.length === 0 && <li className="rounded-xl border border-dashed border-slate-700 p-4 text-center text-sm text-slate-300">No incidents yet. Simulate one above.</li>}
          </ul>
        </section>

        <section aria-labelledby="d-h" className="min-w-0 rounded-2xl border border-slate-700 bg-slate-900 p-4">
          {!cur ? (
            <p id="d-h" className="py-10 text-center text-sm text-slate-300">
              Pick an incident.
            </p>
          ) : (
            <div className="space-y-4">
              <div>
                <p className="text-xs uppercase tracking-wide text-slate-300">
                  {TYPE_LABEL[cur.type]} · {cur.id}
                </p>
                <h2 id="d-h" className="text-xl font-semibold text-white">
                  {cur.title}
                </h2>
                <p className="text-sm text-slate-300">
                  Customer {cur.customer.first_name} ({cur.customer.ref}) · opened {clock(cur.created_at)}
                </p>
              </div>

              <ol className="flex flex-wrap gap-1 sm:grid sm:grid-cols-5" aria-label="Status">
                {STEPS.map((s) => {
                  const done = STEPS.indexOf(s) <= STEPS.indexOf(cur.status);
                  return (
                    <li
                      key={s}
                      aria-current={s === cur.status ? "step" : undefined}
                      className={`whitespace-nowrap rounded-lg px-2.5 py-1.5 text-center text-xs font-semibold ${done ? "bg-lagoon-500 text-white" : "bg-slate-800 text-slate-300"}`}
                    >
                      {STEP_LABEL[s]}
                    </li>
                  );
                })}
              </ol>

              {cur.status !== "closed" ? (
                <div className="space-y-3 rounded-xl bg-slate-800 p-3">
                  <div className="flex flex-wrap items-end gap-2">
                    {cur.status === "open" && (
                      <Button size="sm" variant="teal" onClick={() => update({ status: "acknowledged" })} loading={busy === "update"} disabled={!!busy}>
                        <CheckCircle2 className="h-4 w-4" aria-hidden /> Acknowledge
                      </Button>
                    )}
                    {(cur.status === "open" || cur.status === "acknowledged") && (
                      <>
                        <div className="space-y-1">
                          <label htmlFor="cr-unit" className="block text-xs text-slate-200">
                            Responder
                          </label>
                          <Input id="cr-unit" value={unit} onChange={(e) => setUnit(e.target.value)} className="h-8 w-32 text-sm" maxLength={80} />
                        </div>
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() => update({ status: "dispatched", responder: { name: unit || "Responders", reference: `JHB-${Math.floor(1000 + Math.random() * 9000)}` } })}
                          loading={busy === "update"}
                          disabled={!!busy}
                        >
                          <Siren className="h-4 w-4" aria-hidden /> Dispatch
                        </Button>
                      </>
                    )}
                    {cur.status === "dispatched" && (
                      <Button size="sm" variant="teal" onClick={() => update({ status: "on_scene" })} loading={busy === "update"} disabled={!!busy}>
                        <MapPin className="h-4 w-4" aria-hidden /> On scene
                      </Button>
                    )}
                    <div className="space-y-1">
                      <label htmlFor="cr-out" className="block text-xs text-slate-200">
                        Outcome
                      </label>
                      <select
                        id="cr-out"
                        value={outcome}
                        onChange={(e) => setOutcome(e.target.value)}
                        className="h-8 rounded-lg border border-slate-600 bg-slate-900 px-2 text-sm text-white"
                      >
                        {OUTCOMES.map(([v, l]) => (
                          <option key={v} value={v}>
                            {l}
                          </option>
                        ))}
                      </select>
                    </div>
                    <Button size="sm" variant="outline" onClick={() => update({ status: "closed", outcome })} loading={busy === "update"} disabled={!!busy}>
                      Close incident
                    </Button>
                  </div>
                  <p className="text-xs text-slate-300">The customer&apos;s guardians are told about each step on their alerts page. The customer&apos;s phone never is.</p>
                </div>
              ) : (
                <p className="rounded-xl bg-slate-800 p-3 text-sm text-slate-200">Closed{cur.outcome ? `: ${OUTCOMES.find(([v]) => v === cur.outcome)?.[1] ?? cur.outcome}` : ""}.</p>
              )}

              <div className="grid gap-4 xl:grid-cols-2">
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-300">Location</h3>
                  {cur.last_location ? (
                    <>
                      <a
                        href={mapUrl(cur.last_location)}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="mt-2 inline-flex h-10 items-center gap-2 rounded-xl bg-lagoon-500 px-3 text-sm font-semibold text-white hover:bg-lagoon-600"
                      >
                        <MapPin className="h-4 w-4" aria-hidden /> Open last location ({clock(cur.last_location.at)})
                      </a>
                      <ol className="mt-2 space-y-1 text-xs text-slate-200">
                        {[...cur.location_trail].reverse().map((p) => (
                          <li key={p.at} className="font-mono">
                            {clock(p.at)} · {p.lat.toFixed(4)}, {p.lng.toFixed(4)}
                            {p.accuracy_m !== null ? ` ±${p.accuracy_m} m` : ""}
                          </li>
                        ))}
                      </ol>
                    </>
                  ) : (
                    <p className="mt-2 text-sm text-slate-300">No location shared.</p>
                  )}
                  {cur.responder?.name && (
                    <p className="mt-3 text-sm text-slate-200">
                      Responder: <b className="text-white">{cur.responder.name}</b>
                      {cur.responder.reference ? ` · ref ${cur.responder.reference}` : ""}
                    </p>
                  )}
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-300">Timeline</h3>
                  <ol className="mt-2 space-y-2">
                    {[...cur.timeline].reverse().map((t, i) => (
                      <li key={`${t.at}-${i}`} className="border-l-2 border-slate-600 pl-3">
                        <p className="text-xs text-slate-300">
                          {clock(t.at)} · {t.by === "partner" ? "Control room" : "CoveyPay"}
                        </p>
                        <p className="text-sm text-slate-100">{t.text}</p>
                      </li>
                    ))}
                  </ol>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
