import { NextRequest } from "next/server";
import { canvasErrorResponse, canvasFileGuard } from "@/lib/canvas";
import { openCanvasAssetFull } from "@/lib/canvas-design/image-edit/full-asset";
import { streamFileResponse } from "@/lib/stream-file";

/** Полный файл холста для редактора (storedFileId). Только роль editor. Не превью и не HEIC-исходник. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const guard = await canvasFileGuard(req, id, "editor");
  if (!guard.ok) return guard.res;
  try {
    const asset = req.nextUrl.searchParams.get("asset") || "";
    const file = await openCanvasAssetFull(id, asset);
    return streamFileResponse(
      file.abs,
      file.size,
      {
        "Content-Type": file.mime,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      },
      req.headers.get("range"),
    );
  } catch (error) {
    return canvasErrorResponse(error);
  }
}
