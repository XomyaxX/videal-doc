import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { canvasApiGuard, canvasErrorResponse, canvasFileGuard, trashCanvasFile, updateCanvasMeta } from "@/lib/canvas";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const guard = await canvasFileGuard(req, id, "viewer");
  if (!guard.ok) return guard.res;
  const row = guard.row;
  return NextResponse.json({
    id: row.id,
    title: row.title,
    version: row.version,
    kind: row.kind,
    engine: row.engine,
    role: guard.role,
    visibility: row.visibility,
    departmentRole: row.departmentRole,
    linkAccess: row.linkAccess,
    ownerId: row.ownerId,
    responsibleId: row.responsibleId,
  });
}

const patchSchema = z
  .object({
    title: z.string().max(200).optional(),
    departmentId: z.string().min(1).nullable().optional(),
    workBoardTaskId: z.string().min(1).nullable().optional(),
    responsibleId: z.string().min(1).max(64).nullable().optional(),
    restore: z.boolean().optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), { message: "empty" });

export async function PATCH(req: NextRequest, ctx: Ctx) {
  // Роль проверяет updateCanvasMeta: поля — editor, восстановление — владелец/canvas.manage (файл в корзине).
  const guard = await canvasApiGuard(req, "view");
  if (!guard.ok) return guard.res;
  const { id } = await ctx.params;
  const parsed = patchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Проверьте поля" }, { status: 400 });
  try {
    const file = await updateCanvasMeta(guard.user, guard.access, id, parsed.data, guard.ip);
    return NextResponse.json({ file });
  } catch (error) {
    return canvasErrorResponse(error);
  }
}

/** В корзину (мягко, deletedAt). Физического удаления нет. Только владелец или canvas.manage. */
export async function DELETE(req: NextRequest, ctx: Ctx) {
  const guard = await canvasApiGuard(req, "view");
  if (!guard.ok) return guard.res;
  const { id } = await ctx.params;
  try {
    await trashCanvasFile(guard.user, guard.access, id, guard.ip);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return canvasErrorResponse(error);
  }
}
