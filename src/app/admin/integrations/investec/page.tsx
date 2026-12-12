import { guard } from "../../guard";
import { investecBase, investecConfigured, investecIsSandbox } from "@/lib/investec/client";
import { InvestecSandbox } from "./InvestecSandbox";

export const dynamic = "force-dynamic";

export default async function InvestecPage() {
  const g = await guard("/admin/integrations/investec");
  if ("screen" in g) return g.screen;
  return <InvestecSandbox configured={investecConfigured()} sandbox={investecIsSandbox()} base={investecBase()} />;
}
