import { NextRequest, NextResponse } from "next/server";
import { auditRequestIp } from "@/lib/audit";
import { canvasErrorResponse } from "@/lib/canvas";
import { authorizeRestore } from "@/lib/canvas-yjs";
import { wsInternalGuard } from "@/lib/canvas-ws-internal";

/** Разрешение на восстановление версии: роль editor|owner по userId + аудит canvas.version.restore. 200 {ok:true} | 403. */
export async function POST(req: NextRequest) {
  const deny = wsInternalGuard(req);
  if (deny) return deny;
  const b = (await req.json().catch(() => null)) as { fileId?: unknown; versionId?: unknown; userId?: unknown } | null;
  if (!b || typeof b.fileId !== "string" || typeof b.versionId !== "string") {
    return NextResponse.json({ error: "Нужны fileId, versionId" }, { status: 400 });
  }
  try {
    return NextResponse.json(await authorizeRestore({
      fileId: b.fileId, versionId: b.versionId, userId: typeof b.userId === "string" ? b.userId : null, ip: auditRequestIp(req),
    }));
  } catch (error) {
    return canvasErrorResponse(error);
  }
}
