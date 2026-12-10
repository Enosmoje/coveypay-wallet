"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { ScamScanner } from "@/components/scam/ScamScanner";

export function LandingScanner() {
  return (
    <ScamScanner
      compact
      renderAction={(r) => (
        <Link
          href={r.verdict === "CAUTION" ? `/dashboard/cards?new=single&lock=${encodeURIComponent(r.domain)}&cap=50000` : "/dashboard/scanner"}
          className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-slate-900 text-sm font-medium text-white hover:bg-slate-800"
        >
          {r.verdict === "SAFE" ? "Pay safely with a virtual card" : r.verdict === "CAUTION" ? "Protect yourself with a burnable card" : "See the full report"}
          <ArrowRight className="h-4 w-4" />
        </Link>
      )}
    />
  );
}
