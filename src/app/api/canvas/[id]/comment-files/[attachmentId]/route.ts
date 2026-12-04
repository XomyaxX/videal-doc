import { NextRequest, NextResponse } from "next/server";
import { canvasErrorResponse, canvasFileGuard } from "@/lib/canvas";
import { openCommentAttachment } from "@/lib/canvas-comments";
import { streamFileResponse } from "@/lib/stream-file";

/** Скачать вложение комментария: viewer+. Только attachment + nosniff + CSP sandbox (PLAN §10.6). */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string; attachmentId: string }> }) {
  const { id, attachmentId } = await ctx.params;
  const guard = await canvasFileGuard(req, id, "viewer");
  if (!guard.ok) return guard.res;
  try {
    const f = await openCommentAttachment(guard.user, id, attachmentId, guard.ip);
    const inline = req.nextUrl.searchParams.get("inline") === "1" && /^image\/(png|jpeg|webp|gif)$/.test(f.mime);
    return streamFileResponse(f.abs, f.size, {
        "Content-Type": f.mime,
        "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(f.name)}`,
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "sandbox; default-src 'none'", // то же значение в next.config headers() (BUG-21-03)
        "Cache-Control": "private, no-cache",
      }, req.headers.get("range"));
  } catch (error) {
    return canvasErrorResponse(error);
  }
}
