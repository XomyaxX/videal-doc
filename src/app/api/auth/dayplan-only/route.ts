import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Internal: флаг prod.dayplan_only текущей сессии (отдел или null). Используется middleware для /prod и /api/prod. */
export async function GET() {
  const s = await getSession().catch(() => null);
  return NextResponse.json({ dept: s?.user.dayplanOnly || null }, { headers: { "Cache-Control": "no-store" } });
}
