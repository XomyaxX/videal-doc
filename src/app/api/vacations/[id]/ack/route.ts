import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { officeYmd } from "@/lib/dates";
import { prisma } from "@/lib/prisma";
import { renderVacationAckPdf } from "@/lib/pdf/render";
import { buildAckSheet, canExportAck } from "@/lib/vacation/ack-data";
import { ackDocx } from "@/lib/vacation/ack-docx";
import { contentDisposition } from "@/lib/http/content-disposition";
import { canManageVacations } from "@/lib/vacation/access";
import { getVacation } from "@/lib/vacation/service";
import { vacationJson } from "../../http";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, ctx: Ctx) {
  const session = await getSession();
  if (!session) return new NextResponse("Нужно войти", { status: 401 });
  if (!canManageVacations(session.user)) {
    return NextResponse.json({ error: "Лист ознакомления доступен кадровику или администратору" }, { status: 403 });
  }
  try {
    const { id } = await ctx.params;
    const view = await getVacation(session.user, id);
    const gate = canExportAck({ canManage: true, status: view.status });
    if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });
    const org = await prisma.organization.findFirst({ select: { shortName: true, name: true } });
    const sheet = buildAckSheet({
      year: view.year,
      title: view.title,
      orgName: org?.shortName || org?.name || "ООО «Видеаль Медиа»",
      approvedYmd: view.approvedAt ? officeYmd(new Date(view.approvedAt)) : null,
      people: view.people,
      periods: view.periods,
      holidays: view.holidays,
    });
    const format = (req.nextUrl.searchParams.get("format") || "pdf").toLowerCase();
    if (format === "docx") {
      const buf = await ackDocx(sheet);
      return new NextResponse(new Uint8Array(buf), {
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          "Content-Disposition": contentDisposition(`vacation-ack-${sheet.docNumber}.docx`),
        },
      });
    }
    const buf = await renderVacationAckPdf(sheet);
    const inline = req.nextUrl.searchParams.get("inline") === "1";
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": contentDisposition(`vacation-ack-${sheet.docNumber}.pdf`, inline ? "inline" : "attachment"),
      },
    });
  } catch (e) {
    return vacationJson(e);
  }
}
