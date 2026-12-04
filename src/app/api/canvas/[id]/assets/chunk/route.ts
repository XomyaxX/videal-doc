import { NextRequest, NextResponse } from "next/server";
import { canvasFileGuard, canvasErrorResponse } from "@/lib/canvas";
import { CANVAS_MAX_UPLOAD_BYTES, uploadCanvasAssetFromPath } from "@/lib/canvas-assets";
import { formatMb } from "@/lib/canvas-media";
import { finishCanvasUpload, receiveCanvasChunk, type AssembledUpload } from "@/lib/canvas-upload";

/** Большой файл на холст кусками ≤16 МБ (до 5 ГБ, CANVAS_MAX_*_MB). Поля: uploadId, chunkIndex, chunkTotal, size, fileName, mime, chunk; на последнем — key, poster. */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const guard = await canvasFileGuard(req, id, "editor");
  if (!guard.ok) return guard.res;
  let u: AssembledUpload | null = null;
  try {
    const form = await req.formData().catch(() => null);
    if (!form) return NextResponse.json({ error: "Нет куска файла" }, { status: 400 });
    u = await receiveCanvasChunk(guard.user.id, form, CANVAS_MAX_UPLOAD_BYTES, `Файл больше ${formatMb(CANVAS_MAX_UPLOAD_BYTES)}`);
    if (!u) return NextResponse.json({ ok: true, chunk: Number(form.get("chunkIndex")) });
    const key = form.get("key");
    const poster = form.get("poster");
    const posterBuf = poster && typeof poster !== "string" ? Buffer.from(await poster.arrayBuffer()) : null;
    const res = await uploadCanvasAssetFromPath(guard.user, id, u, typeof key === "string" ? key : null, posterBuf);
    return NextResponse.json(res, { status: res.reused ? 200 : 201 });
  } catch (error) {
    return canvasErrorResponse(error);
  } finally {
    await finishCanvasUpload(u);
  }
}
