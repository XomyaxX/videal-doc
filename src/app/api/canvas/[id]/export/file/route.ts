import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { canvasFileGuard, canvasErrorResponse } from "@/lib/canvas";
import { exportDesignPng, exportDesignSvg } from "@/lib/canvas/export";

type Ctx = { params: Promise<{ id: string }> };
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * Серверный экспорт дизайн-файла (engine=yjs): GET ?format=svg|png&scale=1|2|3&rootId=&nodeIds=a,b&bg=#RRGGBB.
 * Право — canvas.view (экспорт разрешён и в режиме просмотра). Аудит canvas.export.
 */
export async function GET(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const guard = await canvasFileGuard(req, id, "viewer");
  if (!guard.ok) return guard.res;
  const q = req.nextUrl.searchParams;
  const format = q.get("format") || "png";
  const rootId = q.get("rootId") || undefined;
  const nodeIds = (q.get("nodeIds") || "").split(",").filter(Boolean).slice(0, 500);
  const bgRaw = q.get("bg");
  const background = bgRaw && /^#[0-9A-Fa-f]{6}$/.test(bgRaw) ? bgRaw : null;
  if ((rootId && !ID_RE.test(rootId)) || nodeIds.some((n) => !ID_RE.test(n))) return NextResponse.json({ error: "Некорректный id" }, { status: 400 });
  const target = { rootId, nodeIds: nodeIds.length ? nodeIds : undefined, background };
  try {
    if (format === "svg") {
      const { svg, title } = await exportDesignSvg(id, target);
      await audit({ userId: guard.user.id, action: "canvas.export", entity: "canvas", entityId: id, details: "svg", ip: guard.ip });
      return new NextResponse(svg, {
        headers: {
          "Content-Type": "image/svg+xml; charset=utf-8",
          "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(title || "design")}.svg`,
          "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:",
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "no-store",
        },
      });
    }
    if (format === "png") {
      const s = Number(q.get("scale") || 1);
      if (![1, 2, 3].includes(s)) return NextResponse.json({ error: "scale — 1, 2 или 3" }, { status: 400 });
      const { png, title } = await exportDesignPng(id, { ...target, scale: s as 1 | 2 | 3 });
      await audit({ userId: guard.user.id, action: "canvas.export", entity: "canvas", entityId: id, details: `png x${s}`, ip: guard.ip });
      return new NextResponse(Buffer.from(png), {
        headers: {
          "Content-Type": "image/png",
          "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(title || "design")}${s > 1 ? `@${s}x` : ""}.png`,
          "Cache-Control": "no-store",
        },
      });
    }
    return NextResponse.json({ error: "format — svg или png (pdf — POST /export/pdf)" }, { status: 400 });
  } catch (error) {
    return canvasErrorResponse(error);
  }
}
