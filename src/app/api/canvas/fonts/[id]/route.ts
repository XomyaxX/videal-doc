import { NextRequest, NextResponse } from "next/server";
import { canvasFileGuard } from "@/lib/canvas";
import { deleteOrgFont, readOrgFontBytes } from "@/lib/canvas-design/fonts/service";
import { FONT_CONTENT_TYPE, type FontFormat } from "@/lib/canvas-design/fonts/signature";
import { fontErrorResponse } from "@/lib/canvas-design/fonts/http";

const CACHE = "private, max-age=31536000, immutable";

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const fileId = req.nextUrl.searchParams.get("fileId") || "";
  if (!fileId) return NextResponse.json({ error: "Не указан холст" }, { status: 400 });
  const guard = await canvasFileGuard(req, fileId, "viewer");
  if (!guard.ok) return guard.res;
  try {
    const hit = await readOrgFontBytes(id);
    if (!hit) return NextResponse.json({ error: "Шрифт не найден" }, { status: 404 });
    const format = (hit.format in FONT_CONTENT_TYPE ? hit.format : "ttf") as FontFormat;
    return new NextResponse(new Uint8Array(hit.buffer), {
      status: 200,
      headers: {
        "Content-Type": FONT_CONTENT_TYPE[format],
        "Content-Length": String(hit.size),
        "Cache-Control": CACHE,
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return fontErrorResponse(error);
  }
}

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const fileId = req.nextUrl.searchParams.get("fileId") || "";
  if (!fileId) return NextResponse.json({ error: "Не указан холст" }, { status: 400 });
  const guard = await canvasFileGuard(req, fileId, "viewer");
  if (!guard.ok) return guard.res;
  try {
    await deleteOrgFont({ id: guard.user.id, superadmin: guard.user.roleCode === "superadmin" }, id);
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    return fontErrorResponse(error);
  }
}
