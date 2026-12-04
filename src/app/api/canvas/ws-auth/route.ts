import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { CanvasError, canvasFlagOn, canvasRoleFor, isLoopbackRequest } from "@/lib/canvas";
import { fullName } from "@/lib/names";
import { prisma } from "@/lib/prisma";

/**
 * Внутренний endpoint для WS-сайдкара (этап 5): по cookie vd_session → роль в холсте.
 * Только loopback (127.0.0.1 без прокси-заголовков); снаружи — 404. В nginx дополнительно deny (см. REPORT).
 */
export async function GET(req: NextRequest) {
  if (!isLoopbackRequest(req)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!canvasFlagOn()) return NextResponse.json({ error: "Раздел выключен" }, { status: 404 });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Нужно войти" }, { status: 401 });
  const fileId = req.nextUrl.searchParams.get("fileId") || "";
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(fileId)) return NextResponse.json({ error: "Нет fileId" }, { status: 400 });
  try {
    const role = await canvasRoleFor(session.user, fileId);
    if (!role) return NextResponse.json({ error: "Нет доступа" }, { status: 403 });
    const me = await prisma.user.findUnique({ where: { id: session.user.id }, select: { photoFileId: true } });
    return NextResponse.json(
      {
        userId: session.user.id,
        name: fullName(session.user),
        avatar: me?.photoFileId ? `/api/files/${me.photoFileId}` : null,
        role,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof CanvasError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error(error);
    return NextResponse.json({ error: "Ошибка" }, { status: 500 });
  }
}
