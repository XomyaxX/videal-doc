import { NextRequest, NextResponse } from "next/server";
import { canvasApiGuard, canvasErrorResponse, getCanvasFile } from "@/lib/canvas";
import { searchCanvasPeople } from "@/lib/canvas-people";
import { hasFileAccess } from "@/lib/canvas-sharing";
import { requireCanvasRole } from "@/lib/canvas";

/**
 * Поиск сотрудников для «Поделиться» и @упоминаний: только активные (isAssignableEmployee), поля — id, ФИО,
 * должность, отдел, аватар. Без телефонов и email. ?fileId= (нужна роль viewer+ на файле) — пометка hasAccess.
 */
export async function GET(req: NextRequest) {
  const guard = await canvasApiGuard(req, "view");
  if (!guard.ok) return guard.res;
  const q = req.nextUrl.searchParams.get("q") || "";
  const fileId = req.nextUrl.searchParams.get("fileId") || "";
  try {
    const people = await searchCanvasPeople(q, 20);
    if (!fileId) return NextResponse.json({ people }, { headers: { "Cache-Control": "no-store" } });
    await requireCanvasRole(guard.user, fileId, "viewer", { ip: guard.ip });
    const row = await getCanvasFile(fileId);
    const out = [];
    for (const p of people) out.push({ ...p, access: await hasFileAccess(p.id, row) });
    return NextResponse.json({ people: out }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return canvasErrorResponse(error);
  }
}
