import { guard } from "../guard";
import { securityOverview } from "@/lib/security/traps";
import { SecurityPanel } from "./SecurityPanel";

export const dynamic = "force-dynamic";

export default async function SecurityPage() {
  const g = await guard("/admin/security");
  if ("screen" in g) return g.screen;
  const data = await securityOverview();
  return <SecurityPanel {...JSON.parse(JSON.stringify(data))} />;
}
