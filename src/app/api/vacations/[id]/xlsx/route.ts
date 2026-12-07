import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getVacation } from "@/lib/vacation/service";
import { vacationWorkbook } from "@/lib/vacation/xlsx";
import { contentDisposition } from "@/lib/http/content-disposition";
import { canManageVacations } from "@/lib/vacation/access";
import { vacationJson } from "../../http";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, ctx: Ctx) {
  const session = await getSession();
  if (!session) return new NextResponse("Нужно войти", { status: 401 });
  if (!canManageVacations(session.user)) return NextResponse.json({ error: "Выгрузка Т-7 доступна кадровику" }, { status: 403 });
  try {
    const { id } = await ctx.params;
    const view = await getVacation(session.user, id);
    const org = await prisma.organization.findFirst({ select: { shortName: true, name: true } });
    const buf = await vacationWorkbook(view, org?.shortName || org?.name || "ООО «Видеаль Медиа»");
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": contentDisposition(`vacation-${view.year}.xlsx`),
      },
    });
  } catch (e) {
    return vacationJson(e);
  }
}
