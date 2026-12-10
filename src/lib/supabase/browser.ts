"use client";

import { createBrowserClient } from "@supabase/ssr";

/** Browser Supabase client for sign-in / sign-up only. Wallet data never goes through it. */
export function browserClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  return createBrowserClient(url, key);
}
