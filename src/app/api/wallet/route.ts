import { after, NextRequest, NextResponse } from "next/server";
import {
  createCard,
  deposit,
  transferOut,
  getSettings,
  isRequestUsed,
  markRequestUsed,
  budgetLabel,
  budgetNotes,
  categorize,
  purchase,
  removeBudget,
  REPLACE_REASONS,
  setBudget,
  replaceCard,
  setArchived,
  updateCard,
  updateSettings,
  WalletError,
  type PurchaseInput,
} from "@/lib/wallet/engine";
import { loadState, resetState, saveState, toPublic } from "@/lib/wallet/store";
import { getUsdZar } from "@/lib/fx";
import { stepUpStatus } from "@/lib/security/stepUp";
import { getOrCreateUser, markVerified, SENSITIVE_WINDOW_MS } from "@/lib/security/session";
import { lockedResponse } from "@/lib/security/lock";
import { claimIncoming } from "@/lib/receive/claim";
import { cancelHeld, createIncoming, displayNameOf, linkByCode, parseRecipient, releaseHeld } from "@/lib/receive/store";
import { notifyRecipient } from "@/lib/receive/notify";
import { checkPin, pinIsSet, publicSafety } from "@/lib/safety/pin";
import { duressDecline, isDuress, maskForDuress, spendDecoy } from "@/lib/safety/duress";
import { afterPayment, ownerPushQuiet, pinLockedAlert, runSafetyScope, startDuress } from "@/lib/safety/guard";
import { currentAccount, supabaseConfigured } from "@/lib/supabase/server";
import { randomId, shortCode, sign, verify } from "@/lib/security/signed";
import { scanStore } from "@/lib/scam/scan";
import { clientKey, rateLimit } from "@/lib/rateLimit";
import { markPosPaid, readPosRequest } from "@/lib/pos";
import { quoteUsd } from "@/lib/wallet/rules";
import { preparePush, type PushPayload } from "@/lib/push";
import { centsToUsd, centsToZar } from "@/lib/money";
import type { BudgetAlert, LedgerEntry, WalletState } from "@/lib/wallet/types";
import { accountGate } from "@/lib/security/traps";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** How long an "Approve this purchase?" request stays valid. The FX rate is locked for this long. */
const CONFIRM_TTL_SEC = 120;

type ConfirmToken = {
  jti: string;
  iat: number;
  uid: string;
  cardId: string;
  merchantName: string;
  merchantUrl: string | null;
  currency: "ZAR" | "USD";
  amountCents: number;
  rateMicro: number;
};

/** Queue a push notification to be sent after the response (never slows a payment down). */
async function notify(payload: PushPayload, opts?: { skipThisDevice?: boolean }) {
  // Safety mode: the owner's phone may be in the wrong hands, so it stays quiet.
  if (ownerPushQuiet()) return;
  try {
    after(await preparePush(payload, opts));
  } catch (e) {
    console.warn("[push]", (e as Error).message);
  }
}

const last4 = (state: WalletState, cardId: string | null) => state.cards.find((c) => c.id === cardId)?.panLast4 ?? "••••";

async function notifyOutcome(state: WalletState, entry: LedgerEntry) {
  const where = entry.channel === "IN_STORE" ? " (in store)" : "";
  if (entry.status === "COMPLETED") {
    await notify({
      title: `Paid ${centsToZar(entry.zarAmountCents)} at ${entry.merchantName}${where}`,
      body: `${entry.originalCurrency === "USD" ? `${centsToUsd(entry.originalAmountCents)} · ` : ""}Card ••${last4(state, entry.cardId)} · Balance ${centsToZar(state.wallet.balanceZarCents)}${entry.cardBurned ? " · Single-use card burned" : ""}`,
      url: "/dashboard",
      tag: `pay-${entry.id}`,
    });
  } else if (entry.declineReason !== "You declined this payment") {
    const shield = /scam shield/i.test(entry.declineReason ?? "");
    await notify({
      title: shield ? `Scam Shield blocked a payment at ${entry.merchantName}` : `Payment declined at ${entry.merchantName}`,
      body: `${centsToZar(entry.zarAmountCents)} · ${entry.declineReason}`,
      url: "/dashboard",
      tag: `pay-${entry.id}`,
      urgent: shield,
    });
  }
}

async function notifyBudgets(alerts: BudgetAlert[]) {
  for (const a of alerts) {
    const label = budgetLabel(a.category);
    await notify({
      title: a.threshold === 100 ? `${label[0].toUpperCase()}${label.slice(1)} budget reached` : `80% of your ${label} budget used`,
      body: `${centsToZar(a.spentCents)} of ${centsToZar(a.limitCents)} this month.${a.threshold === 100 ? " Consider pausing spending here." : ` ${centsToZar(Math.max(0, a.limitCents - a.spentCents))} left.`}`,
      url: "/dashboard/spending",
      tag: `budget-${a.category}-${a.threshold}`,
    });
  }
}

async function snapshot(state: WalletState) {
  const [fx, security, account] = await Promise.all([getUsdZar(), stepUpStatus(), currentAccount()]);
  return {
    ...maskForDuress(state, toPublic(state)),
    fx,
    security,
    settings: { ...getSettings(state), safety: publicSafety(state) },
    account: account
      ? { mode: "account" as const, email: account.email, name: account.name }
      : { mode: "demo" as const, accountsAvailable: supabaseConfigured() },
  };
}

/** GET /api/wallet -> wallet, cards (masked), ledger, FX rate, step-up status, settings */
export async function GET() {
  const blocked = await accountGate((await currentAccount())?.id);
  if (blocked) return blocked;
  const loaded = await loadState();
  const locked = await lockedResponse(loaded);
  if (locked) return locked;
  // Money other people sent since the wallet last loaded.
  const { state, received } = await claimIncoming(loaded);
  return NextResponse.json({ ...(await snapshot(state)), received: isDuress(state) ? [] : received });
}

/**
 * POST /api/wallet { action, ... }
 *   topup         { method, amountCents }
 *   createCard    { cardType, label?, limitCents, lockedDomain? }
 *   updateCard    { cardId, frozen?, internationalEnabled?, limitCents?, label? }  (unfreeze needs a scan just now)
 *   archiveCard   { cardId, archived }            -> burned cards only
 *   replaceCard   { cardId, reason }              -> new number/CVV/expiry, old card burned (needs a scan just now)
 *   settings      { confirmOnline }
 *   reveal        { cardId }                      -> needs a fresh fingerprint/face check
 *   purchase      { cardId, merchantName, merchantUrl?, currency, amountCents, confirmToken? }
 *   rejectPurchase{ confirmToken }                -> user tapped "Decline" on the confirmation
 *   payInStore    { requestToken, cardId }        -> pay a till's QR payment request
 *   reset
 */
export async function POST(req: NextRequest) {
  const blocked = await accountGate((await currentAccount())?.id);
  if (blocked) return blocked;
  if (!(await rateLimit(`wallet:${clientKey(req)}`, 60, 60_000))) {
    return NextResponse.json({ error: "Slow down a little." }, { status: 429 });
  }
  const body = await req.json().catch(() => ({}));
  const raw = await loadState();
  const locked = await lockedResponse(raw);
  if (locked) return locked;
  const { state: loaded } = await claimIncoming(raw);
  return runSafetyScope(isDuress(loaded), () => handle(body, loaded));
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function handle(body: any, loaded: WalletState) {
  let state = loaded;
  try {
    switch (body.action) {
      case "topup": {
        if (isDuress(state)) throw new WalletError("Top-ups are unavailable right now. Please try again later.");
        state = deposit(state, body.method, Number(body.amountCents));
        await saveState(state);
        await notify({
          title: `${centsToZar(state.ledger[0].zarAmountCents)} added to your wallet`,
          body: `${state.ledger[0].merchantName} · Balance ${centsToZar(state.wallet.balanceZarCents)}`,
          url: "/dashboard",
          tag: `topup-${state.ledger[0].id}`,
        });
        return NextResponse.json({ ok: true, ...(await snapshot(state)) });
      }

      case "createCard": {
        const cardType = body.cardType === "SINGLE_USE" ? "SINGLE_USE" : "STANDARD";
        if (cardType === "SINGLE_USE") {
          const gate = await needsScan("Creating a single-use card");
          if (gate) return gate;
        }
        const r = createCard(state, {
          cardType,
          label: typeof body.label === "string" ? body.label : undefined,
          limitCents: Number(body.limitCents),
          lockedDomain: typeof body.lockedDomain === "string" ? body.lockedDomain.slice(0, 100) : undefined,
        });
        await saveState(r.state);
        return NextResponse.json({ ok: true, cardId: r.card.id, ...(await snapshot(r.state)) });
      }

      case "updateCard": {
        const existing = state.cards.find((c) => c.id === body.cardId);
        if (body.frozen === false && existing?.status === "FROZEN") {
          const gate = await needsScan("Unfreezing a card");
          if (gate) return gate;
        }
        const unfreezing = body.frozen === false && existing?.status === "FROZEN";
        state = updateCard(state, String(body.cardId), {
          frozen: typeof body.frozen === "boolean" ? body.frozen : undefined,
          internationalEnabled: typeof body.internationalEnabled === "boolean" ? body.internationalEnabled : undefined,
          limitCents: body.limitCents !== undefined ? Number(body.limitCents) : undefined,
          label: typeof body.label === "string" ? body.label : undefined,
        });
        await saveState(state);
        if (unfreezing) {
          await notify({ title: `Card ••${existing!.panLast4} was unfrozen`, body: "It can be used for payments again. Wasn't you? Freeze it now.", url: "/dashboard/cards", tag: `sec-${existing!.id}` });
        } else if (body.frozen === true && existing) {
          await notify({ title: `Card ••${existing.panLast4} frozen`, body: "No payments will go through until you unfreeze it.", url: "/dashboard/cards", tag: `sec-${existing.id}` });
        }
        return NextResponse.json({ ok: true, ...(await snapshot(state)) });
      }

      case "replaceCard": {
        const gate = await needsScan("Replacing your card");
        if (gate) return gate;
        const reason = REPLACE_REASONS[body.reason as keyof typeof REPLACE_REASONS] ?? REPLACE_REASONS.OTHER;
        const r = replaceCard(state, String(body.cardId));
        await saveState(r.state);
        console.info("[card] replaced", { reason, oldLast4: r.old.panLast4, newLast4: r.card.panLast4 });
        await notify({
          title: "Your card was replaced",
          body: `New card ••${r.card.panLast4} is ready. The old card ••${r.old.panLast4} can never be charged again.`,
          url: "/dashboard/cards",
          tag: `sec-${r.card.id}`,
          urgent: true,
        });
        return NextResponse.json({ ok: true, cardId: r.card.id, oldLast4: r.old.panLast4, newLast4: r.card.panLast4, reason, ...(await snapshot(r.state)) });
      }

      case "setBudget": {
        state = setBudget(state, { category: String(body.category), limitCents: Number(body.limitCents), strict: !!body.strict });
        await saveState(state);
        return NextResponse.json({ ok: true, ...(await snapshot(state)) });
      }

      case "removeBudget": {
        state = removeBudget(state, String(body.category));
        await saveState(state);
        return NextResponse.json({ ok: true, ...(await snapshot(state)) });
      }

      case "archiveCard": {
        state = setArchived(state, String(body.cardId), body.archived !== false);
        await saveState(state);
        return NextResponse.json({ ok: true, ...(await snapshot(state)) });
      }

      case "settings": {
        state = updateSettings(state, { confirmOnline: typeof body.confirmOnline === "boolean" ? body.confirmOnline : undefined });
        await saveState(state);
        return NextResponse.json({ ok: true, ...(await snapshot(state)) });
      }

      case "reveal": {
        const card = state.cards.find((c) => c.id === body.cardId);
        if (!card) throw new WalletError("Card not found.");
        const su = await stepUpStatus();
        if (!su.fresh) {
          return NextResponse.json({ stepUp: true, reasons: ["Showing full card details"] }, { status: 401 });
        }
        await notify(
          { title: "Your card details were viewed", body: `Full number and CVV of card ••${card.panLast4} were shown. Wasn't you? Freeze the card.`, url: "/dashboard/cards", tag: `view-${card.id}` },
          { skipThisDevice: true },
        );
        return NextResponse.json({ pan: card.simulatedPan, cvv: card.simulatedCvv, expiry: card.expiry, name: state.wallet.ownerName });
      }

      case "purchase":
        return await onlinePurchase(state, body);

      case "lookupRecipient": {
        const code = parseRecipient(body.to);
        if (!code) throw new WalletError("Paste their CoveyPay pay link, pay code or PayShap ID.");
        const link = await linkByCode(code);
        if (!link) throw new WalletError("No CoveyPay wallet has that code. Check it with them.");
        if (link.ownerKey === (await getOrCreateUser()).id) throw new WalletError("That's your own pay code.");
        return NextResponse.json({ code: link.code, displayName: link.displayName });
      }

      case "sendMoney":
        return await sendMoney(state, body);

      case "rejectPurchase": {
        const user = await getOrCreateUser();
        const t = verify<ConfirmToken>(body.confirmToken);
        if (!t || t.uid !== user.id) throw new WalletError("This request has already expired.");
        if (isRequestUsed(state, t.jti)) throw new WalletError("This request was already answered.");
        const out = purchase(state, toInput(t), {
          rateMicro: t.rateMicro,
          stepUpFresh: true,
          forceDecline: "You declined this payment",
        });
        if (out.kind !== "declined") throw new WalletError("Couldn't record the decline.");
        state = markRequestUsed(out.state, t.jti);
        await saveState(state);
        return NextResponse.json({ outcome: "declined", entry: out.entry, scan: null, ...(await snapshot(state)) });
      }

      case "payInStore": {
        const pos = readPosRequest(String(body.requestToken ?? ""));
        if (!pos) throw new WalletError("This till code has expired. Ask the cashier for a new one.");
        if (isRequestUsed(state, pos.jti)) throw new WalletError("You've already paid this one.");
        const gate = await pinGate(state, body);
        if ("response" in gate) return gate.response;
        state = gate.state;
        const su = await stepUpStatus();
        const before = state;
        const out = purchase(
          state,
          { cardId: String(body.cardId), merchantName: pos.merchant, currency: "ZAR", amountCents: pos.amountCents, channel: "IN_STORE" },
          { rateMicro: 0, stepUpFresh: su.fresh, forceDecline: duressDecline(state, pos.amountCents) ?? undefined },
        );
        if (out.kind === "step_up") {
          if (gate.changed) await saveState(state);
          return NextResponse.json({ outcome: "step_up", reasons: out.reasons, totalZarCents: out.totalZarCents });
        }
        let next = out.kind === "approved" ? spendDecoy(out.state, out.entry.zarAmountCents) : out.state;
        next = (await afterPayment(before, out.entry, next)).state;
        let receipt: string | null = null;
        if (out.kind === "approved") {
          next = markRequestUsed(next, pos.jti);
          receipt = shortCode(pos.jti);
          markPosPaid(pos.jti);
        }
        await saveState(next);
        await notifyOutcome(next, out.entry);
        if (out.kind === "approved") await notifyBudgets(out.alerts);
        return NextResponse.json({
          outcome: out.kind,
          entry: out.entry,
          receipt,
          budgetAlerts: out.kind === "approved" ? out.alerts : [],
          ...(await snapshot(next)),
        });
      }

      case "peekConfirm": {
        // The approval screen opened from a notification on another device.
        const user = await getOrCreateUser();
        const t = verify<ConfirmToken>(String(body.confirmToken ?? ""));
        if (!t || t.uid !== user.id) return NextResponse.json({ status: "expired" });
        const done = state.ledger.find((e) => e.requestId === t.jti);
        if (done || isRequestUsed(state, t.jti)) return NextResponse.json({ status: done?.status === "COMPLETED" ? "approved" : "declined", entry: done ?? null });
        return NextResponse.json({ status: "pending", confirm: confirmDetails(state, t, String(body.confirmToken)) });
      }

      case "confirmStatus": {
        // Polled by the device that started the purchase while it waits for approval elsewhere.
        const user = await getOrCreateUser();
        const t = verify<ConfirmToken>(String(body.confirmToken ?? ""));
        if (!t || t.uid !== user.id) return NextResponse.json({ status: "expired" });
        const done = state.ledger.find((e) => e.requestId === t.jti);
        if (!done) return NextResponse.json({ status: "pending" });
        return NextResponse.json({ status: done.status === "COMPLETED" ? "approved" : "declined", entry: done, ...(await snapshot(state)) });
      }

      case "reset": {
        state = await resetState();
        return NextResponse.json({ ok: true, ...(await snapshot(state)) });
      }

      default:
        return NextResponse.json({ error: "Unknown action" }, { status: 400 });
    }
  } catch (e) {
    if (e instanceof WalletError) return NextResponse.json({ error: e.message }, { status: 400 });
    console.error("[wallet]", e);
    return NextResponse.json({ error: "Something went wrong." }, { status: 500 });
  }
}

/**
 * Wallet to wallet. The recipient's credit is recorded first as HELD, then the
 * sender's wallet is debited, then the credit is released. If the debit fails,
 * the credit is cancelled, so money is never created or lost in between.
 */
async function sendMoney(stateIn: WalletState, body: Record<string, unknown>) {
  const user = await getOrCreateUser();
  const code = parseRecipient(body.to);
  const link = code ? await linkByCode(code) : null;
  if (!link) throw new WalletError("Choose who you're sending to first.");
  if (link.ownerKey === user.id) throw new WalletError("You can't send money to yourself.");
  const amount = Math.trunc(Number(body.amountCents));
  const reference = typeof body.reference === "string" ? body.reference.trim().slice(0, 40) : "";

  const gate = await pinGate(stateIn, body);
  if ("response" in gate) return gate.response;
  let state = gate.state;

  const su = await stepUpStatus();
  const requestId = randomId(12);
  const before = state;
  const out = transferOut(
    state,
    { amountCents: amount, toName: link.displayName, reference, requestId },
    { stepUpFresh: su.fresh, forceDecline: Number.isSafeInteger(amount) && amount > 0 ? duressDecline(state, amount) ?? undefined : undefined },
  );

  if (out.kind === "step_up") {
    if (gate.changed) await saveState(state);
    return NextResponse.json({ outcome: "step_up", reasons: out.reasons, totalZarCents: out.totalZarCents });
  }
  if (out.kind === "declined") {
    state = (await afterPayment(before, out.entry, out.state)).state;
    await saveState(state);
    return NextResponse.json({ outcome: "declined", entry: out.entry, ...(await snapshot(state)) });
  }

  const senderName = displayNameOf(state.wallet.ownerName);
  const held = await createIncoming(link, { amountCents: amount, payerName: senderName, reference, method: "COVEYPAY" }, { held: true, senderKey: user.id });
  let next = spendDecoy(out.state, amount);
  next = (await afterPayment(before, out.entry, next)).state;
  try {
    await saveState(next);
  } catch (e) {
    await cancelHeld(held.id);
    throw e;
  }
  await releaseHeld(held.id);
  after(() => notifyRecipient(link.ownerKey, amount, senderName).catch((e) => console.warn("[send] push:", e.message)));
  await notify(
    { title: `Sent ${centsToZar(amount)} to ${link.displayName}`, body: `Balance ${centsToZar(next.wallet.balanceZarCents)}. Wasn't you? Freeze your cards and contact us.`, url: "/dashboard", tag: `send-${requestId}` },
    { skipThisDevice: true },
  );
  return NextResponse.json({
    outcome: "approved",
    entry: out.entry,
    to: link.displayName,
    receipt: shortCode(held.id),
    ...(await snapshot(next)),
  });
}

/** Sensitive actions need a fingerprint / face / eye check from the last 2 minutes. */
async function needsScan(reason: string) {
  const su = await stepUpStatus(SENSITIVE_WINDOW_MS);
  if (su.fresh) return null;
  return NextResponse.json({ stepUp: true, reasons: [reason] }, { status: 401 });
}

function toInput(t: ConfirmToken): PurchaseInput {
  return {
    cardId: t.cardId,
    merchantName: t.merchantName,
    merchantUrl: t.merchantUrl,
    currency: t.currency,
    amountCents: t.amountCents,
    channel: "ONLINE",
    requestId: t.jti,
  };
}

function confirmDetails(state: WalletState, t: ConfirmToken, token: string) {
  const card = state.cards.find((c) => c.id === t.cardId);
  const q = t.currency === "USD" ? quoteUsd(t.amountCents, t.rateMicro) : { totalZarCents: t.amountCents, feeZarCents: 0 };
  const reasons: string[] = [];
  if (t.currency === "USD") reasons.push("International (USD) payment");
  if (q.totalZarCents >= 2_000_00) reasons.push("Amount is R 2,000.00 or more");
  return {
    token,
    expiresInSec: Math.max(0, Math.round((t.iat + CONFIRM_TTL_SEC * 1000 - Date.now()) / 1000)),
    merchantName: t.merchantName.trim(),
    merchantUrl: t.merchantUrl,
    currency: t.currency,
    amountCents: t.amountCents,
    totalZarCents: q.totalZarCents,
    feeZarCents: q.feeZarCents,
    rate: t.currency === "USD" ? (t.rateMicro / 1_000_000).toFixed(4) : null,
    card: { label: card?.label ?? "Card", panLast4: card?.panLast4 ?? "••••", cardType: card?.cardType ?? "STANDARD" },
    stepUpReasons: reasons,
    budgetNotes: budgetNotes(state, categorize(t.merchantName), q.totalZarCents),
    pinRequired: pinIsSet(state),
  };
}

/**
 * With an app PIN set, approving a payment needs the PIN. The Safety PIN
 * approves too (so nobody watching can tell), but quietly starts safety mode.
 */
async function pinGate(
  state: WalletState,
  body: Record<string, unknown>,
): Promise<{ state: WalletState; changed: boolean } | { response: NextResponse }> {
  if (!pinIsSet(state)) return { state, changed: false };
  if (typeof body.pin !== "string" || !body.pin) {
    return { response: NextResponse.json({ needPin: true, error: "Enter your PIN to approve." }, { status: 400 }) };
  }
  const c = checkPin(state, body.pin);
  if (c.result === "locked") {
    return { response: NextResponse.json({ needPin: true, error: `Too many wrong PINs. Try again in ${c.minutes} minutes.` }, { status: 400 }) };
  }
  if (c.result === "wrong") {
    await saveState(c.state);
    if (c.lockedNow) await pinLockedAlert(c.state);
    return {
      response: NextResponse.json(
        { needPin: true, error: c.lockedNow ? "Too many wrong PINs. Try again in 15 minutes." : `Wrong PIN. ${c.triesLeft} ${c.triesLeft === 1 ? "try" : "tries"} left.` },
        { status: 400 },
      ),
    };
  }
  await markVerified("pinAt");
  const next = c.result === "duress" ? await startDuress(c.state, "approval") : c.state;
  return { state: next, changed: true };
}

/**
 * Online card payment, 3-D Secure style:
 *  1. Rules run first; a decline is recorded straight away.
 *  2. If confirmations are on, the app gets "Approve this purchase?" with the
 *     exchange rate locked in a signed token for 2 minutes. Nothing is charged yet.
 *  3. Approve sends the token back (after fingerprint / face when the payment is risky).
 */
async function onlinePurchase(stateIn: WalletState, body: Record<string, unknown>) {
  let state = stateIn;
  const user = await getOrCreateUser();
  let input: PurchaseInput;
  let rateMicro: number;
  let confirmed: ConfirmToken | null = null;
  let pinChanged = false;

  if (body.confirmToken) {
    confirmed = verify<ConfirmToken>(String(body.confirmToken));
    if (!confirmed || confirmed.uid !== user.id) throw new WalletError("The approval request expired. Please try the payment again.");
    if (isRequestUsed(state, confirmed.jti)) throw new WalletError("This payment was already approved.");
    const gate = await pinGate(state, body);
    if ("response" in gate) return gate.response;
    state = gate.state;
    pinChanged = gate.changed;
    input = toInput(confirmed);
    rateMicro = confirmed.rateMicro; // the rate the user saw and approved
  } else {
    const merchantUrl = typeof body.merchantUrl === "string" && body.merchantUrl.trim() ? body.merchantUrl.trim().slice(0, 500) : null;
    input = {
      cardId: String(body.cardId),
      merchantName: String(body.merchantName ?? ""),
      merchantUrl,
      currency: body.currency === "USD" ? "USD" : "ZAR",
      amountCents: Number(body.amountCents),
      channel: "ONLINE",
    };
    rateMicro = (await getUsdZar()).rateMicro;
  }

  let scan = null;
  if (input.merchantUrl) {
    try {
      scan = await scanStore(input.merchantUrl);
    } catch (e) {
      throw new WalletError(`Store link: ${(e as Error).message}`);
    }
  }
  const su = await stepUpStatus();
  const total = input.currency === "USD" ? quoteUsd(Math.trunc(input.amountCents), rateMicro).totalZarCents : Math.trunc(input.amountCents);
  const before = state;
  const out = purchase(state, input, {
    rateMicro,
    stepUpFresh: su.fresh,
    scam: scan ? { verdict: scan.verdict, score: scan.riskScore, domain: scan.domain } : null,
    forceDecline: Number.isSafeInteger(total) && total > 0 ? duressDecline(state, total) ?? undefined : undefined,
  });

  if (out.kind === "declined") {
    let next = confirmed ? markRequestUsed(out.state, confirmed.jti) : out.state;
    next = (await afterPayment(before, out.entry, next)).state;
    await saveState(next);
    await notifyOutcome(next, out.entry);
    return NextResponse.json({ outcome: "declined", entry: out.entry, scan, ...(await snapshot(next)) });
  }

  // Ask the cardholder first. With an app PIN set, every online payment needs the PIN.
  if (!confirmed && (getSettings(state).confirmOnline || pinIsSet(state))) {
    const tokenPayload = {
      jti: randomId(12),
      iat: Date.now(),
      uid: user.id,
      cardId: input.cardId,
      merchantName: input.merchantName,
      merchantUrl: input.merchantUrl ?? null,
      currency: input.currency,
      amountCents: input.amountCents,
      rateMicro,
    } satisfies ConfirmToken;
    const token = sign(tokenPayload, CONFIRM_TTL_SEC);
    const card = state.cards.find((c) => c.id === input.cardId)!;
    const q = input.currency === "USD" ? quoteUsd(input.amountCents, rateMicro) : { totalZarCents: input.amountCents, feeZarCents: 0 };
    // Send the approval request to the user's OTHER devices (this one shows it on screen).
    await notify(
      {
        title: `Approve ${input.currency === "USD" ? centsToUsd(input.amountCents) : centsToZar(q.totalZarCents)} at ${input.merchantName.trim()}?`,
        body: `Online payment with card ••${card.panLast4}. Tap to approve or decline. Expires in 2 minutes.`,
        url: `/dashboard/approve?t=${encodeURIComponent(token)}`,
        tag: `approve-${tokenPayload.jti}`,
        urgent: true,
        requireInteraction: true,
      },
      { skipThisDevice: true },
    );
    return NextResponse.json({
      outcome: "confirm",
      scan,
      confirm: {
        token,
        expiresInSec: CONFIRM_TTL_SEC,
        merchantName: input.merchantName.trim(),
        merchantUrl: input.merchantUrl,
        currency: input.currency,
        amountCents: input.amountCents,
        totalZarCents: q.totalZarCents,
        feeZarCents: q.feeZarCents,
        rate: input.currency === "USD" ? (rateMicro / 1_000_000).toFixed(4) : null,
        card: { label: card.label, panLast4: card.panLast4, cardType: card.cardType },
        stepUpReasons: out.kind === "step_up" ? out.reasons : [],
        budgetNotes: budgetNotes(state, categorize(input.merchantName), q.totalZarCents),
        pinRequired: pinIsSet(state),
      },
    });
  }

  if (out.kind === "step_up") {
    if (pinChanged) await saveState(state);
    return NextResponse.json({ outcome: "step_up", reasons: out.reasons, totalZarCents: out.totalZarCents, scan });
  }

  let next = confirmed ? markRequestUsed(out.state, confirmed.jti) : out.state;
  next = spendDecoy(next, out.entry.zarAmountCents);
  next = (await afterPayment(before, out.entry, next)).state;
  await saveState(next);
  await notifyOutcome(next, out.entry);
  await notifyBudgets(out.alerts);
  return NextResponse.json({ outcome: "approved", entry: out.entry, scan, budgetAlerts: out.alerts, ...(await snapshot(next)) });
}
