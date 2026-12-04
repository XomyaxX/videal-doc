import { NextRequest, NextResponse } from "next/server";
import { canvasErrorResponse, canvasFileGuard } from "@/lib/canvas";
import { COMMENT_ATTACH_MAX_BYTES, addCommentAttachment, listComments } from "@/lib/canvas-comments";
import { formatMb } from "@/lib/canvas-media";
import { CANVAS_SINGLE_MAX_BYTES } from "@/lib/canvas-upload";

/** Вложение к своему комментарию: multipart file. commenter+, только автор. Лимит — CANVAS_MAX_IMAGE_MB. */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string; commentId: string }> }) {
  const { id, commentId } = await ctx.params;
  const guard = await canvasFileGuard(req, id, "commenter");
  if (!guard.ok) return guard.res;
  const len = Number(req.headers.get("content-length") || 0);
  if (len > COMMENT_ATTACH_MAX_BYTES + 64 * 1024) {
    return NextResponse.json({ error: `Файл больше ${formatMb(COMMENT_ATTACH_MAX_BYTES)}` }, { status: 413 });
  }
  if (len > CANVAS_SINGLE_MAX_BYTES + 64 * 1024) {
    return NextResponse.json({ error: "Большой файл загружается частями — обновите страницу и повторите" }, { status: 413 });
  }
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!form || !file || typeof file === "string") return NextResponse.json({ error: "Нет файла" }, { status: 400 });
  try {
    const att = await addCommentAttachment(guard.user, id, commentId, { buffer: Buffer.from(await file.arrayBuffer()), name: file.name, type: file.type }, guard.ip);
    return NextResponse.json({ attachment: att, comments: await listComments(id) }, { status: 201 });
  } catch (error) {
    return canvasErrorResponse(error);
  }
}
