import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import "./globals.css";

export const metadata: Metadata = {
  title: "CoveyPay · ZAR Virtual Card Wallet + Scam Shield",
  description: "Hold ZAR, shop globally with virtual cards, and scan stores for scams before you pay.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#0f172a" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en-ZA">
      <body className="flex min-h-dvh flex-col bg-slate-50 text-slate-900 antialiased">
        <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/90 backdrop-blur">
          <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4">
            <Link href="/" className="flex items-center gap-2 font-semibold">
              <span className="grid h-7 w-7 place-items-center rounded-lg bg-slate-900 text-emerald-400">
                <ShieldCheck className="h-4 w-4" />
              </span>
              CoveyPay
            </Link>
            <Link href="/security" className="text-sm font-medium text-slate-600 hover:text-slate-900">
              Security
            </Link>
          </div>
        </header>
        <main className="flex-1">{children}</main>
        <footer className="border-t border-slate-200 px-4 py-4 text-center text-xs text-slate-500">
          Prototype Mode: Simulated ZAR balances &amp; virtual cards for demonstration purposes.
        </footer>
      </body>
    </html>
  );
}
