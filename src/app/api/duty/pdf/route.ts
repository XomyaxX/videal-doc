import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { DUTY, addDaysYmd, dutyForWeek, fmtWeek, mondayOfYmd, officeStaff, upcomingCleanDays, upcomingWorkdays, weekdayIso } from "@/lib/duty";
import { officeYmd } from "@/lib/dates";
import { prisma } from "@/lib/prisma";
import { deptCompare, monthDays, NO_DEPT, parseMonth } from "@/lib/timesheet-export";
import { renderDutyPdf, renderJournalPdf } from "@/lib/pdf/render";

const DAY_SHORT = ["", "Пн", "Вт", "Ср", "Чт", "Пт"];

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return new NextResponse("Нужно войти", { status: 401 });
  if (session.user.roleCode === "remote") return new NextResponse("Нет права", { status: 403 });
  const kind = req.nextUrl.searchParams.get("kind") || "trash";
  const now = officeYmd();
  if (kind === "journal" && (req.nextUrl.searchParams.get("month") || req.nextUrl.searchParams.has("departmentId"))) {
    const month = parseMonth(req.nextUrl.searchParams.get("month")) || now.slice(0, 7);
    const dep = (req.nextUrl.searchParams.get("departmentId") || "").trim();
    let scope = "все отделы";
    if (dep === "none") scope = NO_DEPT;
    else if (dep) {
      const d = await prisma.department.findFirst({ where: { id: dep, deletedAt: null } });
      if (!d) return new NextResponse("Отдел не найден", { status: 404 });
      scope = `отдел: ${d.name}`;
    }
    const mdays = monthDays(month);
    const staff = (await officeStaff({ from: mdays[0], to: mdays[mdays.length - 1] }))
      .filter((p) => (dep === "none" ? !p.departmentName : dep ? p.departmentId === dep : true))
      .map((p) => ({ ...p, dept: p.departmentName || NO_DEPT }))
      .sort(deptCompare);
    if (!staff.length) return new NextResponse("В выбранном отделе нет сотрудников для журнала", { status: 404 });
    const pages: { weekLabel: string; days: { key: string; label: string }[] }[] = [];
    for (let mon = mondayOfYmd(mdays[0]); mon <= mdays[mdays.length - 1]; mon = addDaysYmd(mon, 7)) {
      pages.push({
        weekLabel: fmtWeek(mon),
        days: [0, 1, 2, 3, 4].map((i) => {
          const ymd = addDaysYmd(mon, i);
          const [, m, d] = ymd.split("-");
          return { key: ymd, label: `${DAY_SHORT[weekdayIso(ymd)]} ${Number(d)}.${m}` };
        }),
      });
    }
    const buf = await renderJournalPdf({
      weekLabel: pages[0].weekLabel,
      days: pages[0].days,
      pages,
      scope,
      names: staff.map((p) => (dep ? p.name : `${p.name} · ${p.dept}`)),
    });
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="zhurnal-${month}.pdf"`,
      },
    });
  }
  if (kind === "journal") {
    const raw = req.nextUrl.searchParams.get("week") || now;
    const mon = mondayOfYmd(/^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : now);
    const staff = await officeStaff({ from: mon, to: addDaysYmd(mon, 4) });
    const days = [0, 1, 2, 3, 4].map((i) => {
      const ymd = addDaysYmd(mon, i);
      const [y, m, d] = ymd.split("-");
      return { key: ymd, label: `${DAY_SHORT[weekdayIso(ymd)]} ${Number(d)}.${m}` };
    });
    const buf = await renderJournalPdf({
      weekLabel: fmtWeek(mon),
      days,
      names: staff.map((p) => p.name),
    });
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="zhurnal-prihoda.pdf"`,
      },
    });
  }
  const spec = kind === "clean" ? DUTY.clean : DUTY.trash;
  const cur = await dutyForWeek(now);
  const roster = kind === "clean" ? cur.women : cur.men;
  const rows =
    kind === "clean"
      ? upcomingCleanDays(roster, now, 16, cur.overrides, cur.epochs?.clean).map((d, i) => ({
          n: i + 1,
          period: d.label,
          name: d.people.map((p) => p.name).join(" · ") || "—",
          names: d.people.map((p) => p.name),
        }))
      : upcomingWorkdays(roster, now, 20, cur.overrides, cur.epochs?.trash).map((d, i) => ({
          n: i + 1,
          period: d.label,
          name: d.person?.name || "—",
        }));
  const buf = await renderDutyPdf({
    title: spec.title,
    periodTitle: "Дата",
    nameTitle: kind === "clean" ? "Дежурные" : "Дежурный",
    hint:
      kind === "clean"
        ? "ООО «Видеаль Медиа» · женский состав, без руководства, АХО и кадров · вторник и пятница · двое · состав из карточек сотрудников"
        : "ООО «Видеаль Медиа» · мужской состав, без руководства, АХО и кадров · один рабочий день — один человек · пн–пт · состав из карточек сотрудников",
    rows,
  });
  const name = kind === "clean" ? "grafik-uborka.pdf" : "grafik-musor.pdf";
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${name}"`,
    },
  });
}
