import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { userCan } from "@/lib/types";
import { readPublicUrl } from "@/lib/public-url";

/** Волна A: адрес здесь больше не отдаётся — только признак «туннель поднят». Сам URL: /api/admin/settings/tunnel-url (superadmin). */
export async function GET() {
  const headers = { "Cache-Control": "no-store, private" };
  const session = await getSession();
  if (!session || !userCan(session.user, "admin.settings")) {
    return NextResponse.json({ error: "Нет права" }, { status: 403, headers });
  }
  const url = await readPublicUrl();
  return NextResponse.json({ ready: Boolean(url) }, { headers });
}
