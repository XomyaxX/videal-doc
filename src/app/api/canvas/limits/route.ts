import { NextRequest, NextResponse } from "next/server";
import { canvasApiGuard } from "@/lib/canvas";
import { canvasLimits } from "@/lib/canvas-assets";

/** Лимиты загрузки для клиента (типы фото, размер из CANVAS_MAX_IMAGE_MB). Редактор получает их и пропсами страницы. */
export async function GET(req: NextRequest) {
  const guard = await canvasApiGuard(req, "view");
  if (!guard.ok) return guard.res;
  return NextResponse.json(canvasLimits(), { headers: { "Cache-Control": "no-store" } });
}
