export type GeoPoint = { lat: number; lng: number; accuracyM: number | null };

/** The phone sends its location (only if the owner allowed it in advance) as "lat,lng,accuracy". */
export const LOCATION_HEADER = "x-cp-loc";

export function parseLocation(v: string | null | undefined): GeoPoint | null {
  if (!v) return null;
  const [a, b, c] = v.split(",").map(Number);
  if (!Number.isFinite(a) || !Number.isFinite(b) || Math.abs(a) > 90 || Math.abs(b) > 180) return null;
  return { lat: Math.round(a * 1e5) / 1e5, lng: Math.round(b * 1e5) / 1e5, accuracyM: Number.isFinite(c) ? Math.round(Math.min(c, 100_000)) : null };
}

export const mapLink = (p: GeoPoint) => `https://www.google.com/maps?q=${p.lat},${p.lng}`;
