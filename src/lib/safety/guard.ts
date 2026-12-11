import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { after } from "next/server";
import { headers } from "next/headers";
import { getOrCreateUser } from "@/lib/security/session";
import { centsToZar } from "@/lib/money";
import type { LedgerEntry, WalletState } from "@/lib/wallet/types";
import { ANOMALY_COOLDOWN_MS, detectAnomalies } from "./anomaly";
import { activateDuress, clearDuress, decoyLeft, isDuress } from "./duress";
import { raiseAlert, type AlertKind } from "./contacts";
import { LOCATION_HEADER, parseLocation } from "./location";
import { safetyOf, withSafety } from "./pin";

/**
 * Glue between payments and safety contacts. Everything here is queued with
 * after(), so a payment response is never slowed down by alerts.
 */

/** Per-request switch: in safety mode, nothing is pushed to the owner's own devices. */
const scope = new AsyncLocalStorage<{ quiet: boolean }>();
export const runSafetyScope = <T,>(quiet: boolean, fn: () => Promise<T>) => scope.run({ quiet }, fn);
export const ownerPushQuiet = () => scope.getStore()?.quiet ?? false;
const goQuiet = () => {
  const s = scope.getStore();
  if (s) s.quiet = true;
};

const first = (n: string) => n.trim().split(/\s+/)[0] || "Your contact";

export async function requestLocation() {
  return parseLocation((await headers()).get(LOCATION_HEADER));
}

async function queue(kind: AlertKind, state: WalletState, title: string, body: string) {
  try {
    const user = await getOrCreateUser();
    const location = safetyOf(state).locationOptIn ? await requestLocation() : null;
    after(await raiseAlert({ ownerKey: user.id, ownerName: state.wallet.ownerName, kind, title, body, location }));
  } catch (e) {
    console.error("[safety] alert failed:", (e as Error).message);
  }
}

/** The Safety PIN was used: start safety mode and alert the contacts. */
export async function startDuress(state: WalletState, where: "unlock" | "approval"): Promise<WalletState> {
  const r = activateDuress(state);
  goQuiet();
  if (r.started) {
    const name = first(state.wallet.ownerName);
    await queue(
      "DURESS",
      r.state,
      `🚨 ${name} used the Safety PIN`,
      `${name} may be in danger or being forced to ${where === "unlock" ? "open the wallet" : "pay"}. Safety mode is on: only ${centsToZar(decoyLeft(r.state))} can be spent. Don't phone ${name}; it could make things worse. Call SAPS on 10111 and share the location.`,
    );
  }
  return r.state;
}

/** Unlocked with the normal PIN: safety mode ends and the contacts are told. */
export async function endDuress(state: WalletState): Promise<WalletState> {
  const r = clearDuress(state);
  if (r.cleared) {
    const name = first(state.wallet.ownerName);
    await queue("SAFE", r.state, `${name} unlocked with the normal PIN`, `Safety mode is off. ${name}'s wallet is back to normal.`);
  }
  return r.state;
}

export async function pinLockedAlert(state: WalletState) {
  const name = first(state.wallet.ownerName);
  await queue("PIN_LOCK", state, `5 wrong PINs on ${name}'s wallet`, `Someone typed the wrong PIN 5 times. The wallet is locked for 15 minutes. Check that ${name} is OK.`);
}

export async function testAlert(state: WalletState) {
  const name = first(state.wallet.ownerName);
  await queue("TEST", state, `Test alert from ${name}`, `This is only a test. If ${name} is ever in danger, alerts will look like this.`);
}

/**
 * After every card payment (approved or declined): in safety mode, tell the
 * contacts about each attempt; otherwise check for unusual spending.
 * Returns the state to save (it remembers when the last alert went out).
 */
export async function afterPayment(
  before: WalletState,
  entry: LedgerEntry,
  next: WalletState,
): Promise<{ state: WalletState; flags: string[] }> {
  if (entry.type !== "PURCHASE" || entry.declineReason === "You declined this payment") return { state: next, flags: [] };
  const name = first(next.wallet.ownerName);
  const amount = centsToZar(entry.zarAmountCents);

  if (isDuress(next)) {
    await queue(
      "DURESS",
      next,
      entry.category === "Money sent"
        ? `${name}: ${entry.status === "COMPLETED" ? "sent" : "tried to send"} ${amount} ${entry.merchantName.replace(/^To /, "to ")}`
        : `${name}: ${entry.status === "COMPLETED" ? "paid" : "tried to pay"} ${amount} at ${entry.merchantName}`,
      `${entry.channel === "IN_STORE" ? "In a shop" : "Online"}. ${entry.status === "COMPLETED" ? "Approved" : `Declined (${entry.declineReason})`}. Safety mode is still on: ${centsToZar(decoyLeft(next))} of the safety balance left.`,
    );
    return { state: next, flags: [] };
  }

  const sf = safetyOf(next);
  if (sf.anomalyAlerts === false) return { state: next, flags: [] };
  const flags = detectAnomalies(before, entry, next);
  if (!flags.length) return { state: next, flags: [] };
  const now = Date.now();
  const recent = sf.lastAnomalyAt && now - sf.lastAnomalyAt < ANOMALY_COOLDOWN_MS;
  const fresh = flags.filter((f) => !(sf.lastAnomalyCodes ?? []).includes(f.code));
  // Within the cool-down, only a new kind of warning sign goes out again.
  if (recent && !fresh.length) return { state: next, flags: flags.map((f) => f.text) };

  await queue(
    "ANOMALY",
    next,
    `Unusual spending on ${name}'s wallet`,
    `${flags.map((f) => f.text).join("; ")}. Latest: ${amount} ${entry.category === "Money sent" ? entry.merchantName.replace(/^To /, "to ") : `at ${entry.merchantName}`} (${entry.status === "COMPLETED" ? "approved" : "declined"}). Check that ${name} is OK.`,
  );
  const codes = recent ? [...new Set([...(sf.lastAnomalyCodes ?? []), ...flags.map((f) => f.code)])] : flags.map((f) => f.code);
  return { state: withSafety(next, { lastAnomalyAt: now, lastAnomalyCodes: codes }), flags: flags.map((f) => f.text) };
}
