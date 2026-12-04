import { NextRequest, NextResponse } from "next/server";
import { canvasErrorResponse } from "@/lib/canvas";
import { markStored } from "@/lib/canvas-yjs";
import { wsInternalGuard } from "@/lib/canvas-ws-internal";

/** Сайдкар сохранил doc.bin → version+1, docSize, elementCount, updatedById = последний из userIds. */
export async function POST(req: NextRequest) {
  const deny = wsInternalGuard(req);
  if (deny) return deny;
  const b = (await req.json().catch(() => null)) as { fileId?: unknown; docSize?: unknown; elementCount?: unknown; userIds?: unknown } | null;
  if (!b || typeof b.fileId !== "string" || typeof b.docSize !== "number" || typeof b.elementCount !== "number") {
    return NextResponse.json({ error: "Нужны fileId, docSize, elementCount" }, { status: 400 });
  }
  const userIds = Array.isArray(b.userIds) ? b.userIds.filter((u): u is string => typeof u === "string") : [];
  try {
    return NextResponse.json(await markStored({ fileId: b.fileId, docSize: b.docSize, elementCount: b.elementCount, userIds }));
  } catch (error) {
    return canvasErrorResponse(error);
  }
}
