import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { officeYmd } from "@/lib/dates";
import { prisma } from "@/lib/prisma";
import { renderVacationNotice123Pdf } from "@/lib/pdf/render";
import { canManageVacations } from "@/lib/vacation/access";
import { canExportNotice123, notice123Doc } from "@/lib/vacation/notice-123";
import { notice123Docx } from "@/lib/vacation/notice-123-docx";
import { contentDisposition } from "@/lib/http/content-disposition";
import { isActiveMember } from "@/lib/vacation/notify-mail";
import { getVacation } from "@/lib/vacation/service";
import { vacationJson } from "../../../http";

type Ctx = { params: Promise<{ id: string; periodId: string }> };

export async function GET(req: NextRequest, ctx: Ctx) {
  const session = await getSession();
  if (!session) return new NextResponse("Нужно войти", { status: 401 });
  if (!canManageVacations(session.user)) {
    return NextResponse.json({ error: "Уведомление по ст. 123 доступно кадровику или администратору" }, { status: 403 });
  }
  try {
    const { id, periodId } = await ctx.params;
    const view = await getVacation(session.user, id);
    const gate = canExportNotice123({ canManage: true, status: view.status });
    if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });
    const period = view.periods.find((p) => p.id === periodId);
    const person = period ? view.people.find((p) => p.userId === period.userId) : null;
    if (!period || !person) return NextResponse.json({ error: "Часть отпуска не найдена" }, { status: 404 });
    if (!isActiveMember({ status: person.status || "active", deletedAt: person.deletedAt || null })) {
      return NextResponse.json({ error: "Сотрудник уволен, уведомление не формируется" }, { status: 409 });
    }
    const org = await prisma.organization.findFirst({ select: { shortName: true, name: true } });
    const doc = notice123Doc({
      orgName: org?.shortName || org?.name || "ООО «Видеаль Медиа»",
      year: view.year,
      issuedYmd: officeYmd(),
      scheduleTitle: view.title,
      person: { name: person.name, position: person.position },
      period: { id: period.id, startYmd: period.startYmd, endYmd: period.endYmd },
      holidays: view.holidays,
    });
    const format = (req.nextUrl.searchParams.get("format") || "pdf").toLowerCase();
    if (format === "docx") {
      const buf = await notice123Docx(doc);
      return new NextResponse(new Uint8Array(buf), {
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          "Content-Disposition": contentDisposition(`vacation-notice-${doc.docNumber}.docx`),
        },
      });
    }
    const buf = await renderVacationNotice123Pdf(doc);
    const inline = req.nextUrl.searchParams.get("inline") === "1";
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": contentDisposition(`vacation-notice-${doc.docNumber}.pdf`, inline ? "inline" : "attachment"),
      },
    });
  } catch (e) {
    return vacationJson(e);
  }
}
