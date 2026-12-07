import { NextRequest, NextResponse } from "next/server";
import { auditRequestIp } from "@/lib/audit";
import { getSession } from "@/lib/auth";
import { commitImport, getVacation, previewImport, previewRows } from "@/lib/vacation/service";
import { parseScheduleText } from "@/lib/vacation/parse";
import { textFromXlsx } from "@/lib/vacation/xlsx";
import { checkContentLength, checkTextRows, checkXlsxZip, TEXT_MIME, XLSX_MIME } from "@/lib/vacation/import-limits";
import { vacationJson } from "../../http";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, ctx: Ctx) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Нужно войти" }, { status: 401 });
  try {
    const { id } = await ctx.params;
    const size = checkContentLength(req.headers.get("content-length"));
    if (!size.ok) return NextResponse.json({ error: size.error }, { status: size.status });
    const type = req.headers.get("content-type") || "";
    if (type.includes("multipart/form-data")) {
      const form = await req.formData();
      const file = form.get("file");
      if (!(file instanceof File)) return NextResponse.json({ error: "Нужен файл" }, { status: 400 });
      if (file.size > 2 * 1024 * 1024) return NextResponse.json({ error: "Файл больше 2 МБ" }, { status: 413 });
      const isXlsx = file.name.toLowerCase().endsWith(".xlsx");
      const mime = (file.type || "").split(";")[0].trim().toLowerCase();
      if (isXlsx ? !XLSX_MIME.has(mime) : !TEXT_MIME.has(mime)) return NextResponse.json({ error: "Нужен xlsx, csv или txt" }, { status: 415 });
      const buf = Buffer.from(await file.arrayBuffer());
      if (isXlsx) {
        const zip = checkXlsxZip(buf);
        if (!zip.ok) return NextResponse.json({ error: zip.error }, { status: zip.status });
      } else if (buf.length >= 2 && buf[0] === 0x50 && buf[1] === 0x4b) {
        return NextResponse.json({ error: "Это xlsx/zip: сохраните файл с расширением .xlsx" }, { status: 415 });
      }
      const text = isXlsx ? await textFromXlsx(buf) : buf.toString("utf8");
      const rows = checkTextRows(text);
      if (!rows.ok) return NextResponse.json({ error: rows.error }, { status: rows.status });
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
    if (body.text) {
      const rows = checkTextRows(String(body.text));
      if (!rows.ok) return NextResponse.json({ error: rows.error }, { status: rows.status });
      return NextResponse.json(await previewImport(session.user, id, String(body.text)));
    }
    const view = await getVacation(session.user, id);
    return NextResponse.json({ rows: previewRows(view, parseScheduleText("", view.year)) });
  } catch (e) {
    return vacationJson(e);
  }
}
