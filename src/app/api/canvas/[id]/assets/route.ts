import { NextRequest, NextResponse } from "next/server";
import { canvasFileGuard, canvasErrorResponse } from "@/lib/canvas";
import { CANVAS_MAX_IMAGE_BYTES, CANVAS_MAX_UPLOAD_BYTES, uploadCanvasAsset } from "@/lib/canvas-assets";
import { formatMb } from "@/lib/canvas-media";
import { CANVAS_SINGLE_MAX_BYTES } from "@/lib/canvas-upload";

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const guard = await canvasFileGuard(req, id, "editor");
  if (!guard.ok) return guard.res;
  const len = Number(req.headers.get("content-length") || 0);
  // Ранний отказ — по наибольшему включённому лимиту; точный (по типу) — в uploadCanvasAsset (пакет canvas-assets).
  if (len > CANVAS_MAX_UPLOAD_BYTES + 64 * 1024) {
    return NextResponse.json({ error: `Файл больше ${formatMb(CANVAS_MAX_UPLOAD_BYTES)}` }, { status: 413 });
  }
  // Одним запросом — только небольшие файлы (тело буферизуется); большие клиент шлёт кусками в ./chunk.
  if (len > CANVAS_SINGLE_MAX_BYTES + 64 * 1024) {
    return NextResponse.json({ error: "Большой файл загружается частями — обновите страницу и повторите" }, { status: 413 });
  }
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!form || !file || typeof file === "string") return NextResponse.json({ error: "Нет файла" }, { status: 400 });
  const key = form.get("key");
  // Видео: PNG-кадр, снятый в браузере videoPoster() (без ffmpeg на сервере).
  const poster = form.get("poster");
  try {
    const buffer = Buffer.from(await file.arrayBuffer());
    const posterBuf = poster && typeof poster !== "string" ? Buffer.from(await poster.arrayBuffer()) : null;
    const res = await uploadCanvasAsset(guard.user, id, { buffer, name: file.name, type: file.type }, typeof key === "string" ? key : null, posterBuf);
    return NextResponse.json(res, { status: res.reused ? 200 : 201 });
  } catch (error) {
    return canvasErrorResponse(error);
  }
}
