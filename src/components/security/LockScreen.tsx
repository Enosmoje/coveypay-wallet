"use client";

import { useEffect, useState } from "react";
import { startAuthentication } from "@simplewebauthn/browser";
import { ArrowLeft, Eye, Fingerprint, KeyRound, Loader2, LockKeyhole, LogOut, ScanFace } from "lucide-react";
import { Button } from "@/components/ui";
import { Disclaimer, Logo } from "@/components/Logo";
import { LivenessScanner } from "./LivenessScanner";
import { PinInput } from "./PinInput";
import { locationHeaders } from "@/lib/safety/clientLocation";

type Status = { passkeys: { label: string }[]; email: string | null; unlockWindowMin: number; needPin?: boolean; mode?: "account" | "demo" };

/**
 * Shown to signed-in users until they pass fingerprint / Face ID, a live face
 * scan or an eye scan. The server enforces the same rule: the wallet API
 * returns nothing while the account is locked.
 */
export function LockScreen({ onUnlocked }: { onUnlocked: () => void }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [mode, setMode] = useState<"choose" | "face" | "eye" | "pin">("choose");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/auth/status", { cache: "no-store" })
      .then((r) => r.json())
      .then((s: Status) => {
        setStatus(s);
        if (s.needPin) setMode("pin");
      })
      .catch(() => setStatus({ passkeys: [], email: null, unlockWindowMin: 30 }));
  }, []);

  /** After a fingerprint / face / eye check: ask for the PIN if one is set. */
  async function afterScan() {
    try {
      const res = await fetch("/api/auth/status", { cache: "no-store" });
      if (!res.ok) throw new Error(`status ${res.status}`);
      const s: Status = await res.json();
      if (s.needPin) {
        setErr(null);
        setMode("pin");
        return;
      }
    } catch {
      // Stay locked: the server enforces the PIN anyway, so don't look unlocked.
      setErr("Couldn't reach CoveyPay. Check your connection and try again.");
      return;
    }
    onUnlocked();
  }

  async function submitPin() {
    if (pin.length < 4) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch("/api/safety", {
        method: "POST",
        headers: { "content-type": "application/json", ...(await locationHeaders()) },
        body: JSON.stringify({ action: "unlockPin", pin }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.status === 423) {
        setMode("choose");
        throw new Error(j.error || "Verify it's you first.");
      }
      if (!r.ok) throw new Error(j.error || "Wrong PIN.");
      onUnlocked();
    } catch (e) {
      setErr((e as Error).message);
      setPin("");
    } finally {
      setBusy(false);
    }
  }

  const hasPasskey = (status?.passkeys.length ?? 0) > 0;

  async function fingerprint() {
    setBusy(true);
    setErr(null);
    try {
      const o = await fetch("/api/auth/passkey/login-options", { method: "POST" });
      const optionsJSON = await o.json();
      if (!o.ok) throw new Error(optionsJSON.error);
      const response = await startAuthentication({ optionsJSON });
      const v = await fetch("/api/auth/passkey/login-verify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ response }),
      });
      const j = await v.json();
      if (!v.ok || !j.verified) throw new Error(j.error || "Not recognised");
      await afterScan();
    } catch (e) {
      setErr((e as Error).name === "NotAllowedError" ? "Cancelled or not recognised. Try again, or use a face scan." : (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    await fetch("/api/auth/signout", { method: "POST" });
    window.location.href = "/login";
  }

  return (
    <div className="flex min-h-dvh flex-col bg-mist">
      <header className="weave relative bg-gradient-to-r from-navy-900 via-navy-800 to-navy-700 shadow-sm">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4">
          <Logo dark href="/dashboard" />
          <button onClick={signOut} className="flex items-center gap-1.5 text-sm text-white/80 hover:text-white">
            <LogOut className="h-4 w-4" /> Sign out
          </button>
        </div>
      </header>

      <main className="flex flex-1 justify-center px-4 py-8">
        <div className="w-full max-w-sm space-y-5">
          {mode === "pin" ? (
            <div className="space-y-5 rounded-3xl border border-mist-deep bg-white p-6 text-center shadow-sm">
              <span className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-lagoon-100 text-lagoon-700">
                <KeyRound className="h-8 w-8" aria-hidden />
              </span>
              <div>
                <h1 className="text-xl font-semibold text-slate-900">Enter your PIN</h1>
                <p className="mt-1 text-sm text-slate-600">One more step to open your wallet.</p>
              </div>
              <PinInput id="unlock-pin" label="PIN" value={pin} onChange={setPin} onEnter={submitPin} autoFocus />
              {err && (
                <p role="alert" className="text-sm text-rose-600">
                  {err}
                </p>
              )}
              <Button variant="teal" size="lg" className="w-full" loading={busy} disabled={pin.length < 4} onClick={submitPin}>
                Unlock
              </Button>
            </div>
          ) : mode === "choose" ? (
            <div className="space-y-5 rounded-3xl border border-mist-deep bg-white p-6 text-center shadow-sm">
              <span className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-lagoon-100 text-lagoon-700">
                <LockKeyhole className="h-8 w-8" />
              </span>
              <div>
                <h1 className="text-xl font-semibold text-slate-900">Verify it&apos;s you</h1>
                <p className="mt-1 text-sm text-slate-500">
                  Your wallet stays locked until you confirm with one of these.
                  {status?.email && (
                    <>
                      {" "}
                      Signed in as <strong className="text-slate-700">{status.email}</strong>.
                    </>
                  )}
                </p>
              </div>

              {!status ? (
                <Loader2 className="mx-auto h-6 w-6 animate-spin text-slate-400" />
              ) : (
                <div className="space-y-2">
                  {hasPasskey && (
                    <Button variant="teal" size="lg" className="w-full" loading={busy} onClick={fingerprint}>
                      <Fingerprint className="h-5 w-5" /> Fingerprint / Face ID
                    </Button>
                  )}
                  <Button variant={hasPasskey ? "outline" : "teal"} size="lg" className="w-full" onClick={() => setMode("face")}>
                    <ScanFace className="h-5 w-5" /> Face scan
                  </Button>
                  <Button variant="outline" size="lg" className="w-full" onClick={() => setMode("eye")}>
                    <Eye className="h-5 w-5" /> Eye scan
                  </Button>
                </div>
              )}

              {err && <p className="text-sm text-rose-600">{err}</p>}

              <p className="text-xs text-slate-400">
                {hasPasskey
                  ? `You'll be asked again after ${status?.unlockWindowMin ?? 30} minutes or when you sign in again.`
                  : "Tip: after unlocking, set up fingerprint / Face ID in Security for one-tap unlocking next time."}
              </p>
            </div>
          ) : (
            <div className="space-y-4 rounded-3xl border border-mist-deep bg-white p-5 shadow-sm">
              <button onClick={() => setMode("choose")} className="flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
                <ArrowLeft className="h-4 w-4" /> Other ways to verify
              </button>
              <LivenessScanner key={mode} kind={mode} onPassed={() => setTimeout(() => void afterScan(), 700)} />
            </div>
          )}
        </div>
      </main>
      <footer className="px-4 pb-5">
        <Disclaimer />
      </footer>
    </div>
  );
}
