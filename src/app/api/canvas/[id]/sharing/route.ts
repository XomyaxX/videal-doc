import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { canvasErrorResponse, canvasFileGuard } from "@/lib/canvas";
import { getSharing, updateSharing } from "@/lib/canvas-sharing";

const schema = z
  .object({
    visibility: z.enum(["private", "department", "crm"]).optional(),
    departmentId: z.string().min(1).max(64).nullable().optional(),
    departmentRole: z.enum(["viewer", "commenter"]).optional(),
    linkAccess: z.enum(["none", "view", "comment"]).optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), { message: "empty" });

/** Общий доступ: только владелец (и canvas.manage). Любое изменение → revoke сайдкара + AuditLog canvas.share.visibility. */
export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const guard = await canvasFileGuard(req, id, "owner");
  if (!guard.ok) return guard.res;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Проверьте поля" }, { status: 400 });
  try {
    await updateSharing(guard.user, id, parsed.data, guard.ip);
    return NextResponse.json(await getSharing(guard.user, id, guard.ip));
  } catch (error) {
    return canvasErrorResponse(error);
  }
}
