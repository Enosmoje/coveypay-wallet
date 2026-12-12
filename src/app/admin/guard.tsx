import "server-only";
import { notFound, redirect } from "next/navigation";
import { adminAccess } from "@/lib/admin/auth";
import { AdminGate } from "./AdminGate";

/**
 * Returns the admin's email, or a screen to show instead. People who aren't
 * admins get a plain 404, so the inbox isn't advertised.
 */
export async function guard(path: string): Promise<{ email: string } | { screen: React.ReactNode }> {
  const a = await adminAccess();
  if (a.ok) return { email: a.email };
  if (a.reason === "signin") redirect(`/login?next=${encodeURIComponent(path)}`);
  if (a.reason === "forbidden") notFound();
  return { screen: <AdminGate /> };
}
