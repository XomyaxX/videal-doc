import { NextRequest, NextResponse } from "next/server";
import { canvasFileGuard, canvasErrorResponse, getCanvasFile } from "@/lib/canvas";
import { sniffMime } from "@/lib/files";
import { renderCanvasPdf, renderCanvasYjsPdf } from "@/lib/pdf/render";
import { audit } from "@/lib/audit";
import { fmtOmsk } from "@/lib/canvas-time";
import { parsePdfBody } from "@/lib/canvas/pdf-target";

/** PDF: клиент шлёт PNG сцены (exportToBlob), сервер кладёт его на A4 через @react-pdf/renderer. */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const guard = await canvasFileGuard(req, id, "viewer");
  if (!guard.ok) return guard.res;
  if (Number(req.headers.get("content-length") || 0) > 30 * 1024 * 1024) {
    return NextResponse.json({ error: "Картинка для PDF больше 30 МБ" }, { status: 413 });
  }
  try {
    const row = await getCanvasFile(id);
    if (row.engine === "yjs") {
      // Дизайн-файл: PDF на сервере (пакет export-import). Тело — JSON {rootId}|{nodeIds} (как SVG/PNG), старое {frameIds} или пусто.
      // QA C-9: битое тело — 400 (пустое — первая страница, как раньше); несуществующие id — 400 из exportDesignPdf
      const parsed = parsePdfBody(await req.text());
      if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
      const body = parsed.body;
      const { pdf, warning } = await renderCanvasYjsPdf(id, body);
      const what = typeof body?.rootId === "string" ? `root ${body.rootId}` : Array.isArray(body?.nodeIds) ? `sel ${body.nodeIds.length}` : Array.isArray(body?.frameIds) ? `frames ${body.frameIds.length}` : "all";
      await audit({ userId: guard.user.id, action: "canvas.export", entity: "canvas", entityId: id, details: `pdf ${what}`, ip: guard.ip });
      return new NextResponse(new Uint8Array(pdf), {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(row.title || "design")}.pdf`,
          "Cache-Control": "no-store",
          // 0.1.3: часть frameIds не найдена — PDF из найденных, клиенту — предупреждение (URI-кодированный русский текст)
          ...(warning ? { "X-Export-Warning": encodeURIComponent(warning) } : {}),
        },
      });
    }
    const png = Buffer.from(await req.arrayBuffer());
    if (sniffMime(png, "image/png", "scene.png") !== "image/png" || png.length < 24) {
      return NextResponse.json({ error: "Нужен PNG" }, { status: 415 });
    }
    const width = png.readUInt32BE(16);
    const height = png.readUInt32BE(20);
    const stamp = fmtOmsk(new Date());
    const pdf = await renderCanvasPdf({ title: row.title, stamp: `${stamp} (Омск)`, png, width, height });
    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(row.title || "moodboard")}.pdf`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return canvasErrorResponse(error);
  }
}
