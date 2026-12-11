"use client";

import { useEffect, useState } from "react";
import { Loader2, ShieldAlert } from "lucide-react";
import { Logo } from "@/components/Logo";
import { savedGuardianLinks } from "./links";

/** Opened from a safety-alert notification: go to this phone's saved safety page. */
export default function GuardianHome() {
  const [links, setLinks] = useState<{ token: string; owner: string }[] | null>(null);

  useEffect(() => {
    const l = savedGuardianLinks();
    if (l.length === 1) window.location.replace(`/guardian/${l[0].token}`);
    else setLinks(l);
  }, []);

  return (
    <main className="mx-auto max-w-md space-y-4 p-5">
      <Logo />
      {!links ? (
        <Loader2 className="mx-auto h-6 w-6 animate-spin text-slate-500" aria-label="Loading" />
      ) : links.length === 0 ? (
        <p className="rounded-2xl bg-white p-4 text-sm text-slate-700">
          <ShieldAlert className="mb-2 h-6 w-6 text-amber-600" aria-hidden />
          Open the safety link you were sent (for example on WhatsApp) on this phone to see alerts here.
        </p>
      ) : (
        <ul className="space-y-2">
          {links.map((l) => (
            <li key={l.token}>
              <a href={`/guardian/${l.token}`} className="block rounded-2xl bg-white p-4 font-medium text-navy-900 shadow-sm">
                Safety alerts for {l.owner}
              </a>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
