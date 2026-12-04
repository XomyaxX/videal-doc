import { NextRequest, NextResponse } from "next/server";
import { canvasFileGuard, canvasErrorResponse, duplicateCanvasFile } from "@/lib/canvas";

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const guard = await canvasFileGuard(req, id, "viewer");
  if (!guard.ok) return guard.res;
  // Копия — новый приватный файл у меня: нужно право создавать (canvas.edit) и доступ к источнику (viewer+).
  if (!guard.access.edit) return NextResponse.json({ error: "Только просмотр" }, { status: 403 });
  try {
    const file = await duplicateCanvasFile(guard.user, id, guard.ip);
    return NextResponse.json({ file }, { status: 201 });
  } catch (error) {
    return canvasErrorResponse(error);
  }
}
