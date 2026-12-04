import { NextRequest, NextResponse } from "next/server";
import { canvasErrorResponse, canvasFileGuard } from "@/lib/canvas";
import { COMMENT_ATTACH_MAX_BYTES, addCommentAttachmentFromPath, listComments } from "@/lib/canvas-comments";
import { formatMb } from "@/lib/canvas-media";
import { finishCanvasUpload, receiveCanvasChunk, type AssembledUpload } from "@/lib/canvas-upload";

/** Большое вложение комментария кусками ≤16 МБ (до CANVAS_MAX_IMAGE_MB = 5 ГБ). commenter+, только автор. */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string; commentId: string }> }) {
  const { id, commentId } = await ctx.params;
  const guard = await canvasFileGuard(req, id, "commenter");
  if (!guard.ok) return guard.res;
  let u: AssembledUpload | null = null;
  try {
    const form = await req.formData().catch(() => null);
    if (!form) return NextResponse.json({ error: "Нет куска файла" }, { status: 400 });
    u = await receiveCanvasChunk(guard.user.id, form, COMMENT_ATTACH_MAX_BYTES, `Файл больше ${formatMb(COMMENT_ATTACH_MAX_BYTES)}`);
    if (!u) return NextResponse.json({ ok: true, chunk: Number(form.get("chunkIndex")) });
    const att = await addCommentAttachmentFromPath(guard.user, id, commentId, u, guard.ip);
    return NextResponse.json({ attachment: att, comments: await listComments(id) }, { status: 201 });
  } catch (error) {
    return canvasErrorResponse(error);
  } finally {
    await finishCanvasUpload(u);
  }
}
