import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { supportBadge, supportEnabled } from "@/lib/support";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!supportEnabled()) return NextResponse.json({ count: 0 });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Нужно войти" }, { status: 401 });
  return NextResponse.json({ count: await supportBadge(session.user) }, { headers: { "Cache-Control": "no-store" } });
}
