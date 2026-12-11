"use client";

/**
 * Location for safety alerts. It is read only when the owner already allowed
 * location for CoveyPay (when turning the feature on), so it never pops up a
 * permission prompt that someone looking at the phone could notice.
 */
const GRANTED_KEY = "cp-loc-granted";

function rememberGranted(on: boolean) {
  try {
    if (on) localStorage.setItem(GRANTED_KEY, "1");
    else localStorage.removeItem(GRANTED_KEY);
  } catch {
    /* storage unavailable */
  }
}

function wasGranted(): boolean {
  try {
    return localStorage.getItem(GRANTED_KEY) === "1";
  } catch {
    return false;
  }
}

async function permissionState(): Promise<PermissionState | "unknown"> {
  try {
    if (!navigator.permissions?.query) return "unknown";
    const p = await navigator.permissions.query({ name: "geolocation" as PermissionName });
    return p.state;
  } catch {
    return "unknown";
  }
}

type Fix = { ok: true; value: string } | { ok: false; code: number };

function getFix(highAccuracy: boolean, timeout: number, maximumAge: number): Promise<Fix> {
  return new Promise((resolve) => {
    const guard = setTimeout(() => resolve({ ok: false, code: 3 }), timeout + 1000);
    try {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          clearTimeout(guard);
          resolve({
            ok: true,
            value: `${pos.coords.latitude.toFixed(5)},${pos.coords.longitude.toFixed(5)},${Math.round(pos.coords.accuracy)}`,
          });
        },
        (e) => {
          clearTimeout(guard);
          resolve({ ok: false, code: e?.code ?? 2 });
        },
        { enableHighAccuracy: highAccuracy, maximumAge, timeout },
      );
    } catch {
      clearTimeout(guard);
      resolve({ ok: false, code: 2 });
    }
  });
}

export async function silentLocation(): Promise<string | null> {
  try {
    if (!("geolocation" in navigator)) return null;
    const state = await permissionState();
    // Never trigger a visible prompt: read only when we know it's allowed.
    if (state === "denied" || state === "prompt") return null;
    if (state === "unknown" && !wasGranted()) return null;
    // Quick network/Wi-Fi fix first (works indoors), then GPS if that fails.
    const quick = await getFix(false, 2500, 120_000);
    if (quick.ok) return quick.value;
    const gps = await getFix(true, 3000, 60_000);
    return gps.ok ? gps.value : null;
  } catch {
    return null;
  }
}

export async function locationHeaders(): Promise<Record<string, string>> {
  const v = await silentLocation();
  return v ? { "x-cp-loc": v } : {};
}

export type LocationAsk =
  | { result: "ok" }
  /** Permission is fine, the phone just couldn't find a position right now. */
  | { result: "no-fix" }
  /** The site permission or the phone's own setting for the browser blocks it. */
  | { result: "denied"; siteAllowed: boolean }
  | { result: "unsupported" };

/** Asked once, on purpose, when the owner turns on emergency location. */
export async function askLocationPermission(): Promise<LocationAsk> {
  if (typeof window === "undefined" || !("geolocation" in navigator)) return { result: "unsupported" };
  if (!window.isSecureContext) return { result: "unsupported" };

  // Low accuracy first: quick, works indoors, and still shows the permission prompt.
  let fix = await getFix(false, 12_000, 300_000);
  if (!fix.ok && fix.code !== 1) fix = await getFix(true, 20_000, 0);

  if (fix.ok) {
    rememberGranted(true);
    return { result: "ok" };
  }
  if (fix.code === 1) {
    rememberGranted(false);
    // "granted" here while the browser still refuses = the phone's own setting blocks the browser.
    const state = await permissionState();
    return { result: "denied", siteAllowed: state === "granted" };
  }
  // Timeout or position unavailable: permission was given, so the opt-in can be saved.
  rememberGranted(true);
  return { result: "no-fix" };
}

export function forgetLocationPermission() {
  rememberGranted(false);
}

export function phoneKind(): "iphone" | "android" | "other" {
  if (typeof navigator === "undefined") return "other";
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "iphone";
  if (/Android/i.test(ua)) return "android";
  return "other";
}
