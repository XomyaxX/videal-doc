import { NextRequest, NextResponse } from "next/server";
import { canvasFileGuard, canvasErrorResponse } from "@/lib/canvas";
import { commentsRev, livePing, parseLiveInput, type LiveInput } from "@/lib/canvas-live";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Мудборд: присутствие + версия сцены (см. src/lib/canvas-live.ts). Право — просмотр (видят все, у кого есть доступ к файлу).
 * POST: тело с указателем; sendBeacon при уходе со страницы шлёт { leave: true }.
 */
export async function POST(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const guard = await canvasFileGuard(req, id, "viewer");
  if (!guard.ok) return guard.res;
  try {
    if (Number(req.headers.get("content-length") || 0) > 16 * 1024) return NextResponse.json({ error: "Слишком большой запрос" }, { status: 413 });
    const input = parseLiveInput((await req.json().catch(() => null)) as LiveInput | null);
    if (!input) return NextResponse.json({ error: "Нет tab" }, { status: 400 });
    const avatar = guard.user.photoFileId ? `/api/files/${guard.user.photoFileId}` : null;
    const peers = livePing(id, { id: guard.user.id, name: guard.user.fullName, avatar }, input);
    return NextResponse.json(
      {
        version: guard.row.version,
        engine: guard.row.engine,
        role: guard.role,
        commentsRev: commentsRev(id),
        peers: peers.map((p) => ({
          id: `${p.userId}:${p.tab}`,
          userId: p.userId,
          name: p.name,
          pointer: p.pointer,
          button: p.button,
          selected: p.selected,
          editing: p.editing,
          viewport: p.viewport,
          following: p.following,
          avatar: p.avatar,
        })),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return canvasErrorResponse(error);
  }
}
