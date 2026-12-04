import { NextRequest, NextResponse } from "next/server";
import { canvasFileGuard, canvasErrorResponse } from "@/lib/canvas";
import { openCanvasAsset, SVG_RESPONSE_HEADERS } from "@/lib/canvas-assets";
import { assetContentDisposition } from "@/lib/canvas-video-http";
import { streamFileResponse } from "@/lib/stream-file";

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string; key: string }> }) {
  const { id, key } = await ctx.params;
  const guard = await canvasFileGuard(req, id, "viewer");
  if (!guard.ok) return guard.res;
  try {
    const original = req.nextUrl.searchParams.get("original") === "1";
    const file = await openCanvasAsset(id, key, original);
    return streamFileResponse(file.abs, file.size, {
        "Content-Type": file.mime,
        "Cache-Control": "private, max-age=86400",
        "X-Content-Type-Options": "nosniff",
        // Исходник-копия (HEIC) браузер не покажет — отдаём файлом (BUG-21-05). Видео — всегда inline, чтобы <video> играл ?original=1.
        "Content-Disposition": assetContentDisposition(file.mime, file.download, file.name),
        // SVG (уже санитизирован при загрузке) — ещё и под CSP без скриптов (PLAN §9.5).
        ...(file.mime === "image/svg+xml" ? SVG_RESPONSE_HEADERS : {}),
      }, req.headers.get("range"));
  } catch (error) {
    return canvasErrorResponse(error);
  }
}
