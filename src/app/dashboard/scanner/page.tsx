"use client";

import { useRouter } from "next/navigation";
import { Ban, Copy, Flame, ShoppingCart } from "lucide-react";
import { Button, Card } from "@/components/ui";
import { ScamScanner } from "@/components/scam/ScamScanner";
import { useWallet } from "@/components/wallet/WalletProvider";
import type { ScanResult } from "@/lib/wallet/client";

export default function ScannerPage() {
  const router = useRouter();
  const { data, act, stepUp, toast, setCheckoutOpen } = useWallet();

  async function copyCard(r: ScanResult) {
    const card = data?.cards.find((c) => c.status === "ACTIVE" && c.cardType === "STANDARD");
    if (!card) return toast("No active card. Unfreeze one first.", "err");
    try {
      let res = await act<{ pan?: string; stepUp?: boolean; reasons?: string[] }>("reveal", { cardId: card.id });
      if (res.stepUp) {
        if (!(await stepUp(["Copying your card number to pay"]))) return;
        res = await act("reveal", { cardId: card.id });
      }
      if (res.pan) {
        await navigator.clipboard?.writeText(res.pan).catch(() => {});
        toast(`Card ••${card.panLast4} copied. Paste it at ${r.domain}'s checkout`);
      }
    } catch (e) {
      toast((e as Error).message, "err");
    }
  }

  const action = (r: ScanResult) => {
    if (r.verdict === "SAFE")
      return (
        <div className="grid gap-2 sm:grid-cols-2">
          <Button variant="emerald" size="lg" onClick={() => copyCard(r)}>
            <Copy className="h-4 w-4" /> Copy Virtual Card to Pay
          </Button>
          <Button variant="outline" size="lg" onClick={() => setCheckoutOpen(true, { merchantUrl: r.url, merchantName: nameFrom(r.domain) })}>
            <ShoppingCart className="h-4 w-4" /> Test a purchase here
          </Button>
        </div>
      );
    if (r.verdict === "CAUTION")
      return (
        <Button variant="amber" size="lg" className="w-full" onClick={() => router.push(`/dashboard/cards?new=single&lock=${encodeURIComponent(r.domain)}&cap=50000`)}>
          <Flame className="h-4 w-4" /> Generate Single-Use Burnable Card (Recommended)
        </Button>
      );
    return (
      <Button variant="danger" size="lg" className="w-full" disabled aria-disabled>
        <Ban className="h-4 w-4" /> Card Blocked: High Scam Risk
      </Button>
    );
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold">Scam Shield</h1>
        <p className="text-sm text-slate-500">Paste any online store link. We check it before your card goes anywhere near it.</p>
      </div>
      <Card className="p-5">
        <ScamScanner renderAction={action} />
      </Card>
      <Card className="p-5 text-sm text-slate-600">
        <h2 className="mb-2 font-semibold text-slate-900">What we check</h2>
        <ul className="grid gap-2 sm:grid-cols-2">
          <li><strong>Address & SSL:</strong> HTTPS, risky endings like .shop, look-alike brand names (takea1ot, nike-sale-za).</li>
          <li><strong>Domain age:</strong> registry (RDAP) date. Scam shops are usually weeks old.</li>
          <li><strong>Threat lists:</strong> Google Safe Browsing (when a free key is set).</li>
          <li><strong>Storefront:</strong> countdown timers, 80%-off lures, missing contact or returns policy, EFT/crypto-only payment, copied branding.</li>
        </ul>
      </Card>
    </div>
  );
}

function nameFrom(domain: string) {
  const n = domain.split(".")[0];
  return n.charAt(0).toUpperCase() + n.slice(1);
}
