"use client";

import { useEffect, useState } from "react";
import { Accessibility, Fingerprint } from "lucide-react";
import { Switch } from "@/components/ui";
import { getPref, setPref, speak } from "@/lib/a11y";

export function AccessibilitySettings() {
  const [voice, setVoice] = useState(false);
  const [large, setLarge] = useState(false);
  useEffect(() => {
    setVoice(getPref("voice"));
    setLarge(getPref("largeText"));
  }, []);

  return (
    <section className="space-y-3 rounded-2xl border border-mist-deep bg-white p-4 shadow-sm" aria-labelledby="a11y-h">
      <h2 id="a11y-h" className="flex items-center gap-2 font-medium text-slate-900">
        <Accessibility className="h-5 w-5 text-violet-600" /> Accessibility
      </h2>
      <div className="flex items-center gap-3">
        <div className="flex-1">
          <p id="a11y-voice" className="text-sm font-medium text-slate-900">Spoken guidance for scans</p>
          <p className="text-xs text-slate-500">Reads each face and eye scan step out loud (blink, turn left…), with a vibration when a step is done.</p>
        </div>
        <Switch
          checked={voice}
          aria-labelledby="a11y-voice"
          onCheckedChange={(v) => {
            setVoice(v);
            setPref("voice", v);
            speak(v ? "Spoken guidance on." : "Spoken guidance off.", { force: true });
          }}
        />
      </div>
      <div className="flex items-center gap-3">
        <div className="flex-1">
          <p id="a11y-large" className="text-sm font-medium text-slate-900">Larger text</p>
          <p className="text-xs text-slate-500">Makes all text in CoveyPay bigger on this device.</p>
        </div>
        <Switch
          checked={large}
          aria-labelledby="a11y-large"
          onCheckedChange={(v) => {
            setLarge(v);
            setPref("largeText", v);
          }}
        />
      </div>
      <p className="flex items-start gap-2 rounded-xl bg-mist p-3 text-xs text-slate-600">
        <Fingerprint className="mt-0.5 h-4 w-4 shrink-0 text-lagoon-700" />
        Using a screen reader (TalkBack or VoiceOver)? Fingerprint / Face ID is the easiest way to unlock and approve payments: set it up once on the Fingerprint tab. Charts also have a table view.
      </p>
    </section>
  );
}
