import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { canvasErrorResponse, canvasFileGuard } from "@/lib/canvas";
import { addComment, listComments } from "@/lib/canvas-comments";

type Ctx = { params: Promise<{ id: string }> };
const ID = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);

export async function GET(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const guard = await canvasFileGuard(req, id, "viewer");
  if (!guard.ok) return guard.res;
  try {
    return NextResponse.json({ comments: await listComments(id), role: guard.role, meId: guard.user.id }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return canvasErrorResponse(error);
  }
}

const schema = z.object({
  body: z.string().min(1).max(4000),
  nodeId: ID.nullable().optional(),
  threadId: z.string().min(1).max(64).nullable().optional(),
  parentId: z.string().min(1).max(64).nullable().optional(),
  x: z.number().finite().optional(),
  y: z.number().finite().optional(),
  anchor: z.enum(["point", "node"]).optional(),
  dx: z.number().finite().nullable().optional(),
  dy: z.number().finite().nullable().optional(),
  pageId: ID.nullable().optional(),
  mentions: z.array(z.string().min(1).max(64)).max(20).optional(),
});

/** Новый тред или ответ. Роль commenter+ (viewer → 403, нет доступа → 404). */
export async function POST(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const guard = await canvasFileGuard(req, id, "commenter");
  if (!guard.ok) return guard.res;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Пустой или слишком длинный комментарий" }, { status: 400 });
  try {
    const res = await addComment(guard.user, id, parsed.data, guard.ip);
    return NextResponse.json({ ...res, comments: await listComments(id) }, { status: 201 });
  } catch (error) {
    return canvasErrorResponse(error);
  }
}
