import { NextResponse } from "next/server";
import { isAdminAccount } from "@/lib/admin/auth";
import { unreadCount } from "@/lib/contact/admin";

/** Tells the app whether to show the Admin inbox link. Non-admins learn nothing else. */
export const runtime = "nodejs";

export async function GET() {
  const headers = { "Cache-Control": "no-store" };
  if (!(await isAdminAccount())) return NextResponse.json({ admin: false }, { headers });
  return NextResponse.json({ admin: true, unread: await unreadCount().catch(() => 0) }, { headers });
}
