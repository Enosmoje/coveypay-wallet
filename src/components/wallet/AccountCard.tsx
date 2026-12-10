"use client";

import Link from "next/link";
import { CloudUpload, LogOut, UserRound } from "lucide-react";
import { Button } from "@/components/ui";
import { useWallet } from "./WalletProvider";

/** Account status + sign in / sign out (the sidebar is hidden on phones). */
export function AccountCard() {
  const { data } = useWallet();
  if (!data) return null;
  const a = data.account;
  if (a.mode === "demo" && !a.accountsAvailable) return null;

  return (
    <section className="rounded-2xl border border-mist-deep bg-white p-4 shadow-sm">
      <div className="flex items-center gap-3">
        <span className="grid h-10 w-10 place-items-center rounded-full bg-mist text-navy-700">
          {a.mode === "account" ? <UserRound className="h-5 w-5" /> : <CloudUpload className="h-5 w-5" />}
        </span>
        <div className="min-w-0 flex-1">
          {a.mode === "account" ? (
            <>
              <p className="font-medium text-slate-900">{a.name}</p>
              <p className="truncate text-xs text-slate-500">{a.email} · saved to your account</p>
            </>
          ) : (
            <>
              <p className="font-medium text-slate-900">Demo wallet</p>
              <p className="text-xs text-slate-500">Saved on this device only</p>
            </>
          )}
        </div>
        {a.mode === "account" ? (
          <Button
            variant="outline"
            size="sm"
            onClick={async () => {
              await fetch("/api/auth/signout", { method: "POST" });
              window.location.href = "/";
            }}
          >
            <LogOut className="h-4 w-4" /> Sign out
          </Button>
        ) : (
          <Link href="/login?mode=signup" className="inline-flex h-8 items-center rounded-xl bg-lagoon-500 px-3 text-sm font-medium text-white hover:bg-lagoon-600">
            Create account
          </Link>
        )}
      </div>
    </section>
  );
}
