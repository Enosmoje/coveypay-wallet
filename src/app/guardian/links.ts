"use client";

// The contact's phone remembers its private safety links, so a notification
// can open the right page without putting the secret in the notification.
const KEY = "cp_guardian_links";

export function savedGuardianLinks(): { token: string; owner: string }[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x?.token === "string") : [];
  } catch {
    return [];
  }
}

export function rememberGuardianLink(token: string, owner: string) {
  try {
    const l = savedGuardianLinks().filter((x) => x.token !== token);
    l.unshift({ token, owner });
    localStorage.setItem(KEY, JSON.stringify(l.slice(0, 5)));
  } catch {}
}

export function forgetGuardianLink(token: string) {
  try {
    localStorage.setItem(KEY, JSON.stringify(savedGuardianLinks().filter((x) => x.token !== token)));
  } catch {}
}
