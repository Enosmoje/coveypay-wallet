"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Download, PlusSquare, Share, Smartphone, X } from "lucide-react";
import { Button } from "@/components/ui";
import { useInstall } from "./useInstall";

/** "Install CoveyPay" card. compact = dismissible banner on the wallet home. */
export function InstallCard({ compact = false }: { compact?: boolean }) {
  const { installed, canPrompt, platform, prompt } = useInstall();
  const [iosHelp, setIosHelp] = useState(false);
  const [hidden, setHidden] = useState(true);

  useEffect(() => {
    try {
      setHidden(compact && localStorage.getItem("cp_install_dismissed") === "1");
    } catch {
      setHidden(false);
    }
  }, [compact]);

  if (installed) {
    return compact ? null : (
      <section className="flex items-center gap-3 rounded-2xl border border-mist-deep bg-white p-4 text-sm shadow-sm">
        <CheckCircle2 className="h-5 w-5 text-emerald-600" /> CoveyPay is installed on this device.
      </section>
    );
  }
  if (hidden) return null;
  // Nothing useful to offer on desktop browsers that can't install.
  if (platform === "desktop" && !canPrompt && compact) return null;

  const dismiss = () => {
    try {
      localStorage.setItem("cp_install_dismissed", "1");
    } catch {}
    setHidden(true);
  };

  return (
    <section className="relative rounded-2xl border border-mist-deep bg-white p-4 shadow-sm">
      {compact && (
        <button onClick={dismiss} className="absolute right-2 top-2 rounded-full p-1.5 text-slate-400 hover:bg-mist" aria-label="Dismiss">
          <X className="h-4 w-4" />
        </button>
      )}
      <div className="flex items-start gap-3 pr-6">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icons/icon-192.png" alt="" className="h-11 w-11 rounded-xl" />
        <div className="flex-1">
          <p className="font-medium text-slate-900">Install CoveyPay</p>
          <p className="text-xs text-slate-500">Opens full-screen from your home screen, like a banking app, and lets us send payment alerts.</p>
        </div>
      </div>

      {platform === "ios" ? (
        iosHelp ? (
          <ol className="mt-3 space-y-2 rounded-xl bg-mist p-3 text-sm text-slate-700">
            <li className="flex items-center gap-2">
              <span className="font-semibold">1.</span> Tap the <Share className="inline h-4 w-4 text-sky-600" /> <strong>Share</strong> button in Safari&apos;s toolbar
            </li>
            <li className="flex items-center gap-2">
              <span className="font-semibold">2.</span> Scroll and tap <PlusSquare className="inline h-4 w-4" /> <strong>Add to Home Screen</strong>
            </li>
            <li className="flex items-center gap-2">
              <span className="font-semibold">3.</span> Tap <strong>Add</strong>, then open CoveyPay from your home screen
            </li>
            <li className="text-xs text-slate-500">Must be Safari on iPhone. Notifications on iPhone only work from the installed app (iOS 16.4 or newer).</li>
          </ol>
        ) : (
          <Button variant="teal" className="mt-3 w-full" onClick={() => setIosHelp(true)}>
            <Smartphone className="h-4 w-4" /> Show me how (iPhone)
          </Button>
        )
      ) : canPrompt ? (
        <Button variant="teal" className="mt-3 w-full" onClick={() => void prompt()}>
          <Download className="h-4 w-4" /> Install app
        </Button>
      ) : (
        <p className="mt-3 rounded-xl bg-mist p-3 text-xs text-slate-600">
          In Chrome, open the <strong>⋮ menu</strong> and choose <strong>Install app</strong> (or <strong>Add to Home screen</strong>).
        </p>
      )}
    </section>
  );
}
