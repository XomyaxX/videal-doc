import { NextRequest, NextResponse } from "next/server";
import { canvasFileGuard, canvasErrorResponse, getCanvasFile } from "@/lib/canvas";
import { restoreYjsVersionRest } from "@/lib/canvas-yjs";

type Ctx = { params: Promise<{ id: string; versionId: string }> };

/** Восстановить версию дизайн-файла (engine=yjs) без сайдкара: «вперёд» + pre-restore снимок. Право canvas.edit. */
export async function POST(req: NextRequest, ctx: Ctx) {
  const { id, versionId } = await ctx.params;
  const guard = await canvasFileGuard(req, id, "editor");
  if (!guard.ok) return guard.res;
  try {
    if ((await getCanvasFile(id)).engine !== "yjs") return NextResponse.json({ error: "Только для дизайн-файлов" }, { status: 409 });
    const r = await restoreYjsVersionRest(guard.user, id, versionId, guard.ip);
    return NextResponse.json({ ok: true, docSize: r.docSize });
  } catch (error) {
    return canvasErrorResponse(error);
  }
}
