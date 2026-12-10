import { NextResponse } from "next/server";
import { getUsdZar } from "@/lib/fx";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(await getUsdZar());
}
