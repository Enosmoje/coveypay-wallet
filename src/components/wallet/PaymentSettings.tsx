"use client";

import { BellRing } from "lucide-react";
import { Switch } from "@/components/ui";
import { useWallet } from "./WalletProvider";

export function PaymentSettings() {
  const { data, act, toast } = useWallet();
  const on = data?.settings?.confirmOnline ?? true;
  return (
    <section className="rounded-2xl border border-mist-deep bg-white p-4 shadow-sm">
      <div className="flex items-start gap-3">
        <BellRing className="mt-0.5 h-5 w-5 shrink-0 text-lagoon-600" />
        <div className="flex-1">
          <p className="font-medium text-slate-900">Confirm every online purchase</p>
          <p className="text-xs text-slate-500">
            Get an &quot;Approve this purchase?&quot; request before any online card payment goes through, like your bank&apos;s 3-D Secure check.
            Risky payments always need fingerprint or face.
          </p>
        </div>
        <Switch
          checked={on}
          disabled={!data}
          aria-label="Confirm every online purchase"
          onCheckedChange={async (v) => {
            await act("settings", { confirmOnline: v });
            toast(v ? "Purchase confirmations on" : "Purchase confirmations off");
          }}
        />
      </div>
    </section>
  );
}
