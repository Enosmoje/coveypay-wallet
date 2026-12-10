import "server-only";
import type { FxQuote } from "@/lib/wallet/types";
import { microToRateString, rateToMicro } from "@/lib/wallet/rules";

/**
 * Live USD -> ZAR rate.
 *  1. EXCHANGERATE_API_KEY set  -> v6.exchangerate-api.com (free tier, 1,500 req/month)
 *  2. otherwise                 -> open.er-api.com (free, no key, daily rates)
 *  3. both unreachable          -> FX_FALLBACK_USD_ZAR or 18.50, labelled "fallback"
 * Cached in memory for an hour, plus Next's fetch cache.
 */

const TTL_MS = 60 * 60 * 1000;
let cache: FxQuote | null = null;

async function fetchRate(): Promise<number> {
  const key = process.env.EXCHANGERATE_API_KEY;
  const url = key
    ? `https://v6.exchangerate-api.com/v6/${encodeURIComponent(key)}/latest/USD`
    : "https://open.er-api.com/v6/latest/USD";
  const res = await fetch(url, { next: { revalidate: 3600 }, signal: AbortSignal.timeout(4000) });
  if (!res.ok) throw new Error(`FX HTTP ${res.status}`);
  const data = await res.json();
  const zar = (data.conversion_rates ?? data.rates)?.ZAR;
  if (data.result !== "success" || typeof zar !== "number" || zar < 5 || zar > 100) {
    throw new Error("FX response missing a sane ZAR rate");
  }
  return zar;
}

export async function getUsdZar(): Promise<FxQuote> {
  if (cache && Date.now() - cache.updatedAt < TTL_MS) return { ...cache, source: "cached" };
  try {
    const rateMicro = rateToMicro((await fetchRate()).toFixed(6));
    cache = { rateMicro, rate: microToRateString(rateMicro), source: "live", updatedAt: Date.now() };
    return cache;
  } catch (e) {
    console.warn("[fx] using fallback rate:", (e as Error).message);
    if (cache) return { ...cache, source: "cached" };
    const rateMicro = rateToMicro(process.env.FX_FALLBACK_USD_ZAR || "18.50");
    return { rateMicro, rate: microToRateString(rateMicro), source: "fallback", updatedAt: Date.now() };
  }
}
