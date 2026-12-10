import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Supabase is optional. With these env vars set, signed-in users get a real
 * account stored in Postgres; without them (or when signed out) the app runs
 * in cookie-based demo mode.
 *   NEXT_PUBLIC_SUPABASE_URL        project URL
 *   NEXT_PUBLIC_SUPABASE_ANON_KEY   publishable / anon key (safe in the browser)
 *   SUPABASE_SERVICE_ROLE_KEY       secret key, server only (never NEXT_PUBLIC_)
 */
const url = () => process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
const anon = () => process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
const service = () => process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

export const supabaseAuthConfigured = () => !!(url() && anon());
export const supabaseConfigured = () => !!(url() && anon() && service());

/** Reads/refreshes the user's login session from cookies. */
export async function authClient() {
  const jar = await cookies();
  return createServerClient(url()!, anon()!, {
    cookies: {
      getAll: () => jar.getAll(),
      setAll: (list) => {
        try {
          list.forEach(({ name, value, options }) => jar.set(name, value, options));
        } catch {
          // Called from a Server Component: the middleware refreshes cookies instead.
        }
      },
    },
  });
}

let admin: SupabaseClient | null = null;
/** Full-access client for the server only. All wallet writes go through here. */
export function adminClient(): SupabaseClient {
  admin ??= createClient(url()!, service()!, { auth: { persistSession: false, autoRefreshToken: false } });
  return admin;
}

export type Account = { id: string; email: string | null; name: string };

/** The signed-in Supabase user, or null (demo mode). Cached per request. */
export const currentAccount = cache(async (): Promise<Account | null> => {
  if (!supabaseConfigured()) return null;
  try {
    const sb = await authClient();
    const { data } = await sb.auth.getUser();
    const u = data.user;
    if (!u) return null;
    const name = (u.user_metadata?.full_name as string | undefined)?.trim() || u.email?.split("@")[0] || "CoveyPay user";
    return { id: u.id, email: u.email ?? null, name };
  } catch {
    return null;
  }
});
