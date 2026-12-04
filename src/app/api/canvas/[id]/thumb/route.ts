import { NextRequest, NextResponse } from "next/server";
import { canvasFileGuard, canvasErrorResponse } from "@/lib/canvas";
import { readCanvasThumb, saveCanvasThumb } from "@/lib/canvas-assets";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const guard = await canvasFileGuard(req, id, "viewer");
  if (!guard.ok) return guard.res;
  try {
    const buf = await readCanvasThumb(id);
    return new NextResponse(new Uint8Array(buf), {
      headers: { "Content-Type": "image/png", "Cache-Control": "private, no-cache", "X-Content-Type-Options": "nosniff" },
    });
  } catch (error) {
    return canvasErrorResponse(error);
  }
}

export async function POST(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const guard = await canvasFileGuard(req, id, "editor");
  if (!guard.ok) return guard.res;
  if (Number(req.headers.get("content-length") || 0) > 1024 * 1024) {
    return NextResponse.json({ error: "Превью больше 1 МБ" }, { status: 413 });
  }
  try {
    await saveCanvasThumb(guard.user, id, Buffer.from(await req.arrayBuffer()));
    return NextResponse.json({ ok: true });
  } catch (error) {
    return canvasErrorResponse(error);
  }
}
