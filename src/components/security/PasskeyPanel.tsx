"use client";

import { useEffect, useState } from "react";
import { browserSupportsWebAuthn, startAuthentication, startRegistration } from "@simplewebauthn/browser";
import { CheckCircle2, Fingerprint, Loader2, Smartphone, Trash2, XCircle } from "lucide-react";

type Msg = { tone: "ok" | "err"; text: string } | null;

export function PasskeyPanel({
  passkeys,
  onChange,
}: {
  passkeys: { label: string; createdAt: number }[];
  onChange: () => void;
}) {
  const [supported, setSupported] = useState<boolean | null>(null);
  const [platform, setPlatform] = useState<boolean | null>(null);
  const [busy, setBusy] = useState<"register" | "login" | "remove" | null>(null);
  const [msg, setMsg] = useState<Msg>(null);

  useEffect(() => {
    const ok = browserSupportsWebAuthn();
    setSupported(ok);
    if (ok && window.PublicKeyCredential?.isUserVerifyingPlatformAuthenticatorAvailable) {
      window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().then(setPlatform).catch(() => setPlatform(false));
    } else setPlatform(false);
  }, []);

  async function call(path: string, body?: unknown) {
    const res = await fetch(`/api/auth/passkey/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Request failed");
    return data;
  }

  async function register() {
    setBusy("register");
    setMsg(null);
    try {
      const optionsJSON = await call("register-options");
      const response = await startRegistration({ optionsJSON });
      await call("register-verify", { response, label: deviceLabel() });
      setMsg({ tone: "ok", text: "Fingerprint / Face ID is set up on this device." });
      onChange();
    } catch (e) {
      setMsg({ tone: "err", text: friendly(e) });
    } finally {
      setBusy(null);
    }
  }

  async function login() {
    setBusy("login");
    setMsg(null);
    try {
      const optionsJSON = await call("login-options");
      const response = await startAuthentication({ optionsJSON });
      await call("login-verify", { response });
      setMsg({ tone: "ok", text: "Verified. It's really you." });
      onChange();
    } catch (e) {
      setMsg({ tone: "err", text: friendly(e) });
    } finally {
      setBusy(null);
    }
  }

  async function removeAll() {
    setBusy("remove");
    try {
      await call("remove-all");
      setMsg(null);
      onChange();
    } finally {
      setBusy(null);
    }
  }

  if (supported === false) {
    return (
      <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">
        This browser doesn&apos;t support passkeys. Use a recent Chrome, Safari, Edge or Samsung Internet.
      </p>
    );
  }

  const has = passkeys.length > 0;

  return (
    <div className="space-y-4">
      <div className="grid place-items-center py-4">
        <div className="relative grid h-28 w-28 place-items-center rounded-full bg-gradient-to-br from-emerald-50 to-slate-100 ring-1 ring-slate-200">
          {busy && busy !== "remove" && <span className="absolute inset-0 animate-ping rounded-full bg-emerald-300/40" />}
          <Fingerprint className="h-14 w-14 text-emerald-600" strokeWidth={1.25} />
        </div>
      </div>

      {platform === false && (
        <p className="flex items-start gap-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
          <Smartphone className="mt-0.5 h-4 w-4 shrink-0" />
          No fingerprint reader or face camera found on this device. Your browser will offer to use your phone instead
          (scan a QR code).
        </p>
      )}

      {has ? (
        <div className="space-y-2">
          <button
            onClick={login}
            disabled={!!busy}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {busy === "login" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Fingerprint className="h-4 w-4" />}
            Verify with fingerprint / Face ID
          </button>
          <button
            onClick={register}
            disabled={!!busy}
            className="w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            Add another device
          </button>
        </div>
      ) : (
        <button
          onClick={register}
          disabled={!!busy}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-3 font-medium text-white hover:bg-slate-800 disabled:opacity-60"
        >
          {busy === "register" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Fingerprint className="h-4 w-4" />}
          Set up fingerprint / Face ID
        </button>
      )}

      {msg && (
        <p
          className={`flex items-center gap-2 rounded-lg p-3 text-sm ${
            msg.tone === "ok" ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"
          }`}
        >
          {msg.tone === "ok" ? <CheckCircle2 className="h-4 w-4" /> : <XCircle className="h-4 w-4" />}
          {msg.text}
        </p>
      )}

      {has && (
        <div className="border-t border-slate-100 pt-3">
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-400">Registered devices</p>
          <ul className="space-y-1 text-sm text-slate-700">
            {passkeys.map((p) => (
              <li key={p.createdAt} className="flex justify-between">
                <span>{p.label}</span>
                <span className="text-slate-400">{new Date(p.createdAt).toLocaleDateString("en-ZA")}</span>
              </li>
            ))}
          </ul>
          <button
            onClick={removeAll}
            disabled={!!busy}
            className="mt-2 flex items-center gap-1 text-xs text-rose-600 hover:underline"
          >
            <Trash2 className="h-3 w-3" /> Remove all
          </button>
        </div>
      )}
    </div>
  );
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

function friendly(e: unknown): string {
  const err = e as Error & { name?: string };
  if (err?.name === "NotAllowedError") return "Cancelled, or the fingerprint / face check didn't complete.";
  if (err?.name === "InvalidStateError") return "This device is already registered.";
  if (err?.name === "SecurityError") return "Passkeys need HTTPS (or localhost). Open the deployed site over https://.";
  return err?.message || "Something went wrong.";
}
