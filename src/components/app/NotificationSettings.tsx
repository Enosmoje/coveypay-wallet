"use client";

import { useEffect, useState } from "react";
import { Bell, BellOff, BellRing, Send } from "lucide-react";
import { Button } from "@/components/ui";
import { isStandalone, platform } from "./useInstall";
import { getPushEndpoint, setPushEndpoint } from "@/lib/pushClient";

type Status = { configured: boolean; publicKey: string | null; devices: number; thisDevice: boolean };

function b64ToUint8(base64: string) {
  const pad = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

function deviceLabel() {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua)) return "iPad";
  if (/Android/.test(ua)) return "Android phone";
  if (/Mac/.test(ua)) return "Mac";
  if (/Windows/.test(ua)) return "Windows PC";
  return "This device";
}

export function NotificationSettings() {
  const [status, setStatus] = useState<Status | null>(null);
  const [perm, setPerm] = useState<NotificationPermission | "unsupported">("default");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "err"; text: string } | null>(null);

  const supported = typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  const iosNeedsInstall = typeof window !== "undefined" && platform() === "ios" && !isStandalone();

  async function load() {
    const ep = getPushEndpoint();
    const r = await fetch("/api/push", { headers: ep ? { "x-push-endpoint": ep } : {} });
    if (r.ok) setStatus(await r.json());
  }

  useEffect(() => {
    setPerm(supported ? Notification.permission : "unsupported");
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function enable() {
    if (!status?.publicKey) return;
    setBusy(true);
    setMsg(null);
    try {
      const p = await Notification.requestPermission();
      setPerm(p);
      if (p !== "granted") throw new Error("Notifications were blocked. Allow them for this site in your browser or phone settings.");
      const reg = (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.register("/sw.js"));
      await navigator.serviceWorker.ready;
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToUint8(status.publicKey) }));
      const r = await fetch("/api/push", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "subscribe", subscription: sub.toJSON(), label: deviceLabel() }),
      });
      if (!r.ok) throw new Error((await r.json()).error || "Couldn't turn on notifications.");
      setPushEndpoint(sub.endpoint);
      setMsg({ tone: "ok", text: "Notifications are on for this device." });
      await test(true);
      await load();
    } catch (e) {
      setMsg({ tone: "err", text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await fetch("/api/push", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "unsubscribe", endpoint: sub.endpoint }) });
        await sub.unsubscribe();
      }
      setPushEndpoint(null);
      setMsg({ tone: "ok", text: "Notifications are off for this device." });
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function test(silent = false) {
    const r = await fetch("/api/push", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "test" }) });
    if (!silent) setMsg(r.ok ? { tone: "ok", text: "Test sent. It should pop up in a few seconds." } : { tone: "err", text: "Couldn't send a test." });
  }

  const on = !!status?.thisDevice && perm === "granted";

  return (
    <section className="space-y-3 rounded-2xl border border-mist-deep bg-white p-4 shadow-sm">
      <div className="flex items-start gap-3">
        {on ? <BellRing className="mt-0.5 h-5 w-5 shrink-0 text-lagoon-600" /> : <Bell className="mt-0.5 h-5 w-5 shrink-0 text-slate-500" />}
        <div className="flex-1">
          <p className="font-medium text-slate-900">Notifications {on ? "on" : "off"}</p>
          <p className="text-xs text-slate-500">
            Purchase approvals (approve on your phone while buying on another device), receipts, declined payments, Scam Shield blocks and card security alerts.
          </p>
          {status && status.devices > 0 && (
            <p className="mt-1 text-xs text-slate-400">
              {status.devices} device{status.devices === 1 ? "" : "s"} receiving notifications
            </p>
          )}
        </div>
      </div>

      {!status ? null : !status.configured ? (
        <p className="rounded-xl bg-mist p-3 text-xs text-slate-600">Notifications aren&apos;t switched on for this site yet.</p>
      ) : !supported || iosNeedsInstall ? (
        <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-900">
          {iosNeedsInstall
            ? "On iPhone, notifications only work from the installed app. Install CoveyPay (below), open it from your home screen, then come back here."
            : "This browser doesn't support notifications. Try Chrome on Android, or the installed app on iPhone."}
        </p>
      ) : perm === "denied" ? (
        <p className="rounded-xl bg-rose-50 p-3 text-xs text-rose-800">
          Notifications are blocked for this site. Allow them in your browser or phone settings, then reload.
        </p>
      ) : on ? (
        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" size="sm" onClick={() => void test()}>
            <Send className="h-4 w-4" /> Send test
          </Button>
          <Button variant="ghost" size="sm" loading={busy} onClick={disable}>
            <BellOff className="h-4 w-4" /> Turn off
          </Button>
        </div>
      ) : (
        <Button variant="teal" className="w-full" loading={busy} onClick={enable}>
          <Bell className="h-4 w-4" /> Turn on notifications
        </Button>
      )}
      {msg && <p className={`text-sm ${msg.tone === "ok" ? "text-emerald-700" : "text-rose-600"}`}>{msg.text}</p>}
    </section>
  );
}
