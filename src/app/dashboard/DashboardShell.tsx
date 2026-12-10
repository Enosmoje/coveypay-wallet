"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CreditCard, Home, QrCode, RotateCcw, ScanSearch, ShieldCheck, ShoppingCart } from "lucide-react";
import { Disclaimer, Logo } from "@/components/Logo";
import { Button } from "@/components/ui";
import { CheckoutDialog } from "@/components/wallet/CheckoutDialog";
import { useWallet } from "@/components/wallet/WalletProvider";
import { cn } from "@/lib/cn";

const NAV = [
  { href: "/dashboard", label: "Wallet", icon: Home },
  { href: "/dashboard/cards", label: "Cards", icon: CreditCard },
  { href: "/dashboard/pay", label: "Pay", icon: QrCode },
  { href: "/dashboard/scanner", label: "Scam Shield", icon: ScanSearch },
  { href: "/dashboard/security", label: "Security", icon: ShieldCheck },
];

export function DashboardShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const { setCheckoutOpen, act, toast, data, refresh } = useWallet();
  // Keep balance + security status fresh when moving between tabs.
  useEffect(() => {
    void refresh();
  }, [path, refresh]);
  const active = (href: string) => (href === "/dashboard" ? path === href : path.startsWith(href));

  async function reset() {
    if (!confirm("Reset the demo wallet back to R 5,000.00 with one card?")) return;
    await act("reset");
    toast("Demo wallet reset");
  }

  return (
    <div className="min-h-dvh md:pl-64">
      {/* Desktop sidebar */}
      <aside className="weave fixed inset-y-0 left-0 hidden w-64 flex-col bg-gradient-to-b from-navy-900 to-navy-950 px-4 py-5 md:flex">
        <Logo href="/dashboard" dark />
        <nav className="mt-8 space-y-1">
          {NAV.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              className={cn(
                "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium",
                active(href) ? "bg-lagoon-500/20 text-white ring-1 ring-lagoon-400/30" : "text-silver-300 hover:bg-white/5 hover:text-white",
              )}
            >
              <Icon className="h-4.5 w-4.5" /> {label}
            </Link>
          ))}
        </nav>
        <div className="mt-auto space-y-3">
          <div className="rounded-xl bg-white/5 p-3">
            <p className="text-xs text-silver-400">Signed in as</p>
            <p className="text-sm font-medium text-white">{data?.wallet.ownerName ?? "…"}</p>
          </div>
          <button onClick={reset} className="flex items-center gap-2 px-3 text-xs text-slate-500 hover:text-slate-300">
            <RotateCcw className="h-3.5 w-3.5" /> Reset demo
          </button>
        </div>
      </aside>

      {/* Top bar */}
      <header className="weave sticky top-0 z-30 bg-gradient-to-r from-navy-900 via-navy-800 to-navy-700 text-white shadow-sm">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4">
          <div className="md:hidden">
            <Logo href="/dashboard" dark />
          </div>
          <p className="hidden text-sm text-silver-300 md:block">
            {data ? `Hi ${data.wallet.ownerName.split(" ")[0]} 👋` : ""}
          </p>
          <Button size="sm" variant="teal" onClick={() => setCheckoutOpen(true)}>
            <ShoppingCart className="h-4 w-4" /> Test purchase
          </Button>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 pb-28 pt-5 md:pb-10">{children}</main>

      <footer className="hidden px-4 pb-6 md:block">
        <Disclaimer />
      </footer>

      {/* Mobile bottom nav */}
      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
        <div className="grid grid-cols-5">
          {NAV.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              className={cn(
                "flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium",
                active(href) ? "text-navy-700" : "text-slate-500",
              )}
            >
              <Icon className="h-5 w-5" /> {label}
            </Link>
          ))}
        </div>
        <Disclaimer className="pb-1.5 text-[10px] leading-tight text-slate-400" />
      </nav>

      <CheckoutDialog />
    </div>
  );
}
