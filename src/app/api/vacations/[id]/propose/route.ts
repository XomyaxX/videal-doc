import { NextRequest, NextResponse } from "next/server";
import { auditRequestIp } from "@/lib/audit";
import { getSession } from "@/lib/auth";
import { proposeVacation } from "@/lib/vacation/service";
import { vacationJson } from "../../http";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, ctx: Ctx) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Нужно войти" }, { status: 401 });
  try {
    const { id } = await ctx.params;
    const result = await proposeVacation(session.user, id, auditRequestIp(req));
    return NextResponse.json({ periods: result.view.periods, notes: result.notes });
  } catch (e) {
    return vacationJson(e);
  }
}
