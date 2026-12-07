import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { contentDisposition } from "@/lib/http/content-disposition";
import { vacationPdf } from "@/lib/vacation/pdf";
import { getVacation } from "@/lib/vacation/service";
import { vacationJson } from "../../http";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, ctx: Ctx) {
  const session = await getSession();
  if (!session) return new NextResponse("Нужно войти", { status: 401 });
  try {
    const { id } = await ctx.params;
    const view = await getVacation(session.user, id);
    const org = await prisma.organization.findFirst({ select: { shortName: true, name: true } });
    const buf = await vacationPdf(view, org?.shortName || org?.name || "ООО «Видеаль Медиа»");
    const inline = req.nextUrl.searchParams.get("inline") === "1";
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": contentDisposition(`vacation-${view.year}.pdf`, inline ? "inline" : "attachment"),
      },
    });
  } catch (e) {
    return vacationJson(e);
  }
}
