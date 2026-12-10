// Business limits and pure money maths, shared by server and browser.
// Integer cents only. BigInt for the multiplications so nothing rounds by accident.

export const FX_FEE_BPS = 200; // 2.00%
/** SARB single discretionary allowance: R2 million per adult per calendar year (since April 2026). */
export const SARB_SDA_YEAR_CENTS = 2_000_000_00;
/** Payments at or above this need a fresh fingerprint / face check. */
export const STEP_UP_ZAR_CENTS = 2_000_00;
export const TOPUP_MIN_CENTS = 10_00;
/** Largest single top-up: R2 million (matches the SARB annual allowance). */
export const TOPUP_MAX_CENTS = 2_000_000_00;
export const SINGLE_USE_MAX_CENTS = 20_000_00;
export const STANDARD_LIMIT_MAX_CENTS = 100_000_00;
export const MAX_ACTIVE_CARDS = 6;

const roundDiv = (n: bigint, d: bigint) => (n * 2n + d) / (2n * d); // half-up for positive n

/** ZAR per USD (e.g. 18.74) -> integer micro-rate 18_740_000. Input is parsed as a string. */
export function rateToMicro(rate: number | string): number {
  const s = typeof rate === "number" ? rate.toFixed(6) : rate;
  const [w, f = ""] = s.split(".");
  return Number(w) * 1_000_000 + Number((f + "000000").slice(0, 6));
}

export function microToRateString(micro: number, dp = 4): string {
  const whole = Math.floor(micro / 1_000_000);
  const frac = String(micro % 1_000_000).padStart(6, "0").slice(0, dp);
  return `${whole}.${frac}`;
}

export type ZarQuote = { baseZarCents: number; feeZarCents: number; totalZarCents: number };

/** Converts a USD amount to ZAR at the given rate and adds the FX fee. */
export function quoteUsd(usdCents: number, rateMicro: number): ZarQuote {
  const base = roundDiv(BigInt(usdCents) * BigInt(rateMicro), 1_000_000n);
  const fee = roundDiv(base * BigInt(FX_FEE_BPS), 10_000n);
  return { baseZarCents: Number(base), feeZarCents: Number(fee), totalZarCents: Number(base + fee) };
}

export const dayKey = (t = Date.now()) => new Date(t + 2 * 3600_000).toISOString().slice(0, 10); // SAST
export const monthKey = (t = Date.now()) => dayKey(t).slice(0, 7);
export const yearKey = (t = Date.now()) => dayKey(t).slice(0, 4);
