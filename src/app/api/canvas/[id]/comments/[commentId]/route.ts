import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { canvasErrorResponse, canvasFileGuard } from "@/lib/canvas";
import { listComments, updateComment } from "@/lib/canvas-comments";

const schema = z
  .object({
    resolved: z.boolean().optional(),
    body: z.string().max(4000).optional(),
    delete: z.boolean().optional(),
    mentions: z.array(z.string().min(1).max(64)).max(20).optional(),
  })
  .refine((v) => v.resolved !== undefined || v.body !== undefined || v.delete !== undefined, { message: "empty" });

/** «Решено»/«Открыть» — commenter+; правка и удаление — только свой комментарий (чужой → 403). */
export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string; commentId: string }> }) {
  const { id, commentId } = await ctx.params;
  const guard = await canvasFileGuard(req, id, "commenter");
  if (!guard.ok) return guard.res;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Проверьте поля" }, { status: 400 });
  try {
    const res = await updateComment(guard.user, id, commentId, parsed.data, guard.ip);
    return NextResponse.json({ mentions: res.mentions, comments: await listComments(id) });
  } catch (error) {
    return canvasErrorResponse(error);
  }
}

/** DELETE = PATCH {delete:true}: только свой. */
export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string; commentId: string }> }) {
  const { id, commentId } = await ctx.params;
  const guard = await canvasFileGuard(req, id, "commenter");
  if (!guard.ok) return guard.res;
  try {
    await updateComment(guard.user, id, commentId, { delete: true }, guard.ip);
    return NextResponse.json({ comments: await listComments(id) });
  } catch (error) {
    return canvasErrorResponse(error);
  }
}
