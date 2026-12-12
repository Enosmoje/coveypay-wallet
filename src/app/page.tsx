import Link from "next/link";
import { Activity, ArrowRight, Building2, Code2, CreditCard, Eye, Fingerprint, Flame, Globe2, KeyRound, ScanFace, ScanSearch, ShieldAlert, ShieldCheck, Users, Wallet } from "lucide-react";
import { Disclaimer, Logo } from "@/components/Logo";
import { ContactForm } from "@/components/ContactForm";
import { LandingScanner } from "./LandingScanner";

export default function Landing() {
  return (
    <div className="flex min-h-dvh flex-col bg-mist">
      <header className="weave sticky top-0 z-30 bg-gradient-to-r from-navy-900 via-navy-800 to-navy-700 shadow-sm">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
          <Logo dark />
          <div className="flex items-center gap-2">
            <Link href="/developers" className="hidden h-10 items-center rounded-xl px-3 text-sm font-medium text-silver-200 hover:text-white md:inline-flex">
              For business
            </Link>
            <Link href="/contact" className="hidden h-10 items-center rounded-xl px-3 text-sm font-medium text-silver-200 hover:text-white md:inline-flex">
              Contact
            </Link>
            <Link href="/login" className="hidden h-10 items-center rounded-xl px-3 text-sm font-medium text-silver-200 hover:text-white sm:inline-flex">
              Sign in
            </Link>
            <Link href="/dashboard" className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-lagoon-500 px-4 text-sm font-medium text-white hover:bg-lagoon-600">
              Launch Wallet Demo <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero */}
        <section className="weave relative overflow-hidden bg-navy-950 text-white">
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(63,149,162,0.30),transparent_55%)]" />
          <div className="relative mx-auto grid max-w-6xl gap-10 px-4 py-14 md:grid-cols-[1.1fr_1fr] md:py-20">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-lagoon-500/15 px-3 py-1 text-xs font-medium text-lagoon-300 ring-1 ring-lagoon-400/30">
                <ShieldCheck className="h-3.5 w-3.5" /> Built for South African online shoppers
              </span>
              <h1 className="mt-5 text-4xl font-semibold leading-tight tracking-tight sm:text-5xl">
                Hold ZAR. Shop the world.
                <span className="block text-lagoon-400">Never get scammed.</span>
              </h1>
              <p className="mt-4 max-w-lg text-lg text-silver-200">
                A rand wallet with virtual Visa &amp; Mastercard cards for local and US stores, and a Scam Shield that
                checks every shop before you pay.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link href="/dashboard" className="inline-flex h-12 items-center gap-2 rounded-xl bg-lagoon-500 px-5 font-semibold text-white hover:bg-lagoon-400">
                  Launch Wallet Demo <ArrowRight className="h-4 w-4" />
                </Link>
                <a href="#scanner" className="inline-flex h-12 items-center gap-2 rounded-xl px-5 font-medium text-white ring-1 ring-white/20 hover:bg-white/5">
                  <ScanSearch className="h-4 w-4" /> Try Scam Scanner Free
                </a>
              </div>
              <p className="mt-4 text-xs text-silver-300">
                No sign-up needed for the demo (R 5,000.00 of play money).{" "}
                <Link href="/login?mode=signup" className="font-medium text-lagoon-300 underline">
                  Create a free account
                </Link>{" "}
                to keep your wallet across devices.
              </p>
              <a
                href="#safety-api"
                className="mt-5 inline-flex items-center gap-2 rounded-xl bg-amber-400/10 px-3 py-2 text-sm font-medium text-amber-200 ring-1 ring-amber-300/40 hover:bg-amber-400/20"
              >
                <Building2 className="h-4 w-4 shrink-0" aria-hidden /> Run a business or app? Get our Safety API <ArrowRight className="h-4 w-4 shrink-0" aria-hidden />
              </a>
            </div>

            {/* Mock card stack */}
            <div className="relative mx-auto hidden h-72 w-full max-w-sm md:block">
              <div className="absolute right-0 top-10 aspect-[1.586] w-80 rotate-6 rounded-2xl bg-[linear-gradient(135deg,#7c2d12,#b45309_45%,#f59e0b)] p-5 shadow-2xl">
                <p className="text-xs uppercase tracking-wider text-white/70">Single-use</p>
                <p className="font-semibold">Sneaker site</p>
                <p className="absolute bottom-5 left-5 flex items-center gap-1 text-sm"><Flame className="h-4 w-4" /> Burns after 1 payment</p>
              </div>
              <div className="absolute left-0 top-0 aspect-[1.586] w-80 -rotate-3 rounded-2xl bg-[linear-gradient(135deg,#0f172a,#1e293b_40%,#334155_70%,#0f172a)] p-5 shadow-2xl ring-1 ring-white/10">
                <div className="flex justify-between">
                  <p className="font-semibold">Everyday card</p>
                  <p className="text-lg font-bold italic">VISA</p>
                </div>
                <p className="mt-12 font-mono text-lg tracking-widest">4532 •••• •••• 8841</p>
                <p className="mt-2 text-xs text-white/60">R 5,000.00 available</p>
              </div>
            </div>
          </div>
        </section>

        {/* 3 pillars */}
        <section className="mx-auto grid max-w-6xl gap-4 px-4 py-14 md:grid-cols-3">
          {[
            { icon: Wallet, tint: "bg-emerald-50 text-emerald-700", t: "Hold ZAR, shop globally", d: "Top up with PayShap or Instant EFT. Spend in rands or US dollars with live exchange rates and a flat 2% FX fee shown upfront." },
            { icon: ScanSearch, tint: "bg-violet-50 text-violet-700", t: "Scam Shield scans stores", d: "Domain age, look-alike brand names, Google threat lists and a storefront audit give every shop a trust score before you pay." },
            { icon: Flame, tint: "bg-amber-50 text-amber-700", t: "Burnable cards for risky sites", d: "Not sure about a store? Use a single-use card with a strict cap. After one payment it burns and can never be charged again." },
          ].map(({ icon: Icon, tint, t, d }) => (
            <div key={t} className="rounded-2xl border border-mist-deep bg-white p-6">
              <span className={`grid h-11 w-11 place-items-center rounded-xl ${tint}`}>
                <Icon className="h-5 w-5" />
              </span>
              <h2 className="mt-4 text-lg font-semibold">{t}</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{d}</p>
            </div>
          ))}
        </section>

        {/* Scanner widget */}
        <section id="scanner" className="scroll-mt-20 bg-mist-deep/60 py-14">
          <div className="mx-auto max-w-2xl px-4">
            <h2 className="text-center text-3xl font-semibold tracking-tight">Try Scam Scanner Free</h2>
            <p className="mt-2 text-center text-slate-600">Paste any online store link. Takes about 5 seconds.</p>
            <div className="mt-8 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
              <LandingScanner />
            </div>
          </div>
        </section>

        {/* Security */}
        <section className="mx-auto max-w-6xl px-4 py-14">
          <h2 className="text-center text-3xl font-semibold tracking-tight">Big payments need you, not just your password</h2>
          <p className="mx-auto mt-2 max-w-2xl text-center text-slate-600">
            US-dollar payments, purchases over R 2,000 and flagged stores ask for your fingerprint or face. Checks run on
            your own phone; your biometrics never reach our servers.
          </p>
          <div className="mt-8 grid gap-4 sm:grid-cols-3">
            {[
              { icon: Fingerprint, c: "text-lagoon-300", t: "Fingerprint / Face ID", d: "Bank-grade passkeys" },
              { icon: ScanFace, c: "text-violet-300", t: "Live face scan", d: "Random moves beat photos & videos" },
              { icon: Eye, c: "text-sky-300", t: "Eye check", d: "Blink + gaze tracking" },
            ].map(({ icon: Icon, c, t, d }) => (
              <div key={t} className="weave relative rounded-2xl bg-gradient-to-br from-navy-900 to-navy-700 p-5 text-white">
                <Icon className={`h-7 w-7 ${c}`} strokeWidth={1.5} />
                <p className="mt-3 font-semibold">{t}</p>
                <p className="text-sm text-silver-300">{d}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Safety API for banks */}
        <section id="safety-api" className="scroll-mt-20 px-4 pb-14" aria-labelledby="safety-api-h">
          <div className="weave relative mx-auto max-w-6xl overflow-hidden rounded-3xl bg-navy-950 text-white shadow-xl ring-1 ring-lagoon-400/30">
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_bottom_left,rgba(63,149,162,0.35),transparent_60%)]" aria-hidden />
            <div className="relative grid gap-8 p-6 sm:p-10 lg:grid-cols-[1.2fr_1fr] lg:items-center">
              <div className="min-w-0">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-400/15 px-3 py-1 text-xs font-semibold text-amber-300 ring-1 ring-amber-300/40">
                  <Building2 className="h-3.5 w-3.5" aria-hidden /> For business: banks, wallets &amp; insurers
                </span>
                <h2 id="safety-api-h" className="mt-4 text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">
                  Get our safety features
                  <span className="block text-lagoon-400">in your own app</span>
                </h2>
                <p className="mt-3 max-w-xl text-base text-silver-200 sm:text-lg">
                  The CoveyPay Safety API brings our protection against express kidnappings to any banking app: a secret Safety PIN, silent alerts to family, and
                  checks for forced spending.
                </p>
                <div className="mt-6 flex flex-wrap gap-3">
                  <Link
                    href="/developers#sandbox"
                    className="inline-flex h-12 items-center gap-2 rounded-xl bg-lagoon-500 px-5 font-semibold text-white hover:bg-lagoon-400"
                  >
                    <KeyRound className="h-4 w-4" aria-hidden /> Get a free API key
                  </Link>
                  <Link
                    href="/developers"
                    className="inline-flex h-12 items-center gap-2 rounded-xl px-5 font-medium text-white ring-1 ring-white/25 hover:bg-white/10"
                  >
                    <Code2 className="h-4 w-4" aria-hidden /> See the Safety API
                  </Link>
                </div>
                <p className="mt-3 text-xs text-silver-300">
                  Free sandbox, ready in seconds. Ready for live access?{" "}
                  <Link href="/contact?topic=safety-api" className="font-medium text-white underline underline-offset-2">
                    Talk to us
                  </Link>
                  .
                </p>
              </div>
              <ul className="grid min-w-0 gap-3">
                {[
                  { icon: ShieldAlert, c: "text-rose-300", t: "Safety PIN mode", d: "Forced to pay? Only a small decoy balance can go. Bigger payments say “Insufficient funds”." },
                  { icon: Users, c: "text-lagoon-300", t: "Guardian alerts", d: "Family get a silent alert with location. No app needed." },
                  { icon: Activity, c: "text-amber-300", t: "Forced-spending checks", d: "Large, late-night or rapid payments are flagged as they happen." },
                ].map(({ icon: Icon, c, t, d }) => (
                  <li key={t} className="flex gap-3 rounded-2xl bg-white/5 p-4 ring-1 ring-white/10">
                    <Icon className={`mt-0.5 h-6 w-6 shrink-0 ${c}`} strokeWidth={1.75} aria-hidden />
                    <div className="min-w-0">
                      <p className="font-semibold">{t}</p>
                      <p className="text-sm text-silver-300">{d}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* Business contact */}
        <section id="contact" className="scroll-mt-20 px-4 pb-14" aria-labelledby="contact-h">
          <div className="mx-auto grid max-w-6xl gap-8 rounded-3xl border border-mist-deep bg-white p-6 shadow-sm sm:p-10 lg:grid-cols-[1fr_1.5fr] [&>*]:min-w-0">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-navy-800/10 px-3 py-1 text-xs font-semibold text-navy-800">
                <Building2 className="h-3.5 w-3.5" aria-hidden /> Business enquiries
              </span>
              <h2 id="contact-h" className="mt-3 text-3xl font-semibold tracking-tight text-slate-900">
                Let&apos;s talk business
              </h2>
              <p className="mt-3 text-slate-600">
                Banks, wallets, insurers, investors and media: tell us what you have in mind and we&apos;ll get back to you, usually within one
                working day.
              </p>
            </div>
            <ContactForm id="home-cf" />
          </div>
        </section>

        <section className="weave relative bg-gradient-to-r from-navy-800 to-lagoon-700">
          <div className="mx-auto flex max-w-6xl flex-col items-center gap-4 px-4 py-12 text-center md:flex-row md:justify-between md:text-left">
            <div>
              <h2 className="text-2xl font-semibold text-white">See it in action</h2>
              <p className="text-silver-200">Top up, create a burnable card and make a test purchase in under a minute.</p>
            </div>
            <Link href="/dashboard" className="inline-flex h-12 items-center gap-2 rounded-xl bg-white px-6 font-semibold text-navy-800 hover:bg-silver-100">
              <CreditCard className="h-4 w-4" /> Launch Wallet Demo
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-mist-deep px-4 py-6">
        <div className="mx-auto flex max-w-6xl flex-col items-center gap-2">
          <p className="flex items-center gap-1.5 text-xs text-slate-400">
            <Globe2 className="h-3.5 w-3.5" /> ZAR · USD · PayShap · Instant EFT
          </p>
          <Link href="/developers" className="text-xs font-medium text-lagoon-700 underline underline-offset-2">
            For business: add our Safety PIN &amp; guardian alerts to your app (Safety API)
          </Link>
          <Link href="/contact" className="text-xs font-medium text-lagoon-700 underline underline-offset-2">
            Contact us about partnerships
          </Link>
          <Disclaimer />
        </div>
      </footer>
    </div>
  );
}
