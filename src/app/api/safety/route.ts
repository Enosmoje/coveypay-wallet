import { NextRequest, NextResponse } from "next/server";
import { loadState, saveState } from "@/lib/wallet/store";
import { WalletError } from "@/lib/wallet/engine";
import { getOrCreateUser, getSecurityState, markVerified, APP_UNLOCK_MS, SENSITIVE_WINDOW_MS } from "@/lib/security/session";
import { lockedResponse } from "@/lib/security/lock";
import { stepUpStatus } from "@/lib/security/stepUp";
import { clientKey, rateLimit } from "@/lib/rateLimit";
import { checkPin, clampDecoy, pinIsSet, publicSafety, setPins, withSafety } from "@/lib/safety/pin";
import { isDuress } from "@/lib/safety/duress";
import { endDuress, pinLockedAlert, runSafetyScope, startDuress, testAlert } from "@/lib/safety/guard";
import {
  addContact,
  listAlerts,
  listContacts,
  MAX_CONTACTS,
  newInviteLink,
  removeContact,
  toPublicContact,
} from "@/lib/safety/contacts";
import { smsProvider } from "@/lib/safety/sms";
import { parseLocation } from "@/lib/safety/location";
import { forgetCheckinLocation, getCheckin, openedAgainAlert, recordCheckin, recordCheckinLocation, setCheckinSettings, toPublicCheckin, validDays } from "@/lib/safety/checkin";
import { after } from "next/server";
import { pushConfigured } from "@/lib/push";
import type { WalletState } from "@/lib/wallet/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Safety PIN, safety contacts and alerts.
 *
 * In safety mode this API must look perfectly normal to whoever is holding
 * the phone: it never says safety mode is on, hides the alerts, and turns
 * any attempt to weaken protection (remove a contact, change the PIN) into
 * an ordinary-looking "couldn't save" error.
 */

const NOT_NOW = "Couldn't save that right now. Please try again later.";

async function view(state: WalletState, origin: string) {
  const user = await getOrCreateUser();
  const [contacts, alerts, checkin] = await Promise.all([
    listContacts(user.id),
    isDuress(state) ? Promise.resolve([]) : listAlerts(user.id, 10),
    getCheckin(user.id),
  ]);
  return {
    safety: publicSafety(state),
    contacts: contacts.map(toPublicContact),
    maxContacts: MAX_CONTACTS,
    alerts: alerts.map((a) => ({ id: a.id, kind: a.kind, title: a.title, createdAt: a.createdAt })),
    // In safety mode it must look as if the app was just opened.
    checkin: isDuress(state) ? { ...toPublicCheckin(checkin), alerted: false } : toPublicCheckin(checkin),
    channels: { push: pushConfigured(), sms: !!smsProvider() },
    guardianBase: `${origin}/guardian/`,
  };
}

async function needsScan(reason: string) {
  const su = await stepUpStatus(SENSITIVE_WINDOW_MS);
  if (su.fresh) return null;
  return NextResponse.json({ stepUp: true, reasons: [reason] }, { status: 401 });
}

export async function GET(req: NextRequest) {
  const state = await loadState();
  const locked = await lockedResponse(state);
  if (locked) return locked;
  return NextResponse.json(await view(state, req.nextUrl.origin));
}

/**
 * POST { action, ... }
 *   unlockPin    { pin }                     -> after a scan on the lock screen
 *   setPins      { pin, safetyPin, decoyCents? } (needs a scan just now)
 *   removePins   { pin }                     (needs a scan just now)
 *   setDecoy     { decoyCents }
 *   setLocation  { on }
 *   setAnomaly   { on }
 *   addContact   { name, relation?, phone? } -> returns the private invite link once
 *   newLink      { id }
 *   removeContact{ id }                      (needs a scan just now)
 *   testAlert
 *   checkin                                  -> the app was opened: reset the check-in countdown
 *   checkinLocation { loc }                  -> last known location for the check-in alert (if opted in)
 *   setCheckin   { enabled?, days? }         (turning it off needs a scan just now)
 */
export async function POST(req: NextRequest) {
  if (!(await rateLimit(`safety:${clientKey(req)}`, 30, 60_000))) return NextResponse.json({ error: "Slow down a little." }, { status: 429 });
  const body = await req.json().catch(() => ({}));
  let state = await loadState();

  // The PIN step of unlocking happens while the wallet is still locked.
  if (body.action === "unlockPin") {
    return runSafetyScope(isDuress(state), async () => {
      if (!pinIsSet(state)) return NextResponse.json({ error: "No PIN is set." }, { status: 400 });
      const sec = await getSecurityState();
      const bio = Math.max(sec.passkeyAt ?? 0, sec.faceAt ?? 0, sec.eyeAt ?? 0);
      if (!bio || Date.now() - bio >= APP_UNLOCK_MS) return NextResponse.json({ error: "Verify it's you first." }, { status: 423 });
      const c = checkPin(state, body.pin);
      if (c.result === "locked") return NextResponse.json({ error: `Too many wrong PINs. Try again in ${c.minutes} minutes.` }, { status: 400 });
      if (c.result === "wrong") {
        await saveState(c.state);
        if (c.lockedNow) await pinLockedAlert(c.state);
        return NextResponse.json(
          { error: c.lockedNow ? "Too many wrong PINs. Try again in 15 minutes." : `Wrong PIN. ${c.triesLeft} ${c.triesLeft === 1 ? "try" : "tries"} left.` },
          { status: 400 },
        );
      }
      state = c.result === "duress" ? await startDuress(c.state, "unlock") : await endDuress(c.state);
      await saveState(state);
      await markVerified("pinAt");
      // Identical answer for both PINs.
      return NextResponse.json({ ok: true });
    });
  }

  const locked = await lockedResponse(state);
  if (locked) return locked;
  const duress = isDuress(state);
  const user = await getOrCreateUser();

  return runSafetyScope(duress, async () => {
    try {
      switch (body.action) {
        case "setPins": {
          if (duress) throw new WalletError(NOT_NOW);
          const gate = await needsScan(pinIsSet(state) ? "Changing your PINs" : "Setting up your PINs");
          if (gate) return gate;
          state = setPins(state, String(body.pin ?? ""), String(body.safetyPin ?? ""), body.decoyCents !== undefined ? Number(body.decoyCents) : undefined);
          await saveState(state);
          await markVerified("pinAt"); // just proved it; no need to type it again right away
          break;
        }
        case "removePins": {
          if (duress) throw new WalletError(NOT_NOW);
          const gate = await needsScan("Turning off your PIN");
          if (gate) return gate;
          const c = checkPin(state, body.pin);
          if (c.result !== "normal") {
            if (c.result === "wrong") await saveState(c.state);
            throw new WalletError(c.result === "locked" ? "Too many wrong PINs. Try again later." : "Enter your normal PIN to turn it off.");
          }
          state = withSafety(c.state, { pinHash: undefined, safetyPinHash: undefined, pinFails: 0, pinLockedUntil: undefined });
          await saveState(state);
          break;
        }
        case "setDecoy": {
          if (duress) throw new WalletError(NOT_NOW);
          state = withSafety(state, { decoyCents: clampDecoy(Number(body.decoyCents)) });
          await saveState(state);
          break;
        }
        case "setLocation": {
          if (duress) throw new WalletError(NOT_NOW);
          state = withSafety(state, { locationOptIn: !!body.on });
          await saveState(state);
          if (!body.on) await forgetCheckinLocation(user.id);
          break;
        }
        case "setAnomaly": {
          if (duress) throw new WalletError(NOT_NOW);
          state = withSafety(state, { anomalyAlerts: !!body.on });
          await saveState(state);
          break;
        }
        case "addContact": {
          if (duress) throw new WalletError(NOT_NOW);
          const r = await addContact(user.id, state.wallet.ownerName, { name: body.name, relation: body.relation, phone: body.phone });
          return NextResponse.json({ ok: true, inviteUrl: `${req.nextUrl.origin}/guardian/${r.token}`, contactId: r.contact.id, ...(await view(state, req.nextUrl.origin)) });
        }
        case "newLink": {
          if (duress) throw new WalletError(NOT_NOW);
          const token = await newInviteLink(user.id, String(body.id ?? ""));
          return NextResponse.json({ ok: true, inviteUrl: `${req.nextUrl.origin}/guardian/${token}`, ...(await view(state, req.nextUrl.origin)) });
        }
        case "removeContact": {
          if (duress) throw new WalletError(NOT_NOW);
          const gate = await needsScan("Removing a safety contact");
          if (gate) return gate;
          await removeContact(user.id, String(body.id ?? ""));
          break;
        }
        case "checkin": {
          // Safety mode: the countdown keeps running, but the answer looks the same.
          if (duress) return NextResponse.json({ ok: true, wantLocation: false });
          const before = await recordCheckin(user.id, state.wallet.ownerName);
          if (before?.alertedAt) after(await openedAgainAlert(user.id, state.wallet.ownerName));
          const optIn = !!state.wallet.settings?.safety?.locationOptIn;
          const stale = !before?.lastLocation || Date.now() - before.lastLocation.at > 20 * 60 * 1000;
          return NextResponse.json({ ok: true, wantLocation: optIn && stale });
        }
        case "checkinLocation": {
          if (duress || !state.wallet.settings?.safety?.locationOptIn) return NextResponse.json({ ok: true });
          const p = parseLocation(typeof body.loc === "string" ? body.loc : null);
          if (p) await recordCheckinLocation(user.id, p);
          return NextResponse.json({ ok: true });
        }
        case "setCheckin": {
          if (duress) throw new WalletError(NOT_NOW);
          const patch: { enabled?: boolean; days?: number } = {};
          if (body.days !== undefined) patch.days = validDays(body.days);
          if (body.enabled !== undefined) {
            patch.enabled = !!body.enabled;
            if (!patch.enabled) {
              const gate = await needsScan("Turning off your check-in alert");
              if (gate) return gate;
            }
          }
          await setCheckinSettings(user.id, state.wallet.ownerName, patch);
          break;
        }
        case "testAlert": {
          // In safety mode, pretend it worked: the real alerts are already going out.
          if (!duress) {
            if ((await listContacts(user.id)).length === 0) throw new WalletError("Add a safety contact first.");
            await testAlert(state);
          }
          break;
        }
        default:
          return NextResponse.json({ error: "Unknown action" }, { status: 400 });
      }
      return NextResponse.json({ ok: true, ...(await view(state, req.nextUrl.origin)) });
    } catch (e) {
      if (e instanceof WalletError) return NextResponse.json({ error: e.message }, { status: 400 });
      console.error("[safety]", e);
      return NextResponse.json({ error: "Something went wrong." }, { status: 500 });
    }
  });
}
