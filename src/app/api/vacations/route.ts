import { NextRequest, NextResponse } from "next/server";
import { auditRequestIp } from "@/lib/audit";
import { getSession } from "@/lib/auth";
import { createVacation, listCandidates, listVacations } from "@/lib/vacation/service";
import { canManageVacations } from "@/lib/vacation/access";
import { vacationJson } from "./http";

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Нужно войти" }, { status: 401 });
  const year = Number(req.nextUrl.searchParams.get("candidates") || 0);
  if (year) {
    if (!canManageVacations(session.user)) return NextResponse.json({ error: "Список кандидатов доступен кадровику" }, { status: 403 });
    const people = await listCandidates(year);
    return NextResponse.json({ people });
  }
  return NextResponse.json({ schedules: await listVacations(session.user) });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Нужно войти" }, { status: 401 });
  try {
    const body = (await req.json()) as Parameters<typeof createVacation>[1];
    const view = await createVacation(session.user, body, auditRequestIp(req));
    return NextResponse.json(view);
  } catch (e) {
    return vacationJson(e);
  }
}
