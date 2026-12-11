import "server-only";
import { accountSubscriptions, sendToSubscriptions } from "@/lib/push";
import { adminClient, supabaseConfigured } from "@/lib/supabase/server";
import { centsToZar } from "@/lib/money";

/**
 * Tell a signed-in recipient straight away that money arrived (demo wallets
 * see it the next time they open the app). Nothing is sent while their
 * wallet is in safety mode.
 */
export async function notifyRecipient(ownerKey: string, amountCents: number, payerName: string) {
  if (!supabaseConfigured() || !/^[0-9a-f-]{36}$/.test(ownerKey)) return;
  const { data } = await adminClient()
    .from("wallets")
    .select("settings")
    .eq("user_id", ownerKey)
    .maybeSingle<{ settings: { safety?: { duress?: unknown } } | null }>();
  if (!data || data.settings?.safety?.duress) return;
  const subs = await accountSubscriptions(ownerKey);
  await sendToSubscriptions(subs, {
    title: `${centsToZar(amountCents)} received from ${payerName}`,
    body: "It's in your CoveyPay wallet now.",
    url: "/dashboard/receive",
    tag: `in-${ownerKey.slice(0, 8)}-${Date.now()}`,
  });
}
