import { NextRequest, NextResponse } from "next/server";
import { createCard, deposit, purchase, updateCard, WalletError } from "@/lib/wallet/engine";
import { loadState, resetState, saveState, toPublic } from "@/lib/wallet/store";
import { getUsdZar } from "@/lib/fx";
import { stepUpStatus } from "@/lib/security/stepUp";
import { scanStore } from "@/lib/scam/scan";
import { clientKey, rateLimit } from "@/lib/rateLimit";
import type { WalletState } from "@/lib/wallet/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

async function snapshot(state: WalletState) {
  const [fx, security] = await Promise.all([getUsdZar(), stepUpStatus()]);
  return { ...toPublic(state), fx, security };
}

/** GET /api/wallet -> wallet, cards (masked), ledger, FX rate, step-up status */
export async function GET() {
  return NextResponse.json(await snapshot(await loadState()));
}

/**
 * POST /api/wallet { action, ... }
 *   topup     { method, amountCents }
 *   createCard{ cardType, label?, limitCents, lockedDomain? }
 *   updateCard{ cardId, frozen?, internationalEnabled?, limitCents?, label? }
 *   reveal    { cardId }                      -> needs a fresh fingerprint/face check
 *   purchase  { cardId, merchantName, merchantUrl?, currency, amountCents }
 *   reset
 */
export async function POST(req: NextRequest) {
  if (!rateLimit(`wallet:${clientKey(req)}`, 60, 60_000)) {
    return NextResponse.json({ error: "Slow down a little." }, { status: 429 });
  }
  const body = await req.json().catch(() => ({}));
  let state = await loadState();

  try {
    switch (body.action) {
      case "topup": {
        state = deposit(state, body.method, Number(body.amountCents));
        await saveState(state);
        return NextResponse.json({ ok: true, ...(await snapshot(state)) });
      }

      case "createCard": {
        const r = createCard(state, {
          cardType: body.cardType === "SINGLE_USE" ? "SINGLE_USE" : "STANDARD",
          label: typeof body.label === "string" ? body.label : undefined,
          limitCents: Number(body.limitCents),
          lockedDomain: typeof body.lockedDomain === "string" ? body.lockedDomain.slice(0, 100) : undefined,
        });
        await saveState(r.state);
        return NextResponse.json({ ok: true, cardId: r.card.id, ...(await snapshot(r.state)) });
      }

      case "updateCard": {
        state = updateCard(state, String(body.cardId), {
          frozen: typeof body.frozen === "boolean" ? body.frozen : undefined,
          internationalEnabled: typeof body.internationalEnabled === "boolean" ? body.internationalEnabled : undefined,
          limitCents: body.limitCents !== undefined ? Number(body.limitCents) : undefined,
          label: typeof body.label === "string" ? body.label : undefined,
        });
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
        return NextResponse.json({ pan: card.simulatedPan, cvv: card.simulatedCvv, expiry: card.expiry });
      }

      case "purchase": {
        const merchantUrl = typeof body.merchantUrl === "string" && body.merchantUrl.trim() ? body.merchantUrl.trim() : null;
        let scan = null;
        if (merchantUrl) {
          try {
            scan = await scanStore(merchantUrl);
          } catch (e) {
            throw new WalletError(`Store link: ${(e as Error).message}`);
          }
        }
        const [fx, su] = await Promise.all([getUsdZar(), stepUpStatus()]);
        const out = purchase(
          state,
          {
            cardId: String(body.cardId),
            merchantName: String(body.merchantName ?? ""),
            merchantUrl,
            currency: body.currency === "USD" ? "USD" : "ZAR",
            amountCents: Number(body.amountCents),
          },
          {
            rateMicro: fx.rateMicro,
            stepUpFresh: su.fresh,
            scam: scan ? { verdict: scan.verdict, score: scan.riskScore, domain: scan.domain } : null,
          },
        );
        if (out.kind === "step_up") {
          return NextResponse.json({ outcome: "step_up", reasons: out.reasons, totalZarCents: out.totalZarCents, scan });
        }
        await saveState(out.state);
        return NextResponse.json({ outcome: out.kind, entry: out.entry, scan, ...(await snapshot(out.state)) });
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
