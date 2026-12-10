"use client";

// Remembers this device's push endpoint so the server can skip notifying the
// device that's already showing the same thing on screen.
const KEY = "cp_push_endpoint";

export function getPushEndpoint(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function setPushEndpoint(ep: string | null) {
  try {
    if (ep) localStorage.setItem(KEY, ep);
    else localStorage.removeItem(KEY);
  } catch {}
}

export const pushHeaders = (): Record<string, string> => {
  const ep = getPushEndpoint();
  return ep ? { "x-push-endpoint": ep } : {};
};
