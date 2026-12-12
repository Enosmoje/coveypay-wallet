import "server-only";
import { currentAccount, supabaseConfigured } from "@/lib/supabase/server";
import { isUnlocked } from "@/lib/security/session";

/**
 * Who may open /admin: a signed-in account whose email is in ADMIN_EMAILS
 * (comma-separated), with a fingerprint / face / eye check in the last 30 min.
 * Nobody is an admin when ADMIN_EMAILS is empty.
 *
 * ADMIN_DEMO=1 makes the demo user an admin, but only when no database is
 * configured (local testing); it can't switch on in production.
 */
export type AdminAccess = { ok: true; email: string } | { ok: false; reason: "signin" | "forbidden" | "verify" };

const admins = () =>
  (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

export async function adminAccess(): Promise<AdminAccess> {
  let email: string | null = null;
  if (!supabaseConfigured() && process.env.ADMIN_DEMO === "1") {
    email = "demo-admin@localhost";
  } else {
    const account = await currentAccount();
    if (!account) return { ok: false, reason: "signin" };
    const e = account.email?.toLowerCase() ?? "";
    if (!e || !admins().includes(e)) return { ok: false, reason: "forbidden" };
    email = e;
  }
  if (!(await isUnlocked())) return { ok: false, reason: "verify" };
  return { ok: true, email };
}

/** Is the signed-in account an admin? (No fingerprint check: only decides whether to show the inbox link.) */
export async function isAdminAccount(): Promise<boolean> {
  if (!supabaseConfigured()) return process.env.ADMIN_DEMO === "1";
  const account = await currentAccount();
  return !!account?.email && admins().includes(account.email.toLowerCase());
}
