// Reference lists for Scam Shield. Extend freely.

/** Two-level public suffixes we care about (so "shop.co.za" -> registrable "shop.co.za"). */
const MULTI_SUFFIXES = new Set([
  "co.za", "org.za", "net.za", "gov.za", "ac.za", "web.za",
  "co.uk", "org.uk", "com.au", "co.nz", "com.br", "co.ke", "com.ng", "co.zw", "co.bw", "com.na",
]);

export function registrableDomain(host: string): string {
  const parts = host.toLowerCase().replace(/\.$/, "").split(".");
  if (parts.length <= 2) return parts.join(".");
  const last2 = parts.slice(-2).join(".");
  return MULTI_SUFFIXES.has(last2) ? parts.slice(-3).join(".") : last2;
}

/** Well-known legitimate stores (registrable domains). */
export const TRUSTED = new Set([
  // South Africa
  "takealot.com", "makro.co.za", "game.co.za", "checkers.co.za", "woolworths.co.za", "pnp.co.za",
  "superbalist.com", "bash.com", "mrp.com", "incredible.co.za", "istore.co.za", "dischem.co.za",
  "clicks.co.za", "builders.co.za", "loot.co.za", "bidorbuy.co.za", "bobshop.co.za", "yuppiechef.com",
  "hificorp.co.za", "zando.co.za", "netflorist.co.za", "sportsmanswarehouse.co.za", "totalsports.co.za",
  "vodacom.co.za", "mtn.co.za", "showmax.com", "computicket.com", "mrdfood.com", "sixty60.co.za",
  // International
  "amazon.com", "amazon.co.za", "ebay.com", "apple.com", "nike.com", "adidas.com", "adidas.co.za",
  "shein.com", "temu.com", "aliexpress.com", "etsy.com", "steampowered.com", "netflix.com", "spotify.com",
  "samsung.com", "microsoft.com", "google.com", "playstation.com", "xbox.com", "booking.com", "airbnb.com",
  "uber.com", "bolt.eu", "zara.com", "hm.com", "asos.com", "bestbuy.com", "walmart.com", "ikea.com",
]);

/** Brand keyword -> its official registrable domains. Used for look-alike detection. */
export const BRANDS: Record<string, string[]> = {
  takealot: ["takealot.com"],
  woolworths: ["woolworths.co.za"],
  checkers: ["checkers.co.za", "sixty60.co.za"],
  makro: ["makro.co.za"],
  superbalist: ["superbalist.com"],
  dischem: ["dischem.co.za"],
  clicks: ["clicks.co.za"],
  capitec: ["capitecbank.co.za"],
  fnb: ["fnb.co.za"],
  absa: ["absa.co.za"],
  nedbank: ["nedbank.co.za"],
  standardbank: ["standardbank.co.za"],
  vodacom: ["vodacom.co.za"],
  amazon: ["amazon.com", "amazon.co.za"],
  apple: ["apple.com"],
  iphone: ["apple.com"],
  nike: ["nike.com"],
  adidas: ["adidas.com", "adidas.co.za"],
  samsung: ["samsung.com"],
  shein: ["shein.com"],
  netflix: ["netflix.com"],
  paypal: ["paypal.com"],
  rayban: ["ray-ban.com"],
  jordan: ["nike.com"],
  lego: ["lego.com"],
  playstation: ["playstation.com"],
  louisvuitton: ["louisvuitton.com"],
  gucci: ["gucci.com"],
};

/** TLDs disproportionately used by throwaway scam stores (not proof on their own). */
export const RISKY_TLDS = new Set([
  "shop", "store", "online", "top", "xyz", "click", "buzz", "icu", "cyou", "sbs", "cfd", "monster",
  "rest", "bond", "lol", "quest", "vip", "live", "fun", "site", "website", "today", "best", "sale",
]);

export const BAIT_WORDS = ["sale", "outlet", "factory", "clearance", "discount", "cheap", "deals", "official", "promo", "warehouse", "liquidation", "blackfriday"];

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}
