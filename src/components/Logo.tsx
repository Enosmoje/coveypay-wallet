import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { cn } from "@/lib/cn";

export function Logo({ href = "/", dark = false }: { href?: string; dark?: boolean }) {
  return (
    <Link href={href} className={cn("flex items-center gap-2 font-semibold", dark ? "text-white" : "text-slate-900")}>
      <span className="grid h-8 w-8 place-items-center rounded-lg bg-emerald-500 text-slate-950">
        <ShieldCheck className="h-4.5 w-4.5" />
      </span>
      CoveyPay
    </Link>
  );
}

export function Disclaimer({ className }: { className?: string }) {
  return (
    <p className={cn("text-center text-xs text-slate-500", className)}>
      Prototype Mode: Simulated ZAR balances &amp; virtual cards for demonstration purposes.
    </p>
  );
}
