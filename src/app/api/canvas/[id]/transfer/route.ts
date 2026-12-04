import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { canvasErrorResponse, canvasFileGuard } from "@/lib/canvas";
import { getSharing, transferOwnership } from "@/lib/canvas-sharing";

/** Передать владение: владелец или canvas.manage. Прежний владелец остаётся редактором. */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const guard = await canvasFileGuard(req, id, "owner");
  if (!guard.ok) return guard.res;
  const parsed = z.object({ userId: z.string().min(1).max(64) }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Нужен userId" }, { status: 400 });
  try {
    await transferOwnership(guard.user, id, parsed.data.userId, guard.ip);
    return NextResponse.json(await getSharing(guard.user, id, guard.ip));
  } catch (error) {
    return canvasErrorResponse(error);
  }
}
