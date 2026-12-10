import Link from "next/link";
import { Eye, Fingerprint, ScanFace, ShieldCheck } from "lucide-react";

// Placeholder landing page; the full wallet landing page arrives in the prototype phase.
export default function Home() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-16 text-center">
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700">
        <ShieldCheck className="h-3.5 w-3.5" /> Security module preview
      </span>
      <h1 className="mt-4 text-3xl font-semibold tracking-tight sm:text-4xl">
        Hold ZAR. Shop globally. Prove it&apos;s you.
      </h1>
      <p className="mx-auto mt-3 max-w-xl text-slate-600">
        CoveyPay protects every risky payment with fingerprint / Face ID, a live face check and an eye check, all
        running on your own device.
      </p>
      <div className="mt-8 grid gap-3 sm:grid-cols-3">
        {[
          { icon: Fingerprint, t: "Fingerprint / Face ID", d: "Bank-grade passkeys" },
          { icon: ScanFace, t: "Face liveness", d: "Random moves beat photos" },
          { icon: Eye, t: "Eye liveness", d: "Blink + gaze tracking" },
        ].map(({ icon: Icon, t, d }) => (
          <div key={t} className="rounded-2xl border border-slate-200 bg-white p-5">
            <Icon className="mx-auto h-8 w-8 text-emerald-600" strokeWidth={1.5} />
            <p className="mt-2 font-medium">{t}</p>
            <p className="text-sm text-slate-500">{d}</p>
          </div>
        ))}
      </div>
      <Link
        href="/security"
        className="mt-8 inline-flex rounded-xl bg-slate-900 px-5 py-3 font-medium text-white hover:bg-slate-800"
      >
        Open Security Center
      </Link>
    </div>
  );
}
