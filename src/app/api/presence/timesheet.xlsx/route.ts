import { NextRequest, NextResponse } from "next/server";
import { getSession, can } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { officeYmd } from "@/lib/dates";
import { buildTimesheet, NO_DEPT, parseMonth, slugify } from "@/lib/timesheet-export";
import { renderTimesheetXlsx } from "@/lib/pdf/timesheet-xlsx";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return new NextResponse("Нужно войти", { status: 401 });
  if (session.user.roleCode === "remote" || !can(session.user, "presence.review")) {
    return new NextResponse("Нет права", { status: 403 });
  }
  const sp = req.nextUrl.searchParams;
  const month = parseMonth(sp.get("month")) || officeYmd().slice(0, 7);
  const departmentId = (sp.get("departmentId") || "").trim();
  let scope = "все отделы";
  let slug = "";
  if (departmentId === "none") {
    scope = NO_DEPT;
    slug = "bez-otdela";
  } else if (departmentId) {
    const dep = await prisma.department.findFirst({ where: { id: departmentId, deletedAt: null } });
    if (!dep) return new NextResponse("Отдел не найден", { status: 404 });
    scope = `отдел: ${dep.name}`;
    slug = slugify(dep.name) || dep.id;
  }
  const { days, rows } = await buildTimesheet(month, departmentId);
  if (!rows.length) {
    return new NextResponse("В выбранном отделе нет сотрудников из табеля", { status: 404 });
  }
  const buf = await renderTimesheetXlsx({ month, scope, days, rows });
  const name = `tabel-${month}${slug ? `-${slug}` : ""}.xlsx`;
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
}
