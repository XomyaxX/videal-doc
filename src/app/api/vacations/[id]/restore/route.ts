import { NextRequest, NextResponse } from "next/server";
import { auditRequestIp } from "@/lib/audit";
import { getSession } from "@/lib/auth";
import { restoreVacation } from "@/lib/vacation/service";
import { vacationJson } from "../../http";

type Ctx = { params: Promise<{ id: string }> };

/** Восстановить мягко удалённый график (кадровик/админ). */
export async function POST(req: NextRequest, ctx: Ctx) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Нужно войти" }, { status: 401 });
  try {
    const { id } = await ctx.params;
    const view = await restoreVacation(session.user, id, auditRequestIp(req));
    return NextResponse.json({ ok: true, id: view.id });
  } catch (e) {
    return vacationJson(e);
  }
}
