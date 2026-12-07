import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { officeYmd } from "@/lib/dates";
import { canManageVacations } from "@/lib/vacation/access";
import { canExportNotice123, upcomingNotices } from "@/lib/vacation/notice-123";
import { getVacation } from "@/lib/vacation/service";
import { vacationJson } from "../../http";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, ctx: Ctx) {
  const session = await getSession();
  if (!session) return new NextResponse("Нужно войти", { status: 401 });
  if (!canManageVacations(session.user)) {
    return NextResponse.json({ error: "Список уведомлений доступен кадровику или администратору" }, { status: 403 });
  }
  try {
    const { id } = await ctx.params;
    const view = await getVacation(session.user, id);
    const gate = canExportNotice123({ canManage: true, status: view.status });
    if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });
    const items = upcomingNotices({
      todayYmd: officeYmd(),
      people: view.people,
      periods: view.periods,
      holidays: view.holidays,
    });
    return NextResponse.json({ items });
  } catch (e) {
    return vacationJson(e);
  }
}
