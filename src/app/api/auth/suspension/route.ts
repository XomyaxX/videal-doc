import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Internal: is the current session user read-only suspended today (Omsk)? Used by middleware for mutating API. */
export async function GET() {
  const s = await getSession().catch(() => null);
  const susp = s?.user.suspension || null;
  return NextResponse.json(
    { readOnly: Boolean(susp?.readOnly), toYmd: susp?.toYmd || null },
    { headers: { "Cache-Control": "no-store" } },
  );
}
