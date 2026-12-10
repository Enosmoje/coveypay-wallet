"use client";

import { useState } from "react";
import { startAuthentication } from "@simplewebauthn/browser";
import { Fingerprint, ScanFace, ShieldCheck } from "lucide-react";
import { Button, Dialog, DialogContent } from "@/components/ui";
import { LivenessScanner } from "@/components/security/LivenessScanner";

/**
 * "Prove it's you" sheet for risky actions. Fingerprint / Face ID if the user
 * has a passkey on this device, otherwise (or as a fallback) a live face scan.
 */
export function StepUpDialog({
  reasons,
  hasPasskeys,
  onDone,
}: {
  reasons: string[] | null;
  hasPasskeys: boolean;
  onDone: (ok: boolean) => void;
}) {
  const [mode, setMode] = useState<"choose" | "face">("choose");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const open = reasons !== null;

  const close = (ok: boolean) => {
    setMode("choose");
    setErr(null);
    onDone(ok);
  };

  async function passkey() {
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
      if (!v.ok || !j.verified) throw new Error(j.error || "Verification failed");
      close(true);
    } catch (e) {
      const n = (e as Error).name;
      setErr(n === "NotAllowedError" ? "Cancelled or not recognised. Try again or use a face scan." : (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !v && close(false)}>
      <DialogContent title="Confirm it's you" description="Required for this action, to protect your money.">
        {mode === "choose" ? (
          <div className="space-y-4">
            <ul className="space-y-1.5 rounded-xl bg-slate-50 p-3 text-sm text-slate-700">
              {(reasons ?? []).map((r) => (
                <li key={r} className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600" /> {r}
                </li>
              ))}
            </ul>
            {hasPasskeys && (
              <Button variant="emerald" size="lg" className="w-full" loading={busy} onClick={passkey}>
                <Fingerprint className="h-5 w-5" /> Use fingerprint / Face ID
              </Button>
            )}
            <Button variant={hasPasskeys ? "outline" : "default"} size="lg" className="w-full" onClick={() => setMode("face")}>
              <ScanFace className="h-5 w-5" /> Quick face scan
            </Button>
            {!hasPasskeys && (
              <p className="text-center text-xs text-slate-500">
                Tip: set up fingerprint / Face ID in Security for one-tap approvals.
              </p>
            )}
            {err && <p className="text-center text-sm text-rose-600">{err}</p>}
          </div>
        ) : (
          <div className="space-y-3">
            <LivenessScanner kind="face" onPassed={() => setTimeout(() => close(true), 700)} />
            <Button variant="ghost" className="w-full" onClick={() => setMode("choose")}>
              Back
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
