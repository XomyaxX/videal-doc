import { NextRequest, NextResponse } from "next/server";
import { canvasFileGuard, canvasErrorResponse } from "@/lib/canvas";
import { bgJobStatus, startBgRemove } from "@/lib/canvas-bg-remove";

/** «Убрать фон»: POST { assetId } → задача (202) или готовый результат (200). Права — как у правки файла Холста (editor). */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const guard = await canvasFileGuard(req, id, "editor");
  if (!guard.ok) return guard.res;
  try {
    const body = (await req.json().catch(() => ({}))) as { assetId?: string };
    const v = await startBgRemove(guard.user, id, String(body.assetId ?? ""));
    return NextResponse.json(v, { status: v.state === "done" ? 200 : 202, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return canvasErrorResponse(error);
  }
}

/** Прогресс: GET ?job=<id> — только своя задача в этом файле. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const guard = await canvasFileGuard(req, id, "editor");
  if (!guard.ok) return guard.res;
  try {
    const v = await bgJobStatus(guard.user, id, req.nextUrl.searchParams.get("job") || "");
    return NextResponse.json(v, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return canvasErrorResponse(error);
  }
}
