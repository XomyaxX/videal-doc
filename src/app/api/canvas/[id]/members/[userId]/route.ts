import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { canvasErrorResponse, canvasFileGuard } from "@/lib/canvas";
import { getSharing, removeMember, updateMember } from "@/lib/canvas-sharing";

type Ctx = { params: Promise<{ id: string; userId: string }> };

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const { id, userId } = await ctx.params;
  const guard = await canvasFileGuard(req, id, "editor");
  if (!guard.ok) return guard.res;
  const parsed = z.object({ role: z.enum(["viewer", "commenter", "editor"]) }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Проверьте роль" }, { status: 400 });
  try {
    await updateMember(guard.user, id, userId, parsed.data, guard.ip);
    return NextResponse.json(await getSharing(guard.user, id, guard.ip));
  } catch (error) {
    return canvasErrorResponse(error);
  }
}

/** Удалить участника: editor+; себя — любой участник («выйти»). Владельца — нельзя. */
export async function DELETE(req: NextRequest, ctx: Ctx) {
  const { id, userId } = await ctx.params;
  const guard = await canvasFileGuard(req, id, "viewer");
  if (!guard.ok) return guard.res;
  try {
    await removeMember(guard.user, id, userId, guard.ip);
    if (userId === guard.user.id) return NextResponse.json({ ok: true });
    return NextResponse.json(await getSharing(guard.user, id, guard.ip));
  } catch (error) {
    return canvasErrorResponse(error);
  }
}
