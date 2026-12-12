import type { Metadata } from "next";
import Link from "next/link";
import { Building2, Clock, KeyRound, Mail, ShieldCheck } from "lucide-react";
import { Disclaimer, Logo } from "@/components/Logo";
import { ContactForm } from "@/components/ContactForm";
import { topicFromSlug } from "@/lib/contact/topics";

export const metadata: Metadata = {
  title: "Talk to us · CoveyPay",
  description: "Partnerships, Safety API access, investment and media enquiries for CoveyPay.",
};

export default async function Contact({ searchParams }: { searchParams: Promise<{ topic?: string }> }) {
  const { topic } = await searchParams;
  return (
    <div className="flex min-h-dvh flex-col bg-mist">
      <header className="weave sticky top-0 z-30 bg-gradient-to-r from-navy-900 via-navy-800 to-navy-700 shadow-sm">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4">
          <Logo dark />
          <nav aria-label="Main" className="flex items-center gap-1 text-sm">
            <Link href="/developers" className="hidden h-10 items-center rounded-xl px-3 text-silver-200 hover:text-white sm:inline-flex">
              Safety API
            </Link>
            <Link href="/dashboard" className="inline-flex h-10 items-center rounded-xl bg-lagoon-500 px-4 font-medium text-white hover:bg-lagoon-600">
              Try the demo
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto grid w-full max-w-6xl flex-1 gap-8 px-4 py-10 lg:grid-cols-[1fr_1.5fr] [&>*]:min-w-0">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-navy-800/10 px-3 py-1 text-xs font-semibold text-navy-800">
            <Building2 className="h-3.5 w-3.5" aria-hidden /> Business enquiries
          </span>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight text-slate-900 sm:text-4xl">Let&apos;s talk business</h1>
          <p className="mt-3 text-slate-600">
            Whether you run a bank, a wallet or an insurer, want to invest, or are writing about financial safety in South Africa, we&apos;d like to hear
            from you.
          </p>
          <ul className="mt-6 space-y-4 text-sm">
            <li className="flex gap-3">
              <ShieldCheck className="h-5 w-5 shrink-0 text-lagoon-600" aria-hidden />
              <span>
                <b className="text-slate-900">Partnerships.</b> <span className="text-slate-600">Add Scam Shield, burnable cards or our safety features to your app.</span>
              </span>
            </li>
            <li className="flex gap-3">
              <KeyRound className="h-5 w-5 shrink-0 text-lagoon-600" aria-hidden />
              <span>
                <b className="text-slate-900">Safety API.</b>{" "}
                <span className="text-slate-600">
                  Ask for live access or a pilot. Want to try it first?{" "}
                  <Link href="/developers#sandbox" className="font-medium text-lagoon-700 underline">
                    Get a free sandbox key
                  </Link>
                  .
                </span>
              </span>
            </li>
            <li className="flex gap-3">
              <Clock className="h-5 w-5 shrink-0 text-lagoon-600" aria-hidden />
              <span>
                <b className="text-slate-900">Quick replies.</b> <span className="text-slate-600">Usually within one working day.</span>
              </span>
            </li>
            <li className="flex gap-3">
              <Mail className="h-5 w-5 shrink-0 text-lagoon-600" aria-hidden />
              <span className="text-slate-600">Based in South Africa · coveypay.co.za</span>
            </li>
          </ul>
        </div>
        <div className="rounded-3xl border border-mist-deep bg-white p-5 shadow-sm sm:p-8">
          <h2 className="sr-only">Contact form</h2>
          <ContactForm initialTopic={topicFromSlug(topic)} />
        </div>
      </main>

      <footer className="border-t border-mist-deep px-4 py-6">
        <div className="mx-auto flex max-w-6xl flex-col items-center gap-2">
          <Disclaimer />
        </div>
      </footer>
    </div>
  );
}
