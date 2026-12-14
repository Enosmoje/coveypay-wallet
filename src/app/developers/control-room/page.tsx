import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/Logo";
import { ControlRoom } from "./ControlRoom";

export const metadata: Metadata = {
  title: "Control room demo · CoveyPay Safety API",
  description: "See how an insurer's or security company's control room receives CoveyPay incidents and moves them from alert to dispatch.",
  robots: { index: false },
};

export default function ControlRoomPage() {
  return (
    <div className="min-h-dvh bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 px-4">
          <Logo href="/" dark />
          <nav aria-label="Developers" className="flex items-center gap-4 text-sm">
            <Link href="/developers" className="text-slate-200 hover:text-white">
              Developer console
            </Link>
            <Link href="/developers/reference#grp-Incidents" className="text-slate-200 hover:text-white">
              API reference
            </Link>
          </nav>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-7xl space-y-5 px-4 py-6">
        <div>
          <p className="text-sm font-medium uppercase tracking-wide text-lagoon-400">Sandbox demo</p>
          <h1 className="text-2xl font-semibold text-white sm:text-3xl">Control room</h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-200">
            What an insurer&apos;s or security company&apos;s control room sees. CoveyPay opens an incident when a customer can&apos;t press a panic button: they
            entered their Safety PIN, missed a check-in, or their spending looks forced. Your team dispatches; their guardians follow along. In production these
            arrive instantly by signed webhook.
          </p>
        </div>
        <ControlRoom />
      </main>
    </div>
  );
}
