"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  BellRing,
  CheckCircle2,
  Clock,
  Copy,
  KeyRound,
  Link2,
  Loader2,
  MapPin,
  MessageCircle,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  Siren,
  Trash2,
  UserRound,
  UsersRound,
} from "lucide-react";
import { Button, Input, Label, Switch } from "@/components/ui";
import { PinInput } from "@/components/security/PinInput";
import { useWallet } from "@/components/wallet/WalletProvider";
import { askLocationPermission, forgetLocationPermission, phoneKind } from "@/lib/safety/clientLocation";
import { centsToZar } from "@/lib/money";

type Contact = { id: string; name: string; relation: string | null; phone: string | null; accepted: boolean; devices: number };
type View = {
  safety: { pinSet: boolean; decoyCents: number; locationOptIn: boolean; anomalyAlerts: boolean };
  contacts: Contact[];
  maxContacts: number;
  alerts: { id: string; kind: string; title: string; createdAt: number }[];
  channels: { push: boolean; sms: boolean };
  checkin: { enabled: boolean; days: number; lastSeenAt: number | null; deadline: number | null; alerted: boolean };
};

const CHECKIN_DAYS = [3, 4, 5, 6, 7];
const whenLong = (ts: number) =>
  new Intl.DateTimeFormat("en-ZA", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Johannesburg" }).format(ts);

const DECOYS = [500_00, 1_000_00, 1_500_00, 2_000_00, 3_000_00];
const when = (ts: number) =>
  new Intl.DateTimeFormat("en-ZA", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Johannesburg" }).format(ts);

function Section({ id, icon, title, children }: { id: string; icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="space-y-3 rounded-2xl border border-mist-deep bg-white p-4 shadow-sm">
      <h2 id={id} className="flex items-center gap-2 font-semibold text-slate-900">
        {icon} {title}
      </h2>
      {children}
    </section>
  );
}

/**
 * Safety PIN, safety contacts and unusual-spending alerts: protection
 * against being forced to pay (e.g. express kidnapping).
 */
export function SafetyCenter() {
  const { stepUp, toast, refresh: refreshWallet } = useWallet();
  const [view, setView] = useState<View | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [locHelp, setLocHelp] = useState<null | { siteAllowed: boolean }>(null);
  const [locChecking, setLocChecking] = useState(false);

  // PIN form
  const [editPins, setEditPins] = useState(false);
  const [pin, setPin] = useState("");
  const [pin2, setPin2] = useState("");
  const [spin, setSpin] = useState("");
  const [spin2, setSpin2] = useState("");
  const [decoy, setDecoy] = useState(1_500_00);
  const [offPin, setOffPin] = useState<string | null>(null);

  // contact form
  const [adding, setAdding] = useState(false);
  const [cName, setCName] = useState("");
  const [cRel, setCRel] = useState("");
  const [cPhone, setCPhone] = useState("");
  const [invite, setInvite] = useState<{ name: string; url: string } | null>(null);

  const load = useCallback(async () => {
    const r = await fetch("/api/safety", { cache: "no-store" });
    if (r.ok) {
      const j = (await r.json()) as View;
      setView(j);
      setDecoy(j.safety.decoyCents);
    }
  }, []);

  useEffect(() => {
    void load();
    // The app records a check-in when it opens; show the new deadline.
    const onCheckin = () => void load();
    window.addEventListener("cp-checked-in", onCheckin);
    return () => window.removeEventListener("cp-checked-in", onCheckin);
  }, [load]);

  /** POST with automatic fingerprint / face step-up when the server asks for it. */
  async function post(action: string, payload: Record<string, unknown> = {}, label = "Saving…") {
    setBusy(label);
    setErr(null);
    try {
      const send = () =>
        fetch("/api/safety", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, ...payload }) });
      let r = await send();
      let j = await r.json().catch(() => ({}));
      if (r.status === 401 && j.stepUp) {
        if (!(await stepUp(j.reasons ?? []))) return null;
        r = await send();
        j = await r.json().catch(() => ({}));
      }
      if (!r.ok) throw new Error(j.error || "Something went wrong.");
      if (j.safety) {
        setView(j);
        setDecoy(j.safety.decoyCents);
      }
      return j;
    } catch (e) {
      setErr((e as Error).message);
      return null;
    } finally {
      setBusy(null);
    }
  }

  async function savePins() {
    if (pin !== pin2) return setErr("The two normal PINs don't match.");
    if (spin !== spin2) return setErr("The two Safety PINs don't match.");
    if (pin === spin) return setErr("Your Safety PIN must be different from your normal PIN.");
    const j = await post("setPins", { pin, safetyPin: spin, decoyCents: decoy }, "Saving PINs…");
    if (j) {
      setPin("");
      setPin2("");
      setSpin("");
      setSpin2("");
      setEditPins(false);
      toast("PINs saved. You'll enter your PIN after each scan.");
      void refreshWallet();
    }
  }

  async function addContact() {
    const j = await post("addContact", { name: cName, relation: cRel, phone: cPhone }, "Adding…");
    if (j?.inviteUrl) {
      setInvite({ name: cName.trim(), url: j.inviteUrl });
      setCName("");
      setCRel("");
      setCPhone("");
      setAdding(false);
    }
  }

  async function newLink(c: Contact) {
    const j = await post("newLink", { id: c.id }, "Making a new link…");
    if (j?.inviteUrl) setInvite({ name: c.name, url: j.inviteUrl });
  }

  async function toggleLocation(on: boolean) {
    setErr(null);
    if (!on) {
      setLocHelp(null);
      forgetLocationPermission();
      await post("setLocation", { on: false });
      return;
    }
    setLocChecking(true);
    const r = await askLocationPermission();
    setLocChecking(false);
    if (r.result === "denied") {
      setLocHelp({ siteAllowed: r.siteAllowed });
      return;
    }
    if (r.result === "unsupported") {
      setErr("This browser can't share location. Open CoveyPay in Chrome or Safari and try again.");
      return;
    }
    setLocHelp(null);
    if (await post("setLocation", { on: true })) {
      toast(
        r.result === "ok"
          ? "Emergency location is on"
          : "Emergency location is on. Your phone couldn't find a position right now (often indoors), but it will try again in an emergency.",
      );
    }
  }

  if (!view) {
    return (
      <div className="grid place-items-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-slate-500" aria-label="Loading" />
      </div>
    );
  }

  const s = view.safety;
  const showPinForm = !s.pinSet || editPins;
  const inviteText = invite
    ? `Hi ${invite.name}, I've added you as my safety contact on CoveyPay. If I'm ever in danger or forced to pay, you'll get an alert. Please open this private link and tap "Turn on alerts": ${invite.url}`
    : "";

  return (
    <div className="mx-auto max-w-md space-y-5">
      <header className="space-y-1">
        <h1 className="flex items-center gap-2 text-2xl font-semibold text-slate-900">
          <Siren className="h-6 w-6 text-rose-600" aria-hidden /> Safety PIN &amp; contacts
        </h1>
        <p className="text-sm text-slate-600">
          If someone ever forces you to open your wallet or pay, CoveyPay can protect your money and quietly alert the people you trust.
        </p>
      </header>

      <ol className="grid gap-2 text-sm">
        <li className="flex gap-3 rounded-xl bg-white p-3">
          <KeyRound className="mt-0.5 h-5 w-5 shrink-0 text-navy-700" aria-hidden />
          <span>
            <strong className="text-slate-900">Safety PIN.</strong> Type it instead of your normal PIN. The app looks normal but shows only{" "}
            {centsToZar(s.decoyCents)}, and your contacts get an urgent alert.
          </span>
        </li>
        <li className="flex gap-3 rounded-xl bg-white p-3">
          <Activity className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden />
          <span>
            <strong className="text-slate-900">Unusual spending.</strong> Big payments, many payments in a row, or your balance draining fast also alert your contacts.
          </span>
        </li>
        <li className="flex gap-3 rounded-xl bg-white p-3">
          <UsersRound className="mt-0.5 h-5 w-5 shrink-0 text-lagoon-700" aria-hidden />
          <span>
            <strong className="text-slate-900">Safety contacts.</strong> Family or friends get alerts on their phone through a private link. No app needed.
          </span>
        </li>
      </ol>

      {err && (
        <p role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">
          {err}
        </p>
      )}

      {/* ---------- PINs ---------- */}
      <Section id="pins" icon={<KeyRound className="h-5 w-5 text-navy-700" aria-hidden />} title="Your PINs">
        {showPinForm ? (
          <div className="space-y-4">
            <p className="text-sm text-slate-600">
              After each fingerprint or face scan, and to approve every payment, you&apos;ll type a PIN. Choose two different ones.
            </p>
            <fieldset className="space-y-3 rounded-xl bg-mist p-3">
              <legend className="px-1 text-sm font-semibold text-slate-900">Normal PIN</legend>
              <PinInput id="pin-a" label="New PIN (4 to 6 digits)" value={pin} onChange={setPin} />
              <PinInput id="pin-b" label="Type it again" value={pin2} onChange={setPin2} />
            </fieldset>
            <fieldset className="space-y-3 rounded-xl border-2 border-rose-200 bg-rose-50/60 p-3">
              <legend className="px-1 text-sm font-semibold text-rose-900">Safety PIN (only when you&apos;re in danger)</legend>
              <PinInput id="spin-a" label="Safety PIN" value={spin} onChange={setSpin} />
              <PinInput id="spin-b" label="Type it again" value={spin2} onChange={setSpin2} />
              <p className="text-xs text-rose-900">Pick one you&apos;ll remember under stress, but that nobody could guess. Never tell anyone it exists.</p>
            </fieldset>
            <div className="space-y-1">
              <Label htmlFor="decoy">Balance to show in safety mode</Label>
              <select
                id="decoy"
                value={decoy}
                onChange={(e) => setDecoy(Number(e.target.value))}
                className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-base sm:text-sm"
              >
                {DECOYS.map((d) => (
                  <option key={d} value={d}>
                    {centsToZar(d)}
                  </option>
                ))}
              </select>
              <p className="text-xs text-slate-600">Enough to look real. Only this much can be spent until you unlock with your normal PIN.</p>
            </div>
            <div className="flex gap-2">
              {s.pinSet && (
                <Button variant="outline" className="flex-1" onClick={() => setEditPins(false)}>
                  Cancel
                </Button>
              )}
              <Button
                variant="teal"
                className="flex-1"
                loading={busy === "Saving PINs…"}
                disabled={pin.length < 4 || pin2.length < 4 || spin.length < 4 || spin2.length < 4}
                onClick={savePins}
              >
                Save PINs
              </Button>
            </div>
            <p className="text-xs text-slate-500">You&apos;ll be asked for a fingerprint or face scan to save.</p>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="flex items-center gap-2 text-sm text-emerald-800">
              <CheckCircle2 className="h-5 w-5" aria-hidden /> Normal PIN and Safety PIN are on.
            </p>
            <div className="space-y-1">
              <Label htmlFor="decoy2">Balance shown in safety mode</Label>
              <select
                id="decoy2"
                value={decoy}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setDecoy(v);
                  void post("setDecoy", { decoyCents: v });
                }}
                className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-base sm:text-sm"
              >
                {DECOYS.map((d) => (
                  <option key={d} value={d}>
                    {centsToZar(d)}
                  </option>
                ))}
              </select>
            </div>
            {offPin === null ? (
              <div className="flex gap-2">
                <Button variant="outline" className="flex-1" onClick={() => setEditPins(true)}>
                  Change PINs
                </Button>
                <Button variant="outline" className="flex-1 text-rose-700" onClick={() => setOffPin("")}>
                  Turn off
                </Button>
              </div>
            ) : (
              <div className="space-y-2 rounded-xl bg-mist p-3">
                <PinInput id="off-pin" label="Your normal PIN, to turn PINs off" value={offPin} onChange={setOffPin} />
                <div className="flex gap-2">
                  <Button variant="outline" className="flex-1" onClick={() => setOffPin(null)}>
                    Keep them on
                  </Button>
                  <Button
                    variant="danger"
                    className="flex-1"
                    disabled={offPin.length < 4}
                    loading={busy === "Turning off…"}
                    onClick={async () => {
                      if (await post("removePins", { pin: offPin }, "Turning off…")) {
                        setOffPin(null);
                        toast("PINs turned off");
                        void refreshWallet();
                      }
                    }}
                  >
                    Turn off
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </Section>

      {/* ---------- contacts ---------- */}
      <Section id="contacts" icon={<UsersRound className="h-5 w-5 text-lagoon-700" aria-hidden />} title={`Safety contacts (${view.contacts.length}/${view.maxContacts})`}>
        {view.contacts.length === 0 && !adding && <p className="text-sm text-slate-600">Add someone you trust, like a parent, partner or close friend.</p>}
        <ul className="space-y-2">
          {view.contacts.map((c) => (
            <li key={c.id} className="rounded-xl border border-mist-deep p-3">
              <div className="flex items-start gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-lagoon-100 text-lagoon-700">
                  <UserRound className="h-5 w-5" aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-slate-900">
                    {c.name}
                    {c.relation && <span className="font-normal text-slate-600"> · {c.relation}</span>}
                  </p>
                  {c.phone && <p className="text-xs text-slate-600">{c.phone}</p>}
                  <p className={`mt-0.5 text-xs font-medium ${c.devices ? "text-emerald-700" : c.accepted ? "text-amber-700" : "text-slate-600"}`}>
                    {c.devices
                      ? `Alerts on (${c.devices} ${c.devices === 1 ? "phone" : "phones"})`
                      : c.accepted
                        ? "Opened the link, alerts not turned on yet"
                        : "Waiting for them to open the link"}
                  </p>
                </div>
              </div>
              <div className="mt-2 flex gap-2">
                <Button variant="outline" size="sm" className="flex-1" onClick={() => newLink(c)} disabled={!!busy}>
                  <RefreshCw className="h-4 w-4" aria-hidden /> New link
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="flex-1 text-rose-700"
                  disabled={!!busy}
                  onClick={async () => {
                    if (await post("removeContact", { id: c.id }, "Removing…")) toast(`${c.name} removed`);
                  }}
                >
                  <Trash2 className="h-4 w-4" aria-hidden /> Remove
                </Button>
              </div>
            </li>
          ))}
        </ul>

        {invite && (
          <div className="space-y-2 rounded-xl border-2 border-lagoon-500 bg-lagoon-100/50 p-3" role="status">
            <p className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Link2 className="h-4 w-4 text-lagoon-700" aria-hidden /> Send {invite.name} their private link
            </p>
            <p className="break-all rounded-lg bg-white p-2 font-mono text-xs text-slate-700">{invite.url}</p>
            <div className="grid grid-cols-2 gap-2">
              <a
                href={`https://wa.me/?text=${encodeURIComponent(inviteText)}`}
                target="_blank"
                rel="noreferrer noopener"
                className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-emerald-700 text-sm font-semibold text-white"
              >
                <MessageCircle className="h-4 w-4" aria-hidden /> WhatsApp
              </a>
              <Button
                variant="outline"
                onClick={async () => {
                  try {
                    if (navigator.share) await navigator.share({ title: "CoveyPay safety contact", text: inviteText });
                    else {
                      await navigator.clipboard.writeText(inviteText);
                      toast("Message copied");
                    }
                  } catch (e) {
                    if ((e as Error).name !== "AbortError") toast("Couldn't share or copy the message. Try the WhatsApp or SMS button.");
                  }
                }}
              >
                <Copy className="h-4 w-4" aria-hidden /> Share or copy
              </Button>
            </div>
            <p className="text-xs text-slate-600">This link is shown once. If it gets lost, tap New link.</p>
            <button className="text-xs font-medium text-slate-700 underline" onClick={() => setInvite(null)}>
              Done
            </button>
          </div>
        )}

        {adding ? (
          <div className="space-y-3 rounded-xl bg-mist p-3">
            <div className="space-y-1">
              <Label htmlFor="c-name">Name</Label>
              <Input id="c-name" value={cName} onChange={(e) => setCName(e.target.value)} autoComplete="off" maxLength={60} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="c-rel">Relationship (optional)</Label>
              <Input id="c-rel" value={cRel} onChange={(e) => setCRel(e.target.value)} placeholder="e.g. Mother, Brother, Partner" maxLength={40} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="c-phone">Cellphone (optional, for SMS alerts)</Label>
              <Input id="c-phone" value={cPhone} onChange={(e) => setCPhone(e.target.value)} inputMode="tel" placeholder="082 123 4567" />
              {!view.channels.sms && <p className="text-xs text-slate-600">SMS alerts aren&apos;t switched on yet; alerts go to their phone through the link.</p>}
            </div>
            <div className="flex gap-2">
              <Button variant="outline" className="flex-1" onClick={() => setAdding(false)}>
                Cancel
              </Button>
              <Button variant="teal" className="flex-1" disabled={!cName.trim()} loading={busy === "Adding…"} onClick={addContact}>
                Add contact
              </Button>
            </div>
          </div>
        ) : (
          view.contacts.length < view.maxContacts && (
            <Button variant="outline" className="w-full" onClick={() => setAdding(true)}>
              <Plus className="h-4 w-4" aria-hidden /> Add a safety contact
            </Button>
          )
        )}
      </Section>

      {/* ---------- check-in alert ---------- */}
      <Section id="checkin" icon={<Clock className="h-5 w-5 text-rose-700" aria-hidden />} title="Check-in alert">
        <p className="text-sm text-slate-700">
          If you don&apos;t open CoveyPay for a few days, we alert your safety contacts. It works even if your phone is off, lost or thrown away: our servers send
          the alert, not your phone.
        </p>
        <div className="flex items-start justify-between gap-3">
          <div>
            <p id="ci-l" className="text-sm font-medium text-slate-900">Alert my contacts if I don&apos;t check in</p>
            <p className="text-xs text-slate-600">Opening the app counts as a check-in. Opening it with your Safety PIN doesn&apos;t.</p>
          </div>
          <Switch
            aria-labelledby="ci-l"
            checked={view.checkin.enabled}
            onCheckedChange={async (v) => {
              if (await post("setCheckin", { enabled: v })) toast(v ? "Check-in alert on" : "Check-in alert off");
            }}
            disabled={!!busy}
          />
        </div>
        {view.checkin.enabled && (
          <>
            <fieldset>
              <legend className="mb-2 text-sm font-medium text-slate-900">Alert them after</legend>
              <div role="radiogroup" aria-label="Days without a check-in" className="grid grid-cols-5 gap-2">
                {CHECKIN_DAYS.map((d) => (
                  <button
                    key={d}
                    type="button"
                    role="radio"
                    aria-checked={view.checkin.days === d}
                    aria-label={`${d} days`}
                    disabled={!!busy}
                    onClick={() => void post("setCheckin", { days: d })}
                    className={`flex h-14 flex-col items-center justify-center rounded-xl border leading-tight ${
                      view.checkin.days === d ? "border-rose-600 bg-rose-600 text-white" : "border-mist-deep bg-white text-slate-800 hover:bg-slate-50"
                    }`}
                  >
                    <span className="text-lg font-semibold">{d}</span>
                    <span className="text-xs">days</span>
                  </button>
                ))}
              </div>
            </fieldset>
            {view.checkin.deadline && view.checkin.lastSeenAt && (
              <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-700" role="status">
                Last check-in: <b>{whenLong(view.checkin.lastSeenAt)}</b>. If you don&apos;t open CoveyPay by <b>{whenLong(view.checkin.deadline)}</b>, your contacts are
                alerted{s.locationOptIn ? " with your last known location" : ""}. You&apos;ll get a reminder on your phone a day before.
              </p>
            )}
            {view.contacts.length === 0 && <p className="text-xs text-amber-800">Add a safety contact above, so someone gets the alert.</p>}
          </>
        )}
      </Section>

      {/* ---------- alert settings ---------- */}
      <Section id="alerts" icon={<BellRing className="h-5 w-5 text-amber-700" aria-hidden />} title="What gets sent">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p id="anom-l" className="text-sm font-medium text-slate-900">Unusual-spending alerts</p>
            <p className="text-xs text-slate-600">
              A payment 3× bigger than usual, 4 payments in 10 minutes, half your balance gone in an hour, R 1,500+ between 23:00 and 05:00, or 3 declines in 15
              minutes.
            </p>
          </div>
          <Switch aria-labelledby="anom-l" checked={s.anomalyAlerts} onCheckedChange={(v) => void post("setAnomaly", { on: v })} disabled={!!busy} />
        </div>
        <div className="flex items-start justify-between gap-3">
          <div>
            <p id="loc-l" className="flex items-center gap-1 text-sm font-medium text-slate-900">
              <MapPin className="h-4 w-4 text-rose-600" aria-hidden /> Share my location in an emergency
            </p>
            <p className="text-xs text-slate-600">
              Your phone&apos;s location is added to safety alerts only. You&apos;ll be asked to allow location once now, so nothing pops up in an emergency.
            </p>
          </div>
          <Switch
            aria-labelledby="loc-l"
            checked={s.locationOptIn}
            onCheckedChange={(v) => void toggleLocation(v)}
            disabled={!!busy || locChecking}
          />
        </div>
        {locChecking && (
          <p role="status" className="flex items-center gap-2 text-xs text-slate-600">
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Checking your location… tap Allow if your phone asks.
          </p>
        )}
        {locHelp && <LocationHelp siteAllowed={locHelp.siteAllowed} onRetry={() => void toggleLocation(true)} onClose={() => setLocHelp(null)} />}
        <Button
          variant="outline"
          className="w-full"
          disabled={!view.contacts.length || !!busy}
          loading={busy === "Sending…"}
          onClick={async () => {
            if (await post("testAlert", {}, "Sending…")) toast("Test alert sent to your contacts");
          }}
        >
          <Send className="h-4 w-4" aria-hidden /> Send a test alert
        </Button>
        {!view.channels.push && <p className="text-xs text-amber-800">Phone notifications aren&apos;t set up on this server, so contacts only see alerts on their page.</p>}
      </Section>

      {view.alerts.length > 0 && (
        <Section id="history" icon={<ShieldAlert className="h-5 w-5 text-slate-700" aria-hidden />} title="Recent alerts">
          <ul className="divide-y divide-mist-deep text-sm">
            {view.alerts.map((a) => (
              <li key={a.id} className="flex justify-between gap-3 py-2">
                <span className="min-w-0 text-slate-800">{a.title}</span>
                <span className="shrink-0 text-xs text-slate-600">{when(a.createdAt)}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <section aria-labelledby="forced" className="space-y-2 rounded-2xl border-2 border-rose-200 bg-rose-50 p-4">
        <h2 id="forced" className="flex items-center gap-2 font-semibold text-rose-900">
          <ShieldAlert className="h-5 w-5" aria-hidden /> If you&apos;re ever forced
        </h2>
        <ol className="list-decimal space-y-1 pl-5 text-sm text-rose-950">
          <li>Stay calm and don&apos;t resist. Your safety matters more than money.</li>
          <li>When asked for your PIN, type your Safety PIN. Everything will look normal.</li>
          <li>The app shows {centsToZar(s.decoyCents)}. Bigger payments say &quot;Insufficient funds&quot;.</li>
          <li>Your contacts are alerted silently, with your location if you allowed it.</li>
          <li>When you&apos;re safe, unlock with your normal PIN. Safety mode ends and your contacts are told.</li>
        </ol>
      </section>
    </div>
  );
}

function LocationHelp({ siteAllowed, onRetry, onClose }: { siteAllowed: boolean; onRetry: () => void; onClose: () => void }) {
  const kind = phoneKind();
  return (
    <div role="alert" className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
      <p className="font-semibold">
        {siteAllowed
          ? "CoveyPay is allowed, but your phone is blocking location for your browser."
          : "Location is blocked for CoveyPay in your browser."}
      </p>
      <p>Turning on location for the whole phone isn&apos;t enough. Your browser also needs permission:</p>
      {kind === "iphone" ? (
        <ol className="list-decimal space-y-1 pl-4">
          <li>
            Open <b>Settings → Privacy &amp; Security → Location Services</b> and make sure it&apos;s on.
          </li>
          <li>
            In the same list, tap <b>Safari Websites</b> (or <b>Chrome</b>) and choose <b>While Using the App</b>.
          </li>
          <li>
            In Safari, tap <b>aA</b> in the address bar → <b>Website Settings</b> → <b>Location</b> → <b>Allow</b>.
          </li>
          <li>Come back here and tap Try again.</li>
        </ol>
      ) : kind === "android" ? (
        <ol className="list-decimal space-y-1 pl-4">
          <li>
            Open <b>Settings → Apps → Chrome → Permissions → Location</b> and choose <b>Allow only while using the app</b>.
          </li>
          <li>
            In Chrome, tap the icon left of the web address → <b>Permissions</b> (or <b>Site settings</b>) → turn <b>Location</b> on. If
            it says Blocked, tap <b>Reset permissions</b>.
          </li>
          <li>If you installed CoveyPay on your home screen, do the same from Chrome, then reopen the app.</li>
          <li>Come back here and tap Try again.</li>
        </ol>
      ) : (
        <ol className="list-decimal space-y-1 pl-4">
          <li>Click the icon left of the web address and set Location to Allow.</li>
          <li>Make sure your device&apos;s location settings allow your browser.</li>
          <li>Come back here and tap Try again.</li>
        </ol>
      )}
      <div className="flex gap-2 pt-1">
        <Button size="sm" onClick={onRetry}>
          Try again
        </Button>
        <Button size="sm" variant="ghost" onClick={onClose}>
          Not now
        </Button>
      </div>
    </div>
  );
}
