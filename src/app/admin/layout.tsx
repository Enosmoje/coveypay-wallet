import type { Metadata } from "next";
import Link from "next/link";
import { Inbox, Landmark, ShieldAlert } from "lucide-react";
import { Logo } from "@/components/Logo";

export const metadata: Metadata = { title: "Admin · CoveyPay", robots: { index: false, follow: false } };

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-mist">
      <header className="weave sticky top-0 z-30 bg-gradient-to-r from-navy-900 via-navy-800 to-navy-700 shadow-sm">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4">
          <Logo dark />
          <nav aria-label="Admin" className="flex items-center gap-1">
            <Link href="/admin/messages" className="inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-sm font-medium text-silver-100 hover:bg-white/10">
              <Inbox className="h-4 w-4" aria-hidden />
              <span className="sr-only sm:not-sr-only">Inbox</span>
            </Link>
            <Link
              href="/admin/integrations/investec"
              className="inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-sm font-medium text-silver-100 hover:bg-white/10"
            >
              <Landmark className="h-4 w-4" aria-hidden />
              <span className="sr-only sm:not-sr-only">Investec</span>
            </Link>
            <Link href="/admin/security" className="inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-sm font-medium text-silver-100 hover:bg-white/10">
              <ShieldAlert className="h-4 w-4" aria-hidden />
              <span className="sr-only sm:not-sr-only">Security</span>
            </Link>
          </nav>
        </div>
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6">{children}</main>
    </div>
  );
}
