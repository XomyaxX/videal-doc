import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { canvasErrorResponse, canvasFileGuard } from "@/lib/canvas";
import { addMember, getSharing } from "@/lib/canvas-sharing";

type Ctx = { params: Promise<{ id: string }> };

/** Участники и общий доступ (для диалога «Поделиться»): viewer+. */
export async function GET(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const guard = await canvasFileGuard(req, id, "viewer");
  if (!guard.ok) return guard.res;
  try {
    return NextResponse.json(await getSharing(guard.user, id, guard.ip), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return canvasErrorResponse(error);
  }
}

const schema = z.object({ userId: z.string().min(1).max(64), role: z.enum(["viewer", "commenter", "editor"]).default("commenter") });

/** Добавить участника: editor+ (editor не выдаёт роль выше своей). */
export async function POST(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const guard = await canvasFileGuard(req, id, "editor");
  if (!guard.ok) return guard.res;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Проверьте поля" }, { status: 400 });
  try {
    const res = await addMember(guard.user, id, parsed.data, guard.ip);
    return NextResponse.json({ ...res, sharing: await getSharing(guard.user, id, guard.ip) }, { status: 201 });
  } catch (error) {
    return canvasErrorResponse(error);
  }
}
