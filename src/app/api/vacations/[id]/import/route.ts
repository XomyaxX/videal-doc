import { NextRequest, NextResponse } from "next/server";
import { auditRequestIp } from "@/lib/audit";
import { getSession } from "@/lib/auth";
import { commitImport, getVacation, previewImport, previewRows } from "@/lib/vacation/service";
import { parseScheduleText } from "@/lib/vacation/parse";
import { textFromXlsx } from "@/lib/vacation/xlsx";
import { vacationJson } from "../../http";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, ctx: Ctx) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Нужно войти" }, { status: 401 });
  try {
    const { id } = await ctx.params;
    const type = req.headers.get("content-type") || "";
    if (type.includes("multipart/form-data")) {
      const form = await req.formData();
      const file = form.get("file");
      if (!(file instanceof File)) return NextResponse.json({ error: "Нужен файл" }, { status: 400 });
      const buf = Buffer.from(await file.arrayBuffer());
      const text = file.name.toLowerCase().endsWith(".xlsx") ? await textFromXlsx(buf) : buf.toString("utf8");
      const preview = await previewImport(session.user, id, text);
      return NextResponse.json(preview);
    }
    const body = (await req.json()) as {
      text?: string;
      commit?: boolean;
      allowInvalid?: boolean;
      rows?: { userId?: string; periods?: { startYmd: string; endYmd: string }[]; skip?: boolean }[];
    };
    if (body.commit) {
      const saved = await commitImport(session.user, id, body, auditRequestIp(req));
      return NextResponse.json({ periods: saved.view.periods, rejected: saved.rejected });
    }
    if (body.text) return NextResponse.json(await previewImport(session.user, id, body.text));
    const view = await getVacation(session.user, id);
    return NextResponse.json({ rows: previewRows(view, parseScheduleText("", view.year)) });
  } catch (e) {
    return vacationJson(e);
  }
}
