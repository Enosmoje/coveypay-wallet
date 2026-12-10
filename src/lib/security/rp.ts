import "server-only";
import type { NextRequest } from "next/server";

/**
 * WebAuthn "relying party" settings. Passkeys are bound to the domain, so we
 * derive it from the request: works on localhost, Vercel previews and your
 * own domain without config. Set WEBAUTHN_RP_ID / WEBAUTHN_ORIGIN to pin it.
 */
export function relyingParty(req: NextRequest) {
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "localhost:3000";
  const proto =
    req.headers.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  const origin = process.env.WEBAUTHN_ORIGIN ?? `${proto}://${host}`;
  const rpID = process.env.WEBAUTHN_RP_ID ?? host.split(":")[0];
  return { rpID, origin, rpName: "CoveyPay" };
}
