import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { adminClient, supabaseConfigured } from "@/lib/supabase/server";
import { randomId } from "@/lib/security/signed";
import { sendToSubscriptions, type PushSub } from "@/lib/push";
import { WalletError } from "@/lib/wallet/engine";
import { mapLink, type GeoPoint } from "./location";
import { normalisePhone, sendSms } from "./sms";

/**
 * Safety contacts ("guardians") and the alerts they receive.
 *
 * A contact needs no account: the owner shares a private invite link (e.g. on
 * WhatsApp). Opening it shows the alerts page, where they turn on
 * notifications for their phone. Only a hash of the link's secret is stored.
 * Stored in Supabase; without a database (local dev) they live in memory.
 */

export const MAX_CONTACTS = 5;

export type AlertKind = "DURESS" | "ANOMALY" | "SAFE" | "TEST" | "PIN_LOCK" | "CHECKIN" | "RESPONSE";

export type SafetyContact = {
  id: string;
  ownerKey: string;
  ownerName: string;
  name: string;
  relation: string | null;
  phone: string | null;
  tokenHash: string;
  pushSubs: PushSub[];
  acceptedAt: number | null;
  createdAt: number;
};

export type SafetyAlert = {
  id: string;
  ownerKey: string;
  kind: AlertKind;
  title: string;
  body: string;
  location: GeoPoint | null;
  createdAt: number;
};

/** What the owner's Safety page sees about a contact. */
export type PublicContact = {
  id: string;
  name: string;
  relation: string | null;
  phone: string | null;
  accepted: boolean;
  devices: number;
};

const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");
const firstName = (n: string) => n.trim().split(/\s+/)[0] || n;

// ---------- storage ----------

type ContactRow = {
  id: string;
  owner_key: string;
  owner_name: string;
  name: string;
  relation: string | null;
  phone: string | null;
  token_hash: string;
  push_subs: PushSub[] | null;
  accepted_at: string | null;
  created_at: string;
};
type AlertRow = {
  id: string;
  owner_key: string;
  kind: AlertKind;
  title: string;
  body: string;
  lat: number | null;
  lng: number | null;
  accuracy_m: number | null;
  created_at: string;
};

const fromContactRow = (r: ContactRow): SafetyContact => ({
  id: r.id,
  ownerKey: r.owner_key,
  ownerName: r.owner_name,
  name: r.name,
  relation: r.relation,
  phone: r.phone,
  tokenHash: r.token_hash,
  pushSubs: r.push_subs ?? [],
  acceptedAt: r.accepted_at ? Date.parse(r.accepted_at) : null,
  createdAt: Date.parse(r.created_at),
});
const fromAlertRow = (r: AlertRow): SafetyAlert => ({
  id: r.id,
  ownerKey: r.owner_key,
  kind: r.kind,
  title: r.title,
  body: r.body,
  location: r.lat !== null && r.lng !== null ? { lat: r.lat, lng: r.lng, accuracyM: r.accuracy_m } : null,
  createdAt: Date.parse(r.created_at),
});

type Mem = { contacts: SafetyContact[]; alerts: SafetyAlert[] };
const mem: Mem = ((globalThis as { __cpSafety?: Mem }).__cpSafety ??= { contacts: [], alerts: [] });
const dbOn = () => supabaseConfigured();

export async function listContacts(ownerKey: string): Promise<SafetyContact[]> {
  if (!dbOn()) return mem.contacts.filter((c) => c.ownerKey === ownerKey);
  const { data, error } = await adminClient()
    .from("safety_contacts")
    .select("*")
    .eq("owner_key", ownerKey)
    .order("created_at", { ascending: true })
    .returns<ContactRow[]>();
  if (error) throw new Error(`Couldn't load safety contacts: ${error.message}`);
  return (data ?? []).map(fromContactRow);
}

export const toPublicContact = (c: SafetyContact): PublicContact => ({
  id: c.id,
  name: c.name,
  relation: c.relation,
  phone: c.phone ? `${c.phone.slice(0, 3)} ${c.phone.slice(3, 5)} ••• ${c.phone.slice(-4)}` : null,
  accepted: !!c.acceptedAt,
  devices: c.pushSubs.length,
});

export async function addContact(
  ownerKey: string,
  ownerName: string,
  input: { name: unknown; relation?: unknown; phone?: unknown },
): Promise<{ contact: SafetyContact; token: string }> {
  const name = typeof input.name === "string" ? input.name.trim().slice(0, 60) : "";
  if (!name) throw new WalletError("Enter your contact's name.");
  const relation = typeof input.relation === "string" && input.relation.trim() ? input.relation.trim().slice(0, 40) : null;
  const phone = input.phone ? normalisePhone(input.phone) : null;
  if (input.phone && String(input.phone).trim() && !phone) throw new WalletError("That phone number doesn't look right. Try 082 123 4567.");
  const existing = await listContacts(ownerKey);
  if (existing.length >= MAX_CONTACTS) throw new WalletError(`You can have up to ${MAX_CONTACTS} safety contacts.`);

  const token = randomId(24);
  const contact: SafetyContact = {
    id: randomUUID(),
    ownerKey,
    ownerName: firstName(ownerName),
    name,
    relation,
    phone,
    tokenHash: hashToken(token),
    pushSubs: [],
    acceptedAt: null,
    createdAt: Date.now(),
  };
  if (!dbOn()) {
    mem.contacts.push(contact);
  } else {
    const { error } = await adminClient().from("safety_contacts").insert({
      id: contact.id,
      owner_key: ownerKey,
      owner_name: contact.ownerName,
      name,
      relation,
      phone,
      token_hash: contact.tokenHash,
    });
    if (error) throw new Error(`Couldn't add the contact: ${error.message}`);
  }
  return { contact, token };
}

/** A new invite link; the old one stops working. */
export async function newInviteLink(ownerKey: string, id: string): Promise<string> {
  const token = randomId(24);
  if (!dbOn()) {
    const c = mem.contacts.find((x) => x.ownerKey === ownerKey && x.id === id);
    if (!c) throw new WalletError("Contact not found.");
    c.tokenHash = hashToken(token);
    return token;
  }
  const { data, error } = await adminClient()
    .from("safety_contacts")
    .update({ token_hash: hashToken(token) })
    .eq("owner_key", ownerKey)
    .eq("id", id)
    .select("id");
  if (error) throw new Error(error.message);
  if (!data?.length) throw new WalletError("Contact not found.");
  return token;
}

export async function removeContact(ownerKey: string, id: string) {
  if (!dbOn()) {
    mem.contacts = mem.contacts.filter((c) => !(c.ownerKey === ownerKey && c.id === id));
    return;
  }
  const { error } = await adminClient().from("safety_contacts").delete().eq("owner_key", ownerKey).eq("id", id);
  if (error) throw new Error(error.message);
}

export async function contactByToken(token: string): Promise<SafetyContact | null> {
  if (typeof token !== "string" || token.length < 20 || token.length > 100) return null;
  const h = hashToken(token);
  if (!dbOn()) return mem.contacts.find((c) => c.tokenHash === h) ?? null;
  const { data } = await adminClient().from("safety_contacts").select("*").eq("token_hash", h).maybeSingle<ContactRow>();
  return data ? fromContactRow(data) : null;
}

export async function setContactPush(contact: SafetyContact, subs: PushSub[]) {
  const list = subs.slice(-3);
  if (!dbOn()) {
    const c = mem.contacts.find((x) => x.id === contact.id);
    if (c) {
      c.pushSubs = list;
      c.acceptedAt ??= Date.now();
    }
    return;
  }
  const { error } = await adminClient()
    .from("safety_contacts")
    .update({ push_subs: list, accepted_at: new Date(contact.acceptedAt ?? Date.now()).toISOString() })
    .eq("id", contact.id);
  if (error) throw new Error(error.message);
}

export async function markAccepted(contact: SafetyContact) {
  if (contact.acceptedAt) return;
  if (!dbOn()) {
    const c = mem.contacts.find((x) => x.id === contact.id);
    if (c) c.acceptedAt = Date.now();
    return;
  }
  await adminClient().from("safety_contacts").update({ accepted_at: new Date().toISOString() }).eq("id", contact.id);
}

export async function listAlerts(ownerKey: string, limit = 20, sinceMs?: number): Promise<SafetyAlert[]> {
  if (!dbOn()) {
    return mem.alerts
      .filter((a) => a.ownerKey === ownerKey && (!sinceMs || a.createdAt > sinceMs))
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, limit);
  }
  let q = adminClient().from("safety_alerts").select("*").eq("owner_key", ownerKey).order("created_at", { ascending: false }).limit(limit);
  if (sinceMs) q = q.gt("created_at", new Date(sinceMs).toISOString());
  const { data, error } = await q.returns<AlertRow[]>();
  if (error) throw new Error(error.message);
  return (data ?? []).map(fromAlertRow);
}

async function recordAlert(a: Omit<SafetyAlert, "id" | "createdAt">): Promise<SafetyAlert> {
  const alert: SafetyAlert = { ...a, id: randomUUID(), createdAt: Date.now() };
  if (!dbOn()) {
    mem.alerts.push(alert);
    if (mem.alerts.length > 500) mem.alerts.splice(0, mem.alerts.length - 500);
    return alert;
  }
  const { error } = await adminClient().from("safety_alerts").insert({
    id: alert.id,
    owner_key: a.ownerKey,
    kind: a.kind,
    title: a.title.slice(0, 120),
    body: a.body.slice(0, 600),
    lat: a.location?.lat ?? null,
    lng: a.location?.lng ?? null,
    accuracy_m: a.location?.accuracyM ?? null,
  });
  if (error) console.error("[safety] alert not stored:", error.message);
  return alert;
}

// ---------- sending ----------

/**
 * Stores the alert (so the contact's page shows it) and returns a function
 * that sends it to every contact's phones (push, plus SMS when configured).
 * Run the returned function with after() so a payment is never slowed down.
 */
export async function raiseAlert(input: {
  ownerKey: string;
  ownerName: string;
  kind: AlertKind;
  title: string;
  body: string;
  location?: GeoPoint | null;
  /** Name shown in SMS for partner customers (e.g. the bank's name). */
  brand?: string;
  /** false: push only (partner sandbox never sends SMS). */
  sms?: boolean;
}): Promise<() => Promise<void>> {
  const contacts = await listContacts(input.ownerKey);
  if (!contacts.length) return async () => {};
  const alert = await recordAlert({
    ownerKey: input.ownerKey,
    kind: input.kind,
    title: input.title,
    body: input.body,
    location: input.location ?? null,
  });
  const urgent = alert.kind === "DURESS" || alert.kind === "ANOMALY" || alert.kind === "PIN_LOCK" || alert.kind === "CHECKIN";
  const where = alert.location ? ` Location: ${mapLink(alert.location)}` : "";

  return async () => {
    await Promise.allSettled(
      contacts.map(async (c) => {
        const gone = await sendToSubscriptions(c.pushSubs, {
          title: alert.title,
          body: alert.body,
          url: "/guardian", // the contact's phone remembers its own private link
          tag: `safety-${alert.id}`,
          urgent,
          requireInteraction: urgent,
        }).catch((): string[] => []);
        if (gone.length) await setContactPush(c, c.pushSubs.filter((s) => !gone.includes(s.endpoint))).catch(() => {});
        if (c.phone && input.sms !== false) await sendSms(c.phone, `${input.brand ?? "CoveyPay"} safety alert: ${alert.title}. ${alert.body}${where}`);
      }),
    );
  };
}

/** Everything stored for one owner: used when a partner deletes a customer. */
export async function eraseOwner(ownerKey: string) {
  if (!dbOn()) {
    mem.contacts = mem.contacts.filter((c) => c.ownerKey !== ownerKey);
    mem.alerts = mem.alerts.filter((a) => a.ownerKey !== ownerKey);
    return;
  }
  const db = adminClient();
  const [a, b] = await Promise.all([
    db.from("safety_contacts").delete().eq("owner_key", ownerKey),
    db.from("safety_alerts").delete().eq("owner_key", ownerKey),
  ]);
  if (a.error || b.error) throw new Error((a.error ?? b.error)!.message);
}
