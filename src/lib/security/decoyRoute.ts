import "server-only";
import type { NextRequest } from "next/server";
import { currentAccount } from "@/lib/supabase/server";
import { recordTrip } from "./traps";

/**
 * A decoy API route: nothing in CoveyPay links to it or calls it, so anyone
 * calling it is probing. It answers like a real but protected endpoint.
 */
export function decoyRoute(name: string) {
  const handler = async (req: NextRequest) => {
    const actor = (await currentAccount().catch(() => null))?.id ?? null;
    await recordTrip(req, "decoy_route", `${req.method} ${name}`, actor);
    await new Promise((r) => setTimeout(r, 400 + Math.random() * 600));
    return Response.json({ error: "Unauthorized" }, { status: 401, headers: { "WWW-Authenticate": 'Bearer realm="admin"' } });
  };
  return { GET: handler, POST: handler, PUT: handler, DELETE: handler };
}
