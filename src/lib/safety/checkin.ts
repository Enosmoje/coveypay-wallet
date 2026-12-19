import "server-only";
import { adminClient, supabaseConfigured } from "@/lib/supabase/server";
import { accountSubscriptions, sendToSubscriptions } from "@/lib/push";
import { WalletError } from "@/lib/wallet/engine";
import { listContacts, raiseAlert } from "./contacts";
import type { GeoPoint } from "./location";

/**
 * Check-in alert ("dead man's switch").
 *
 * Every time the owner opens the app (unlocked, not in safety mode) the server
 * notes the time. If they don't open it again within their chosen 3–7 days,
 * the SERVER alerts their safety contacts, so it works even if the phone was
 * switched off, destroyed or thrown away. A day before, the owner's own phones
 * get a reminder, so a forgotten app doesn't scare anyone.
 *
 * Opening the app in safety mode (Safety PIN) does NOT reset the countdown.
 * The sweep runs hourly (Supabase pg_cron) with a daily Vercel cron as backup.
 */

export const CHECKIN_MIN_DAYS = 3;
export const CHECKIN_MAX_DAYS = 7;
export const CHECKIN_DEFAULT_DAYS = 3;
const DAY = 24 * 60 * 60 * 1000;
const REMIND_BEFORE_MS = DAY;

export type Checkin = {
  ownerKey: string;
  ownerName: string;
  enabled: boolean;
  days: number;
  lastSeenAt: number;
  remindedAt: number | null;
  alertedAt: number | null;
  lastLocation: (GeoPoint & { at: number }) | null;
};

/** What the owner's Safety page shows. */
export type PublicCheckin = { enabled: boolean; days: number; lastSeenAt: number | null; deadline: number | null; alerted: boolean };

type Row = {
  owner_key: string;
  owner_name: string;
  enabled: boolean;
  days: number;
  last_seen_at: string;
  reminded_at: string | null;
  alerted_at: string | null;
  last_lat: number | null;
  last_lng: number | null;
  last_accuracy_m: number | null;
  last_located_at: string | null;
};

const ms = (s: string | null) => (s ? Date.parse(s) : null);
const fromRow = (r: Row): Checkin => ({
  ownerKey: r.owner_key,
  ownerName: r.owner_name,
  enabled: r.enabled,
  days: r.days,
  lastSeenAt: Date.parse(r.last_seen_at),
  remindedAt: ms(r.reminded_at),
  alertedAt: ms(r.alerted_at),
  lastLocation:
    r.last_lat !== null && r.last_lng !== null && r.last_located_at
      ? { lat: r.last_lat, lng: r.last_lng, accuracyM: r.last_accuracy_m, at: Date.parse(r.last_located_at) }
      : null,
});

const dbOn = () => supabaseConfigured();
// Local dev / tests without a database.
const g = globalThis as unknown as { __cpCheckins?: Map<string, Checkin> };
const mem = (g.__cpCheckins ??= new Map<string, Checkin>());

export const deadlineOf = (c: Pick<Checkin, "lastSeenAt" | "days">) => c.lastSeenAt + c.days * DAY;

export function toPublicCheckin(c: Checkin | null): PublicCheckin {
  if (!c) return { enabled: true, days: CHECKIN_DEFAULT_DAYS, lastSeenAt: null, deadline: null, alerted: false };
  return { enabled: c.enabled, days: c.days, lastSeenAt: c.lastSeenAt, deadline: c.enabled ? deadlineOf(c) : null, alerted: !!c.alertedAt };
}

export async function getCheckin(ownerKey: string): Promise<Checkin | null> {
  if (!dbOn()) return mem.get(ownerKey) ?? null;
  const { data, error } = await adminClient().from("safety_checkins").select("*").eq("owner_key", ownerKey).maybeSingle<Row>();
  if (error) throw new Error(error.message);
  return data ? fromRow(data) : null;
}

const cleanName = (n: string) => (n.trim() || "CoveyPay user").slice(0, 80);

/**
 * The owner opened the app. Resets the countdown; returns the record as it was
 * before, so the caller can tell contacts "opened the app again" after an alert.
 */
export async function recordCheckin(ownerKey: string, ownerName: string, now = Date.now(), opts: { defaultEnabled?: boolean } = {}): Promise<Checkin | null> {
  const before = await getCheckin(ownerKey);
  const defaultEnabled = opts.defaultEnabled ?? true;
  if (!dbOn()) {
    mem.set(ownerKey, {
      ownerKey,
      ownerName: cleanName(ownerName),
      enabled: before?.enabled ?? defaultEnabled,
      days: before?.days ?? CHECKIN_DEFAULT_DAYS,
      lastSeenAt: now,
      remindedAt: null,
      alertedAt: null,
      lastLocation: before?.lastLocation ?? null,
    });
    return before;
  }
  const { error } = await adminClient()
    .from("safety_checkins")
    .upsert(
      {
        owner_key: ownerKey,
        owner_name: cleanName(ownerName),
        last_seen_at: new Date(now).toISOString(),
        reminded_at: null,
        alerted_at: null,
        updated_at: new Date(now).toISOString(),
        ...(!before && { enabled: defaultEnabled }),
      },
      { onConflict: "owner_key" },
    );
  if (error) throw new Error(error.message);
  return before;
}

/** Last known location, kept only for this alert (and only if the owner shares location in emergencies). */
export async function recordCheckinLocation(ownerKey: string, p: GeoPoint, now = Date.now()) {
  if (!dbOn()) {
    const c = mem.get(ownerKey);
    if (c) c.lastLocation = { ...p, at: now };
    return;
  }
  const { error } = await adminClient()
    .from("safety_checkins")
    .update({ last_lat: p.lat, last_lng: p.lng, last_accuracy_m: p.accuracyM === null ? null : Math.round(p.accuracyM), last_located_at: new Date(now).toISOString() })
    .eq("owner_key", ownerKey);
  if (error) throw new Error(error.message);
}

export async function forgetCheckinLocation(ownerKey: string) {
  if (!dbOn()) {
    const c = mem.get(ownerKey);
    if (c) c.lastLocation = null;
    return;
  }
  await adminClient().from("safety_checkins").update({ last_lat: null, last_lng: null, last_accuracy_m: null, last_located_at: null }).eq("owner_key", ownerKey);
}

export function validDays(v: unknown): number {
  const n = Number(v);
  if (!Number.isInteger(n) || n < CHECKIN_MIN_DAYS || n > CHECKIN_MAX_DAYS) throw new WalletError(`Choose between ${CHECKIN_MIN_DAYS} and ${CHECKIN_MAX_DAYS} days.`);
  return n;
}

/** Changing the setting also counts as a check-in (the owner is clearly here). */
export async function setCheckinSettings(ownerKey: string, ownerName: string, patch: { enabled?: boolean; days?: number }, now = Date.now()) {
  await recordCheckin(ownerKey, ownerName, now);
  const enabled = patch.enabled;
  const days = patch.days === undefined ? undefined : validDays(patch.days);
  if (!dbOn()) {
    const c = mem.get(ownerKey)!;
    if (enabled !== undefined) c.enabled = enabled;
    if (days !== undefined) c.days = days;
    return;
  }
  const upd: Record<string, unknown> = { updated_at: new Date(now).toISOString() };
  if (enabled !== undefined) upd.enabled = enabled;
  if (days !== undefined) upd.days = days;
  const { error } = await adminClient().from("safety_checkins").update(upd).eq("owner_key", ownerKey);
  if (error) throw new Error(error.message);
}

export async function eraseCheckin(ownerKey: string) {
  if (!dbOn()) return void mem.delete(ownerKey);
  await adminClient().from("safety_checkins").delete().eq("owner_key", ownerKey);
}

// ---------------------------------------------------------------------------
// The sweep (cron)
// ---------------------------------------------------------------------------

const when = (ts: number) =>
  new Intl.DateTimeFormat("en-ZA", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Johannesburg" }).format(ts);
const first = (n: string) => n.trim().split(/\s+/)[0] || "Your contact";

/** Rows that could need a reminder or an alert (the shortest setting reminds after 2 days). */
async function candidates(now: number, limit: number): Promise<Checkin[]> {
  const cutoff = now - (CHECKIN_MIN_DAYS * DAY - REMIND_BEFORE_MS);
  if (!dbOn()) return [...mem.values()].filter((c) => c.enabled && !c.alertedAt && c.lastSeenAt <= cutoff).slice(0, limit);
  const { data, error } = await adminClient()
    .from("safety_checkins")
    .select("*")
    .eq("enabled", true)
    .is("alerted_at", null)
    .lte("last_seen_at", new Date(cutoff).toISOString())
    .order("last_seen_at", { ascending: true })
    .limit(limit)
    .returns<Row[]>();
  if (error) throw new Error(error.message);
  return (data ?? []).map(fromRow);
}

/**
 * Marks the row as reminded/alerted only if nothing changed since we read it
 * (a check-in in the meantime wins, and two sweeps never both send).
 */
async function claim(c: Checkin, field: "reminded_at" | "alerted_at", now: number): Promise<boolean> {
  if (!dbOn()) {
    const m = mem.get(c.ownerKey);
    if (!m || m.lastSeenAt !== c.lastSeenAt || (field === "alerted_at" ? m.alertedAt : m.remindedAt)) return false;
    if (field === "alerted_at") m.alertedAt = now;
    else m.remindedAt = now;
    return true;
  }
  const { data, error } = await adminClient()
    .from("safety_checkins")
    .update({ [field]: new Date(now).toISOString() })
    .eq("owner_key", c.ownerKey)
    .eq("last_seen_at", new Date(c.lastSeenAt).toISOString())
    .is(field, null)
    .select("owner_key");
  if (error) throw new Error(error.message);
  return (data ?? []).length === 1;
}

/** Partner customers (owner keys "p_…") are handled by the partner Safety API; the cron route passes these in. */
export type PartnerCheckinHooks = {
  missed: (c: Checkin, text: { title: string; body: string }) => Promise<void>;
  reminder: (c: Checkin, deadline: number) => Promise<void>;
};

export async function runCheckinSweep(
  now = Date.now(),
  limit = 300,
  partnerHooks?: PartnerCheckinHooks,
): Promise<{ checked: number; reminded: number; alerted: number; skipped: number }> {
  const rows = await candidates(now, limit);
  let reminded = 0,
    alerted = 0,
    skipped = 0;

  for (const c of rows) {
    try {
      const deadline = deadlineOf(c);
      if (now < deadline - REMIND_BEFORE_MS) continue;
      const partner = c.ownerKey.startsWith("p_");
      // App users need someone to alert; a partner's control room gets the incident regardless.
      if (!partner && !(await listContacts(c.ownerKey)).length) {
        skipped++;
        continue; // nobody to alert; try again once they add someone
      }
      const name = first(c.ownerName);

      if (now >= deadline) {
        if (!(await claim(c, "alerted_at", now))) continue;
        const days = Math.floor((now - c.lastSeenAt) / DAY);
        const loc = c.lastLocation;
        const title = `${name} hasn't checked in for ${days} days`;
        const body =
          `${name} last checked in on ${when(c.lastSeenAt)} and asked us to tell you if ${days} days passed without one. ` +
          `It may be nothing (a lost or flat phone), but please try to reach ${name} or people they're likely with. ` +
          `If you can't, report it to SAPS on 10111.` +
          (loc ? ` Last known location (${when(loc.at)}) is below.` : "");
        if (partner) {
          if (!partnerHooks) continue;
          await partnerHooks.missed(c, { title, body });
        } else {
          const send = await raiseAlert({
            ownerKey: c.ownerKey,
            ownerName: c.ownerName,
            kind: "CHECKIN",
            title: `${name} hasn't opened CoveyPay in ${days} days`,
            body: body.replace("last checked in", "last opened CoveyPay").replace("without one", "without a check-in"),
            location: loc ? { lat: loc.lat, lng: loc.lng, accuracyM: loc.accuracyM } : null,
          });
          await send();
        }
        alerted++;
      } else if (!c.remindedAt) {
        if (!(await claim(c, "reminded_at", now))) continue;
        if (partner) {
          if (!partnerHooks) continue;
          await partnerHooks.reminder(c, deadline);
          reminded++;
          continue;
        }
        const subs = await accountSubscriptions(c.ownerKey).catch(() => []);
        if (subs.length) {
          await sendToSubscriptions(subs, {
            title: "Open CoveyPay to check in",
            body: `If you don't open CoveyPay by ${when(deadline)}, your safety contacts will be alerted.`,
            url: "/dashboard",
            tag: "checkin-reminder",
            urgent: true,
            requireInteraction: true,
          }).catch(() => []);
        }
        reminded++;
      }
    } catch (e) {
      console.error("[checkin] sweep failed for one owner:", (e as Error).message);
    }
  }
  return { checked: rows.length, reminded, alerted, skipped };
}

/** After an alert went out, the owner opened the app again: tell the contacts. */
export async function openedAgainAlert(ownerKey: string, ownerName: string) {
  const name = first(ownerName);
  return raiseAlert({
    ownerKey,
    ownerName,
    kind: "SAFE",
    title: `${name} opened CoveyPay again`,
    body: `${name} opened the app on ${when(Date.now())}. Check in with them to be sure they're OK.`,
  });
}

/** Sandbox demos: mark the alert as sent now (so a later check-in reports "back again"). */
export async function markCheckinAlerted(ownerKey: string, now = Date.now()) {
  if (!dbOn()) {
    const c = mem.get(ownerKey);
    if (c) c.alertedAt = now;
    return;
  }
  await adminClient().from("safety_checkins").update({ alerted_at: new Date(now).toISOString() }).eq("owner_key", ownerKey);
}
