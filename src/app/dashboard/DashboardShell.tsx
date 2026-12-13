"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AdminInboxNavLink } from "@/components/AdminInboxLink";
import { usePathname } from "next/navigation";
import { ChartColumn, CloudUpload, CreditCard, Home, LogIn, LogOut, QrCode, RotateCcw, ScanSearch, ShieldCheck, ShoppingCart } from "lucide-react";
import { Disclaimer, Logo } from "@/components/Logo";
import { Button } from "@/components/ui";
import { CheckoutDialog } from "@/components/wallet/CheckoutDialog";
import { LockScreen } from "@/components/security/LockScreen";
import { useWallet } from "@/components/wallet/WalletProvider";
import { cn } from "@/lib/cn";
import { silentLocation } from "@/lib/safety/clientLocation";

/** Opening the app (unlocked) is a check-in for the check-in alert. At most every 20 minutes. */
async function checkIn() {
  try {
    const key = "cp-checkin-at";
    const last = Number(sessionStorage.getItem(key) ?? 0);
    if (Date.now() - last < 20 * 60 * 1000) return;
    sessionStorage.setItem(key, String(Date.now()));
    const post = (body: object) => fetch("/api/safety", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const r = await post({ action: "checkin" });
    const j = (await r.json().catch(() => ({}))) as { wantLocation?: boolean };
    if (!r.ok) sessionStorage.removeItem(key);
    else window.dispatchEvent(new Event("cp-checked-in"));
    if (j.wantLocation) {
      const loc = await silentLocation();
      if (loc) await post({ action: "checkinLocation", loc });
    }
  } catch {
    /* best effort */
  }
}

const NAV = [
  // fg = icon colour (always on), pill = bubble behind the icon on the current tab, bar = top marker.
  { href: "/dashboard", label: "Wallet", icon: Home, fg: "text-navy-700", pill: "bg-navy-500/25", bar: "bg-navy-700" },
  { href: "/dashboard/cards", label: "Cards", icon: CreditCard, fg: "text-indigo-700", pill: "bg-indigo-100", bar: "bg-indigo-700" },
  { href: "/dashboard/pay", label: "Pay", icon: QrCode, fg: "text-lagoon-700", pill: "bg-lagoon-100", bar: "bg-lagoon-700" },
  { href: "/dashboard/spending", label: "Spending", icon: ChartColumn, fg: "text-emerald-700", pill: "bg-emerald-100", bar: "bg-emerald-700" },
  { href: "/dashboard/scanner", label: "Scam Shield", icon: ScanSearch, fg: "text-violet-700", pill: "bg-violet-100", bar: "bg-violet-700" },
  { href: "/dashboard/security", label: "Security", icon: ShieldCheck, fg: "text-amber-700", pill: "bg-amber-100", bar: "bg-amber-700" },
];

export function DashboardShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const { setCheckoutOpen, act, toast, data, refresh, locked } = useWallet();
  // Keep balance + security status fresh when moving between tabs.
  useEffect(() => {
    void refresh();
  }, [path, refresh]);
  const ready = !locked && !!data;
  useEffect(() => {
    if (!ready) return;
    void checkIn();
    // Coming back to an app left open in the background counts too.
    const onShow = () => document.visibilityState === "visible" && void checkIn();
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, [ready]);
  const active = (href: string) => (href === "/dashboard" ? path === href : path.startsWith(href));

  const isAccount = data?.account.mode === "account";
  const canSignUp = data?.account.mode === "demo" && data.account.accountsAvailable;

  async function signOut() {
    await fetch("/api/auth/signout", { method: "POST" });
    window.location.href = "/";
  }

  async function reset() {
    if (!confirm("Reset the demo wallet back to R 5,000.00 with one card?")) return;
    await act("reset");
    toast("Demo wallet reset");
  }

  // Signed in but not verified yet: nothing else is shown or usable.
  if (locked) return <LockScreen onUnlocked={() => void refresh()} />;

  return (
    <div className="min-h-dvh md:pl-64">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[70] focus:rounded-xl focus:bg-white focus:px-4 focus:py-2 focus:font-medium focus:text-navy-900 focus:shadow-lg"
      >
        Skip to content
      </a>
      {/* Desktop sidebar */}
      <aside className="weave fixed inset-y-0 left-0 hidden w-64 flex-col bg-gradient-to-b from-navy-900 to-navy-950 px-4 py-5 md:flex">
        <Logo href="/dashboard" dark />
        <nav className="mt-8 space-y-1" aria-label="Main">
          {NAV.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              aria-current={active(href) ? "page" : undefined}
              className={cn(
                "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium",
                active(href) ? "bg-lagoon-500/20 text-white ring-1 ring-lagoon-400/30" : "text-silver-300 hover:bg-white/5 hover:text-white",
              )}
            >
              <Icon className="h-4.5 w-4.5" /> {label}
            </Link>
          ))}
          <AdminInboxNavLink active={path.startsWith("/admin")} />
        </nav>
        <div className="mt-auto space-y-3">
          <div className="rounded-xl bg-white/5 p-3">
            <p className="text-xs text-silver-400">{isAccount ? "Signed in as" : "Demo wallet for"}</p>
            <p className="text-sm font-medium text-white">{data?.wallet.ownerName ?? "…"}</p>
            {data?.account.mode === "account" && data.account.email && <p className="truncate text-xs text-silver-400">{data.account.email}</p>}
          </div>
          {isAccount ? (
            <button onClick={signOut} className="flex items-center gap-2 px-3 text-xs text-silver-300 hover:text-white">
              <LogOut className="h-3.5 w-3.5" /> Sign out
            </button>
          ) : (
            <>
              {canSignUp && (
                <Link href="/login?mode=signup" className="flex items-center gap-2 rounded-xl bg-lagoon-500/20 px-3 py-2 text-xs font-medium text-white ring-1 ring-lagoon-400/30 hover:bg-lagoon-500/30">
                  <CloudUpload className="h-3.5 w-3.5" /> Create account to save
                </Link>
              )}
              <button onClick={reset} className="flex items-center gap-2 px-3 text-xs text-silver-400 hover:text-white">
                <RotateCcw className="h-3.5 w-3.5" /> Reset demo
              </button>
            </>
          )}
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
          <Button size="sm" variant="teal" className="shrink-0 whitespace-nowrap" onClick={() => setCheckoutOpen(true)} aria-label="Test purchase">
            <ShoppingCart className="h-4 w-4" aria-hidden /> <span className="max-[380px]:hidden">Test purchase</span>
          </Button>
        </div>
      </header>

      {canSignUp && (
        <div className="border-b border-lagoon-300/40 bg-lagoon-100">
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-2 text-xs text-navy-800">
            <span>You&apos;re using a demo wallet saved on this device only.</span>
            <Link href="/login?mode=signup" className="flex shrink-0 items-center gap-1 font-semibold text-lagoon-700 underline">
              <LogIn className="h-3.5 w-3.5" /> Create free account
            </Link>
          </div>
        </div>
      )}

      <main id="main" tabIndex={-1} className="mx-auto max-w-5xl px-4 pb-28 pt-5 outline-none md:pb-10">
        {children}
      </main>

      <footer className="hidden px-4 pb-6 md:block">
        <Disclaimer />
      </footer>

      {/* Mobile bottom nav */}
      {/* Solid (no backdrop blur) and on its own GPU layer: phone browsers can drop a blurred
          fixed bar while the page repaints, until the user scrolls. */}
      <nav
        aria-label="Main (bottom)"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] shadow-[0_-2px_10px_rgba(15,23,42,0.06)] [backface-visibility:hidden] [transform:translate3d(0,0,0)] md:hidden"
      >
        <div className="grid grid-cols-6">
          {NAV.map(({ href, label, icon: Icon, fg, pill, bar }) => {
            const on = active(href);
            return (
              <Link
                key={href}
                href={href}
                aria-current={on ? "page" : undefined}
                className={cn(
                  "relative flex flex-col items-center gap-0.5 pb-2 pt-1.5 text-[10px] leading-tight",
                  on ? "font-semibold text-navy-950" : "font-medium text-slate-600",
                )}
              >
                {on && <span aria-hidden className={cn("absolute inset-x-3 top-0 h-0.5 rounded-full", bar)} />}
                <span aria-hidden className={cn("grid h-7 w-11 place-items-center rounded-full transition-colors", on && pill)}>
                  <Icon className={cn("h-5 w-5", fg)} strokeWidth={on ? 2.4 : 2} />
                </span>
                {label}
              </Link>
            );
          })}
        </div>
        <Disclaimer className="pb-1.5 text-[10px] leading-tight text-slate-400" />
      </nav>

      <CheckoutDialog />
    </div>
  );
}
