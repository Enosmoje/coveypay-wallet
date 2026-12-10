import "server-only";
import { getPasskeys, getSecurityState, isFresh, STEP_UP_WINDOW_MS } from "./session";

/** Has the user passed fingerprint / face / eye verification within `windowMs` (default 15 minutes)? */
export async function stepUpStatus(windowMs = STEP_UP_WINDOW_MS) {
  const [sec, passkeys] = await Promise.all([getSecurityState(), getPasskeys()]);
  return {
    fresh: isFresh(sec.passkeyAt, windowMs) || isFresh(sec.faceAt, windowMs) || isFresh(sec.eyeAt, windowMs),
    hasPasskeys: passkeys.length > 0,
  };
}
