"use client";

import { Flame, Snowflake } from "lucide-react";
import type { PublicCard } from "@/lib/wallet/types";
import { centsToZar } from "@/lib/money";
import { cn } from "@/lib/cn";

export type Revealed = { pan: string; cvv: string; expiry: string; name?: string } | null;

export function VirtualCardView({
  card,
  holder,
  revealed,
  selected,
  onClick,
}: {
  card: PublicCard;
  holder: string;
  revealed?: Revealed;
  selected?: boolean;
  onClick?: () => void;
}) {
  const single = card.cardType === "SINGLE_USE";
  const pan = revealed ? revealed.pan.replace(/(\d{4})(?=\d)/g, "$1 ") : `${card.network === "VISA" ? "4532" : "5425"} •••• •••• ${card.panLast4}`;

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      data-card={`${card.label} ${card.panLast4}`}
      className={cn(
        "relative block aspect-[1.586] w-full overflow-hidden rounded-2xl p-5 text-left text-white shadow-xl transition",
        single
          ? "bg-[linear-gradient(135deg,#7c2d12_0%,#b45309_45%,#f59e0b_100%)]"
          : "bg-[linear-gradient(135deg,#0f172a_0%,#1e293b_40%,#334155_70%,#0f172a_100%)]",
        selected ? "ring-4 ring-emerald-500/60" : "ring-0",
        card.status === "BURNED" && "grayscale",
      )}
    >
      {/* metallic sheen */}
      <span className="pointer-events-none absolute inset-0 bg-[linear-gradient(115deg,transparent_30%,rgba(255,255,255,0.18)_45%,transparent_60%)]" />
      <span className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-white/10 blur-2xl" />

      <div className="relative flex h-full flex-col justify-between">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-white/70">{single ? "Single-use" : "Virtual"}</p>
            <p className="text-sm font-semibold">{card.label}</p>
          </div>
          <p className="text-lg font-bold italic tracking-tight">{card.network === "VISA" ? "VISA" : <MastercardMark />}</p>
        </div>

        <div className="flex items-center gap-3">
          <span className="h-8 w-11 rounded-md bg-gradient-to-br from-amber-200 to-amber-500 opacity-90 shadow-inner" />
          {single && (
            <span className="rounded-full bg-black/25 px-2 py-0.5 text-[11px] font-semibold">
              Cap {centsToZar(card.spendLimitZarCents)}
            </span>
          )}
        </div>

        <div>
          <p className="font-mono text-lg tracking-widest tabular-nums sm:text-xl">
            <span aria-hidden={!revealed}>{pan}</span>
            {!revealed && <span className="sr-only">card ending {card.panLast4}</span>}
          </p>
          <div className="mt-2 flex items-end justify-between text-xs">
            <div>
              <p className="text-[10px] uppercase text-white/60">Card holder</p>
              <p className="font-medium uppercase tracking-wide">{holder}</p>
            </div>
            <div className="text-right">
              <p className="text-[10px] uppercase text-white/60">{revealed ? "Exp · CVV" : "Expires"}</p>
              <p className="font-mono font-medium">
                {card.expiry}
                {revealed && ` · ${revealed.cvv}`}
              </p>
            </div>
          </div>
        </div>
      </div>

      {card.status === "FROZEN" && (
        <span className="absolute inset-0 grid place-items-center bg-sky-200/30 backdrop-blur-[2px]">
          <span className="flex items-center gap-1.5 rounded-full bg-white/90 px-3 py-1 text-sm font-semibold text-sky-700">
            <Snowflake className="h-4 w-4" /> Frozen
          </span>
        </span>
      )}
      {card.status === "BURNED" && (
        <span className="absolute inset-0 grid place-items-center bg-black/40">
          <span className="flex items-center gap-1.5 rounded-full bg-white/90 px-3 py-1 text-sm font-semibold text-orange-700">
            <Flame className="h-4 w-4" /> Burned, can&apos;t be charged
          </span>
        </span>
      )}
    </button>
  );
}

function MastercardMark() {
  return (
    <span className="relative inline-flex h-6 w-10" aria-label="Mastercard">
      <span className="absolute left-0 h-6 w-6 rounded-full bg-red-500/90" />
      <span className="absolute right-0 h-6 w-6 rounded-full bg-amber-400/90 mix-blend-screen" />
    </span>
  );
}
