import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { readPublicUrl } from "@/lib/public-url";
import { audit, auditRequestIp } from "@/lib/audit";

export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "no-store, private", "X-Robots-Tag": "noindex, nofollow" };

/** Реальный адрес туннеля — только superadmin, каждое раскрытие пишется в журнал. */
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session || session.user.roleCode !== "superadmin") {
    return NextResponse.json({ error: "Нет права" }, { status: 403, headers: NO_STORE });
  }
  const url = await readPublicUrl();
  try {
    await audit({
      userId: session.user.id,
      action: "tunnel_url.reveal",
      entity: "settings",
      entityId: "tunnel-url",
      details: url ? "revealed" : "empty",
      ip: auditRequestIp(req),
    });
  } catch {
    /* журнал не должен ломать ответ */
  }
  return NextResponse.json({ url }, { headers: NO_STORE });
}
