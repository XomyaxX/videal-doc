import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { canvasFileGuard, canvasErrorResponse } from "@/lib/canvas";
import { PDF_IMPORT_MAX, importPdfToDesign, importSvgToDesign } from "@/lib/canvas/import";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Импорт SVG/PDF в дизайн-файл: multipart file + parentId + x + y. Право — canvas.edit. Аудит canvas.import.
 * Ответ {nodes, rootIds, warnings}: клиент вставляет узлы в Y.Doc сам (undo + автосохранение).
 */
export async function POST(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const guard = await canvasFileGuard(req, id, "editor");
  if (!guard.ok) return guard.res;
  if (Number(req.headers.get("content-length") || 0) > PDF_IMPORT_MAX + 64 * 1024) {
    return NextResponse.json({ error: "Файл больше 50 МБ" }, { status: 413 });
  }
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  const parentId = String(form?.get("parentId") || "");
  if (!form || !file || typeof file === "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(parentId)) {
    return NextResponse.json({ error: "Нужны file и parentId" }, { status: 400 });
  }
  const x = Number(form.get("x") || 0) || 0;
  const y = Number(form.get("y") || 0) || 0;
  const bytes = new Uint8Array(await file.arrayBuffer());
  const head = new TextDecoder().decode(bytes.slice(0, 5));
  const isPdf = head === "%PDF-";
  // не PDF и не похоже на SVG/XML (например, .txt в обход accept) — сразу понятный отказ, без разбора
  const start = new TextDecoder().decode(bytes.slice(0, 4096)).replace(/^\uFEFF/, "").trimStart();
  if (!isPdf && !/^<(\?xml|svg|!--|!DOCTYPE svg)/i.test(start)) {
    return NextResponse.json({ error: "Импорт поддерживает только файлы SVG и PDF." }, { status: 400 });
  }
  const name = (file.name || "").replace(/\.[^.]+$/, "").slice(0, 80) || undefined;
  try {
    const res = isPdf
      ? await importPdfToDesign(guard.user, id, bytes, { parentId, x, y, name })
      : await importSvgToDesign(guard.user, id, bytes, { parentId, x, y, name });
    await audit({
      userId: guard.user.id,
      action: "canvas.import",
      entity: "canvas",
      entityId: id,
      details: `${isPdf ? "pdf" : "svg"} ${Object.keys(res.nodes).length} узл.`,
      ip: guard.ip,
    });
    return NextResponse.json(res);
  } catch (error) {
    return canvasErrorResponse(error);
  }
}
