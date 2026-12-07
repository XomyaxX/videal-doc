import { NextRequest, NextResponse } from "next/server";
import { auditRequestIp } from "@/lib/audit";
import { getSession } from "@/lib/auth";
import { deleteVacation, getVacation, updateVacation } from "@/lib/vacation/service";
import { vacationJson } from "../http";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, ctx: Ctx) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Нужно войти" }, { status: 401 });
  try {
    const { id } = await ctx.params;
    return NextResponse.json(await getVacation(session.user, id));
  } catch (e) {
    return vacationJson(e);
  }
}

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Нужно войти" }, { status: 401 });
  try {
    const { id } = await ctx.params;
    const body = (await req.json()) as Parameters<typeof updateVacation>[2];
    return NextResponse.json(await updateVacation(session.user, id, body, auditRequestIp(req)));
  } catch (e) {
    return vacationJson(e);
  }
}

/** Мягкое удаление графика (кадровик/админ). Утверждённый — только с { confirmTitle: точное название }. */
export async function DELETE(req: NextRequest, ctx: Ctx) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Нужно войти" }, { status: 401 });
  try {
    const { id } = await ctx.params;
    const body = (await req.json().catch(() => ({}))) as { confirmTitle?: string };
    return NextResponse.json(await deleteVacation(session.user, id, body || {}, auditRequestIp(req)));
  } catch (e) {
    return vacationJson(e);
  }
}
