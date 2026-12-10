// Money rule: amounts are ALWAYS integer cents. Format only at the UI edge.

// en-US grouping gives "1,250.00", the format the product spec asks for.
const zarFmt = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const usdFmt = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function assertCents(cents: number) {
  if (!Number.isSafeInteger(cents)) throw new Error(`Expected integer cents, got ${cents}`);
}

/** 125000 -> "R 1,250.00" */
export function centsToZar(cents: number): string {
  assertCents(cents);
  const sign = cents < 0 ? "-" : "";
  return `${sign}R ${zarFmt.format(Math.abs(cents) / 100)}`;
}

/** 1999 -> "$19.99" */
export function centsToUsd(cents: number): string {
  assertCents(cents);
  const sign = cents < 0 ? "-" : "";
  return `${sign}$${usdFmt.format(Math.abs(cents) / 100)}`;
}

/** "49.99" -> 4999. Rejects more than two decimals. */
export function parseToCents(input: string): number | null {
  const s = input.trim().replace(/[R$,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const [whole, frac = ""] = s.split(".");
  return Number(whole) * 100 + Number(frac.padEnd(2, "0"));
}
