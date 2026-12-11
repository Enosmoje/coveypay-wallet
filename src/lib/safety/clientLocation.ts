"use client";

/**
 * Location for safety alerts. It is read only when the owner already allowed
 * location for CoveyPay (when turning the feature on), so it never pops up a
 * permission prompt that someone looking at the phone could notice.
 */
export async function silentLocation(): Promise<string | null> {
  try {
    if (!("geolocation" in navigator) || !navigator.permissions) return null;
    const p = await navigator.permissions.query({ name: "geolocation" as PermissionName });
    if (p.state !== "granted") return null;
    return await new Promise<string | null>((resolve) => {
      const t = setTimeout(() => resolve(null), 3500);
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          clearTimeout(t);
          resolve(`${pos.coords.latitude.toFixed(5)},${pos.coords.longitude.toFixed(5)},${Math.round(pos.coords.accuracy)}`);
        },
        () => {
          clearTimeout(t);
          resolve(null);
        },
        { enableHighAccuracy: true, maximumAge: 60_000, timeout: 3000 },
      );
    });
  } catch {
    return null;
  }
}

export async function locationHeaders(): Promise<Record<string, string>> {
  const v = await silentLocation();
  return v ? { "x-cp-loc": v } : {};
}

/** Asked once, on purpose, when the owner turns on emergency location. */
export function askLocationPermission(): Promise<boolean> {
  return new Promise((resolve) => {
    if (!("geolocation" in navigator)) return resolve(false);
    navigator.geolocation.getCurrentPosition(
      () => resolve(true),
      () => resolve(false),
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  });
}
