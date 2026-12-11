import "server-only";
import { cookies, headers } from "next/headers";
import * as webpush from "web-push";
import { adminClient, currentAccount } from "@/lib/supabase/server";
import { getOrCreateUser } from "@/lib/security/session";
import { sign, verify } from "@/lib/security/signed";

/**
 * Web Push (free, standards-based). Each device that turns notifications on
 * gives us a subscription (an endpoint URL + keys). Signed-in accounts keep
 * them in Supabase so every device of the user is notified; the demo keeps
 * them in a signed cookie for that browser.
 *
 * Env: NEXT_PUBLIC_VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (optional)
 */

export type PushSub = { endpoint: string; keys: { p256dh: string; auth: string } };

export type PushPayload = {
  title: string;
  body: string;
  url?: string;
  tag?: string;
  urgent?: boolean;
  requireInteraction?: boolean;
};

const COOKIE = "zw_push";
const YEAR = 60 * 60 * 24 * 365;

export const pushConfigured = () => !!(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);

let configured = false;
function setup() {
  if (configured || !pushConfigured()) return;
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT || "https://coveypay-wallet.vercel.app",
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!.trim(),
    process.env.VAPID_PRIVATE_KEY!.trim(),
  );
  configured = true;
}

function validSub(s: unknown): s is PushSub {
  const x = s as PushSub;
  return (
    !!x &&
    typeof x.endpoint === "string" &&
    /^https:\/\//.test(x.endpoint) &&
    x.endpoint.length < 1000 &&
    typeof x.keys?.p256dh === "string" &&
    typeof x.keys?.auth === "string" &&
    x.keys.p256dh.length < 200 &&
    x.keys.auth.length < 100
  );
}

type Cookie = { uid: string; subs: PushSub[] };

export async function listSubscriptions(): Promise<PushSub[]> {
  const account = await currentAccount();
  if (account) {
    const { data } = await adminClient()
      .from("push_subscriptions")
      .select("endpoint, p256dh, auth")
      .eq("user_id", account.id)
      .returns<{ endpoint: string; p256dh: string; auth: string }[]>();
    return (data ?? []).map((r) => ({ endpoint: r.endpoint, keys: { p256dh: r.p256dh, auth: r.auth } }));
  }
  const user = await getOrCreateUser();
  const c = verify<Cookie>((await cookies()).get(COOKIE)?.value);
  return c && c.uid === user.id ? c.subs : [];
}

export async function saveSubscription(sub: unknown, label: string) {
  if (!validSub(sub)) throw new Error("Invalid subscription");
  const account = await currentAccount();
  if (account) {
    const { error } = await adminClient()
      .from("push_subscriptions")
      .upsert(
        { endpoint: sub.endpoint, user_id: account.id, p256dh: sub.keys.p256dh, auth: sub.keys.auth, label: label.slice(0, 60) },
        { onConflict: "endpoint" },
      );
    if (error) throw new Error(error.message);
    return;
  }
  const user = await getOrCreateUser();
  const jar = await cookies();
  const c = verify<Cookie>(jar.get(COOKIE)?.value);
  const subs = (c && c.uid === user.id ? c.subs : []).filter((s) => s.endpoint !== sub.endpoint);
  subs.push({ endpoint: sub.endpoint, keys: sub.keys });
  jar.set(COOKIE, sign<Cookie>({ uid: user.id, subs: subs.slice(-3) }, YEAR), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: YEAR,
  });
}

export async function removeSubscription(endpoint: string) {
  const account = await currentAccount();
  if (account) {
    await adminClient().from("push_subscriptions").delete().eq("user_id", account.id).eq("endpoint", endpoint);
    return;
  }
  const user = await getOrCreateUser();
  const jar = await cookies();
  const c = verify<Cookie>(jar.get(COOKIE)?.value);
  if (!c || c.uid !== user.id) return;
  jar.set(COOKIE, sign<Cookie>({ uid: user.id, subs: c.subs.filter((s) => s.endpoint !== endpoint) }, YEAR), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: YEAR,
  });
}

/**
 * Collects who to notify NOW (while the request's cookies/session are
 * available) and returns a function that sends later, e.g. inside after().
 * `skipThisDevice` leaves out the device that made the request (it already
 * shows the same thing on screen).
 */
export async function preparePush(payload: PushPayload, opts: { skipThisDevice?: boolean } = {}) {
  if (!pushConfigured()) return async () => {};
  const [subs, h, account] = await Promise.all([listSubscriptions(), headers(), currentAccount()]);
  const mine = h.get("x-push-endpoint");
  const targets = subs.filter((s) => !(opts.skipThisDevice && mine && s.endpoint === mine));
  if (!targets.length) return async () => {};

  return async () => {
    setup();
    const body = JSON.stringify(payload);
    const gone: string[] = [];
    await Promise.allSettled(
      targets.map((s) =>
        webpush.sendNotification(s, body, { TTL: 300, urgency: payload.urgent ? "high" : "normal", timeout: 5000 }).catch((e: { statusCode?: number }) => {
          if (e?.statusCode === 404 || e?.statusCode === 410) gone.push(s.endpoint); // unsubscribed / expired
        }),
      ),
    );
    if (gone.length && account) {
      await adminClient().from("push_subscriptions").delete().eq("user_id", account.id).in("endpoint", gone);
    }
  };
}

/** Send to an explicit list of subscriptions (e.g. a safety contact's phones). Returns the endpoints that are gone. */
export async function sendToSubscriptions(subs: PushSub[], payload: PushPayload): Promise<string[]> {
  if (!pushConfigured() || !subs.length) return [];
  setup();
  const body = JSON.stringify(payload);
  const gone: string[] = [];
  await Promise.allSettled(
    subs.map((s) =>
      webpush
        .sendNotification(s, body, { TTL: 3600, urgency: payload.urgent ? "high" : "normal", timeout: 5000 })
        .catch((e: { statusCode?: number }) => {
          if (e?.statusCode === 404 || e?.statusCode === 410) gone.push(s.endpoint);
        }),
    ),
  );
  return gone;
}

export const isValidSubscription = (s: unknown): s is PushSub => validSub(s);

/** Push subscriptions of a signed-in account, for notifying them from someone else's request (e.g. money received). */
export async function accountSubscriptions(userId: string): Promise<PushSub[]> {
  if (!pushConfigured()) return [];
  const { data } = await adminClient()
    .from("push_subscriptions")
    .select("endpoint, p256dh, auth")
    .eq("user_id", userId)
    .returns<{ endpoint: string; p256dh: string; auth: string }[]>();
  return (data ?? []).map((r) => ({ endpoint: r.endpoint, keys: { p256dh: r.p256dh, auth: r.auth } }));
}
