import { NextRequest, NextResponse } from "next/server";
import { getSession, can } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { officeYmd, addYmd } from "@/lib/dates";
import { renderTimesheetPdf } from "@/lib/pdf/render";
import { buildTimesheet, fmtMinutes, isRestDay, LEAVE_LEGEND, NO_DEPT, parseMonth, slugify, weekdayShort } from "@/lib/timesheet-export";
import { mondayOfYmd } from "@/lib/duty";

export const dynamic = "force-dynamic";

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
  const { days, rows, usedLeaves } = await buildTimesheet(month, departmentId);
  if (!rows.length) {
    return new NextResponse("В выбранном отделе нет сотрудников из табеля", { status: 404 });
  }
  const inMonth = new Set(days);
  const weeks: { label: string; days: { key: string; label: string; rest: boolean }[] }[] = [];
  for (let mon = mondayOfYmd(days[0]); mon <= days[days.length - 1]; mon = addYmd(mon, 7)) {
    const wd: { key: string; label: string; rest: boolean }[] = [];
    for (let i = 0; i < 7; i++) {
      const d = addYmd(mon, i);
      if (!inMonth.has(d)) continue;
      wd.push({ key: d, label: `${weekdayShort(d)} ${d.slice(8)}.${d.slice(5, 7)}`, rest: isRestDay(d) });
    }
    weeks.push({ label: `${wd[0].label.slice(3)} – ${wd[wd.length - 1].label.slice(3)}`, days: wd });
  }
  const leg = LEAVE_LEGEND.map(([k, v]) => `${k} — ${v}`).join("; ");
  const legend =
    `Обозначения: ЧЧ:ММ–ЧЧ:ММ — приход–уход (Омск); «ЧЧ:ММ–» — нет отметки ухода, в итог не входит; ` +
    `«забыл» — уход проставлен по «забыл отметить», входит в итог; «нет» — рабочий день без отметки; «—» — выходной; ${leg}.` +
    (usedLeaves.length ? "" : "");
  const [yy, mm] = month.split("-");
  const buf = await renderTimesheetPdf({
    monthLabel: `${mm}.${yy}`,
    scope,
    weeks,
    rows: rows.map((r) => ({ name: r.name, dept: r.dept, cells: r.cells, total: fmtMinutes(r.minutes), daysFull: r.daysFull })),
    legend,
  });
  const name = `tabel-${month}${slug ? `-${slug}` : ""}.pdf`;
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
}
