import "server-only";
import { getPasskeys, getSecurityState, isFresh } from "./session";

/** Has the user passed fingerprint / face / eye verification in the last 15 minutes? */
export async function stepUpStatus() {
  const [sec, passkeys] = await Promise.all([getSecurityState(), getPasskeys()]);
  return {
    fresh: isFresh(sec.passkeyAt) || isFresh(sec.faceAt) || isFresh(sec.eyeAt),
    hasPasskeys: passkeys.length > 0,
  };
}
