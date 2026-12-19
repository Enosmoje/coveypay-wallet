import { after, NextRequest, NextResponse } from "next/server";
import { preparePush } from "@/lib/push";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticatorTransportFuture,
} from "@simplewebauthn/server";
import { relyingParty } from "@/lib/security/rp";
import { currentAccount } from "@/lib/supabase/server";
import {
  getOrCreateUser,
  getPasskeys,
  isUnlocked,
  markVerified,
  savePasskeys,
  setChallenge,
  takeChallenge,
} from "@/lib/security/session";

export const runtime = "nodejs";

/**
 * Passkeys = fingerprint / Face ID / device PIN, checked by the phone's own
 * secure hardware. The server only ever sees a public key and a signature;
 * no biometric data leaves the device (good for POPIA).
 *
 *   POST /api/auth/passkey/register-options
 *   POST /api/auth/passkey/register-verify
 *   POST /api/auth/passkey/login-options
 *   POST /api/auth/passkey/login-verify
 */
export async function POST(req: NextRequest, ctx: { params: Promise<{ action: string }> }) {
  const { action } = await ctx.params;
  const { rpID, rpName, origin } = relyingParty(req);

  // Adding or removing a device on an account needs the account to be unlocked
  // first, so a stolen password alone can't register the thief's fingerprint.
  if ((action === "register-options" || action === "remove-all") && (await currentAccount()) && !(await isUnlocked())) {
    return fail("Verify with a face or eye scan first, then add this device.", 423);
  }

  try {
    switch (action) {
      case "register-options": {
        const user = await getOrCreateUser();
        const existing = await getPasskeys();
        const options = await generateRegistrationOptions({
          rpName,
          rpID,
          userName: user.name,
          userDisplayName: user.name,
          userID: new TextEncoder().encode(user.id),
          attestationType: "none",
          excludeCredentials: existing.map((c) => ({
            id: c.id,
            transports: c.transports as AuthenticatorTransportFuture[] | undefined,
          })),
          authenticatorSelection: {
            residentKey: "preferred",
            // "required" forces the fingerprint / face / PIN prompt.
            userVerification: "required",
            authenticatorAttachment: "platform",
          },
        });
        await setChallenge({ challenge: options.challenge, purpose: "register" });
        return NextResponse.json(options);
      }

      case "register-verify": {
        const body = await req.json();
        const expectedChallenge = await takeChallenge("register");
        if (!expectedChallenge) return fail("Registration timed out. Try again.");

        const result = await verifyRegistrationResponse({
          response: body.response,
          expectedChallenge,
          expectedOrigin: origin,
          expectedRPID: rpID,
          requireUserVerification: true,
        });
        if (!result.verified || !result.registrationInfo) return fail("Could not verify this device.");

        const { credential, credentialDeviceType, credentialBackedUp } = result.registrationInfo;
        const list = await getPasskeys();
        list.push({
          id: credential.id,
          publicKey: Buffer.from(credential.publicKey).toString("base64url"),
          counter: credential.counter,
          transports: credential.transports,
          deviceType: credentialDeviceType,
          backedUp: credentialBackedUp,
          label: String(body.label || "This device").slice(0, 40),
          createdAt: Date.now(),
        });
        await savePasskeys(list);
        await markVerified("passkeyAt");
        try {
          after(
            await preparePush({
              title: "New fingerprint / Face ID device added",
              body: `${String(body.label || "A device")} can now unlock your CoveyPay wallet. Wasn't you? Remove it in Security.`,
              url: "/dashboard/security",
              tag: "sec-passkey",
              urgent: true,
            }),
          );
        } catch (e) {
          console.warn("[passkey] new-device alert not sent:", (e as Error).message);
        }
        return NextResponse.json({ verified: true, count: list.length });
      }

      case "login-options": {
        const list = await getPasskeys();
        if (list.length === 0) return fail("No fingerprint / Face ID set up on this browser yet.", 404);
        const options = await generateAuthenticationOptions({
          rpID,
          userVerification: "required",
          allowCredentials: list.map((c) => ({
            id: c.id,
            transports: c.transports as AuthenticatorTransportFuture[] | undefined,
          })),
        });
        await setChallenge({ challenge: options.challenge, purpose: "login" });
        return NextResponse.json(options);
      }

      case "login-verify": {
        const body = await req.json();
        const expectedChallenge = await takeChallenge("login");
        if (!expectedChallenge) return fail("Sign-in timed out. Try again.");

        const list = await getPasskeys();
        const stored = list.find((c) => c.id === body.response?.id);
        if (!stored) return fail("Unknown device.");

        const result = await verifyAuthenticationResponse({
          response: body.response,
          expectedChallenge,
          expectedOrigin: origin,
          expectedRPID: rpID,
          requireUserVerification: true,
          credential: {
            id: stored.id,
            publicKey: new Uint8Array(Buffer.from(stored.publicKey, "base64url")),
            counter: stored.counter,
            transports: stored.transports as AuthenticatorTransportFuture[] | undefined,
          },
        });
        if (!result.verified) return fail("Fingerprint / Face ID check failed.");

        // Signature counter guards against cloned authenticators.
        stored.counter = result.authenticationInfo.newCounter;
        await savePasskeys(list);
        await markVerified("passkeyAt");
        return NextResponse.json({ verified: true });
      }

      case "remove-all": {
        await savePasskeys([]);
        return NextResponse.json({ ok: true });
      }

      default:
        return fail("Unknown action", 404);
    }
  } catch (err) {
    console.error("[passkey]", action, err);
    return fail(err instanceof Error ? err.message : "Passkey error");
  }
}

function fail(message: string, status = 400) {
  return NextResponse.json({ verified: false, error: message }, { status });
}
