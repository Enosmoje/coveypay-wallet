import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, BellRing, BookOpen, Radio, FileJson, KeyRound, Lock, ShieldAlert, Activity, Users } from "lucide-react";
import { Disclaimer, Logo } from "@/components/Logo";
import { ERROR_CODES, GUIDE } from "@/lib/partner/spec";
import { DevConsole } from "./DevConsole";

export const metadata: Metadata = {
  title: "Safety API for banks, insurers and security companies · CoveyPay",
  description: "Add a Safety PIN, guardian and check-in alerts and unusual-spending checks to your app, with incidents and signed webhooks for control rooms.",
};

const FEATURES = [
  {
    icon: ShieldAlert,
    title: "Safety PIN (duress) mode",
    text: "Your app checks the PIN. We tell you what to approve: only a small decoy balance can be spent, bigger payments show “Insufficient funds”.",
  },
  {
    icon: Users,
    title: "Guardian alerts",
    text: "Customers pick up to 5 trusted people. They get silent alerts with location on a private link — no app or account needed.",
  },
  {
    icon: Radio,
    title: "Incidents for control rooms",
    text: "Insurers and security companies get each emergency as an incident by signed webhook, with a location trail, and update it from acknowledged to dispatched to closed.",
  },
  {
    icon: Activity,
    title: "Unusual-spending checks",
    text: "Send each transaction; get back warning signs of forced spending and the guardians are told. You stay in charge of blocking.",
  },
];

const FLOW = [
  ["Register the customer", "POST /v1/customers with your own reference and their first name. No ID or account numbers."],
  ["They add guardians", "POST /v1/customers/{ref}/contacts returns a private invite link the customer shares on WhatsApp."],
  ["Safety PIN entered", "Your login accepts the Safety PIN like a normal one and calls POST …/duress with action start."],
  ["Every payment", "Call POST …/duress/authorize first. Outside safety mode it always says APPROVE."],
  ["After every payment", "Send it to POST …/transactions for unusual-spending checks."],
  ["Customer is safe", "They sign in with the normal PIN; you call …/duress with action end and guardians are told."],
];

export default function Developers() {
  return (
    <div className="flex min-h-dvh flex-col bg-mist">
      <header className="weave sticky top-0 z-30 bg-gradient-to-r from-navy-900 via-navy-800 to-navy-700 shadow-sm">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4">
          <Logo dark />
          <nav aria-label="Developer sections" className="flex items-center gap-1 text-sm">
            <a href="#reference" className="hidden rounded-lg px-3 py-2 text-silver-200 hover:text-white sm:inline">
              Reference
            </a>
            <a href="#sandbox" className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-lagoon-500 px-4 font-medium text-white hover:bg-lagoon-600">
              <KeyRound className="h-4 w-4" aria-hidden /> Get a sandbox key
            </a>
          </nav>
        </div>
      </header>

      <main className="flex-1">
        <section className="weave relative overflow-hidden bg-navy-950 text-white">
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(63,149,162,0.30),transparent_55%)]" aria-hidden />
          <div className="relative mx-auto max-w-6xl px-4 py-12 md:py-16">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-lagoon-500/15 px-3 py-1 text-xs font-medium text-lagoon-300 ring-1 ring-lagoon-400/30">
              <Lock className="h-3.5 w-3.5" aria-hidden /> For banks, wallets, insurers and security companies
            </span>
            <h1 className="mt-4 max-w-3xl text-3xl font-semibold leading-tight tracking-tight sm:text-5xl">
              CoveyPay Safety API
              <span className="block text-lagoon-400">Protection against forced banking, in your app.</span>
            </h1>
            <p className="mt-4 max-w-2xl text-base text-silver-200 sm:text-lg">
              Express kidnappings force people to open their banking app and pay. Add a Safety PIN, silent guardian alerts and
              unusual-spending checks to your app in days, with a REST API and a free sandbox.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <a href="#sandbox" className="inline-flex h-11 items-center gap-1.5 rounded-xl bg-lagoon-500 px-5 font-medium text-white hover:bg-lagoon-600">
                Start in the sandbox <ArrowRight className="h-4 w-4" aria-hidden />
              </a>
              <a
                href="/api/partner/v1/openapi.json"
                className="inline-flex h-11 items-center gap-1.5 rounded-xl px-4 font-medium text-silver-100 ring-1 ring-white/25 hover:bg-white/10"
              >
                <FileJson className="h-4 w-4" aria-hidden /> OpenAPI spec
              </a>
              <a
                href="/developers/reference"
                className="inline-flex h-11 items-center gap-1.5 rounded-xl px-4 font-medium text-silver-100 ring-1 ring-white/25 hover:bg-white/10"
              >
                <BookOpen className="h-4 w-4" aria-hidden /> API reference (web &amp; PDF)
              </a>
              <a
                href="/developers/control-room"
                className="inline-flex h-11 items-center gap-1.5 rounded-xl px-4 font-medium text-silver-100 ring-1 ring-white/25 hover:bg-white/10"
              >
                <Radio className="h-4 w-4" aria-hidden /> Control room demo
              </a>
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-4 py-10" aria-labelledby="what">
          <h2 id="what" className="sr-only">
            What the API does
          </h2>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            {FEATURES.map((f) => (
              <div key={f.title} className="rounded-2xl border border-mist-deep bg-white p-5 shadow-sm">
                <f.icon className="h-6 w-6 text-lagoon-600" aria-hidden />
                <h3 className="mt-3 font-semibold text-slate-900">{f.title}</h3>
                <p className="mt-1 text-sm text-slate-600">{f.text}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-4 pb-10" aria-labelledby="flow">
          <h2 id="flow" className="text-xl font-semibold text-slate-900">
            How it fits into your app
          </h2>
          <ol className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {FLOW.map(([t, d], i) => (
              <li key={t} className="flex gap-3 rounded-2xl border border-mist-deep bg-white p-4">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-navy-800 text-sm font-semibold text-white" aria-hidden>
                  {i + 1}
                </span>
                <div className="min-w-0">
                  <p className="font-medium text-slate-900">{t}</p>
                  <p className="mt-0.5 break-words text-sm text-slate-600">{d}</p>
                </div>
              </li>
            ))}
          </ol>
          <p className="mt-4 flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-950">
            <BellRing className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span>
              Your app never shows anything different in safety mode except the balance you get from us. Never tell the person holding the phone that an
              alert went out.
            </span>
          </p>
        </section>

        <DevConsole />

        <section className="mx-auto max-w-6xl space-y-6 px-4 pb-14" aria-labelledby="rules">
          <h2 id="rules" className="text-xl font-semibold text-slate-900">
            Good to know
          </h2>
          <div className="grid gap-4 md:grid-cols-2">
            {GUIDE.map((g) => (
              <Info key={g.title} title={g.title}>
                {g.text.split(/(`[^`]+`)/).map((part, i) => (part.startsWith("`") ? <code key={i}>{part.slice(1, -1)}</code> : part))}
              </Info>
            ))}
          </div>

          <div className="min-w-0 overflow-x-auto rounded-2xl border border-mist-deep bg-white" tabIndex={0} role="region" aria-label="Error codes">
            <table className="w-full min-w-[520px] text-left text-sm">
              <caption className="px-4 pt-4 text-left font-semibold text-slate-900">Errors</caption>
              <thead className="text-xs uppercase text-slate-500">
                <tr>
                  <th scope="col" className="px-4 py-2">
                    Status
                  </th>
                  <th scope="col" className="px-4 py-2">
                    Code
                  </th>
                  <th scope="col" className="px-4 py-2">
                    Meaning
                  </th>
                </tr>
              </thead>
              <tbody>
                {ERROR_CODES.map((e) => (
                  <tr key={e.status} className="border-t border-mist-deep align-top">
                    <td className="px-4 py-2 font-mono">{e.status}</td>
                    <td className="px-4 py-2 font-mono text-xs">{e.code}</td>
                    <td className="px-4 py-2 text-slate-600">{e.text}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="px-4 pb-4 pt-2 text-xs text-slate-500">
              Errors look like <code>{`{"error":{"code":"…","message":"…","request_id":"req_…"}}`}</code>. Quote the request id when you contact us.
            </p>
          </div>
          <div className="flex flex-col gap-3 rounded-2xl bg-navy-900 p-5 text-white sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-semibold">Ready for live keys or a pilot?</p>
              <p className="text-sm text-silver-200">Tell us about your app and we&apos;ll set up a security review and agreement.</p>
            </div>
            <Link
              href="/contact?topic=safety-api"
              className="inline-flex h-11 shrink-0 items-center justify-center rounded-xl bg-lagoon-500 px-5 font-medium text-white hover:bg-lagoon-400"
            >
              Request live access
            </Link>
          </div>
          <p className="text-sm text-slate-600">
            Want to see the customer side? <Link href="/dashboard/safety" className="font-medium text-lagoon-700 underline">Try the Safety PIN in the CoveyPay wallet demo</Link>.
          </p>
        </section>
      </main>

      <footer className="border-t border-mist-deep px-4 py-6">
        <div className="mx-auto flex max-w-6xl flex-col items-center gap-2">
          <p className="text-xs text-slate-500">CoveyPay Safety API v1 · Sandbox available now · Live access by agreement</p>
          <Disclaimer />
        </div>
      </footer>
    </div>
  );
}

function Info({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-mist-deep bg-white p-5 text-sm text-slate-600 [&_code]:rounded [&_code]:bg-slate-100 [&_code]:px-1 [&_code]:text-[0.85em] [&_code]:text-slate-800">
      <h3 className="mb-1 font-semibold text-slate-900">{title}</h3>
      <p>{children}</p>
    </div>
  );
}
