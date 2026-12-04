import { NextRequest, NextResponse } from "next/server";
import { auditRequestIp } from "@/lib/audit";
import { canvasErrorResponse } from "@/lib/canvas";
import { YJS_DOC_MAX_BYTES, createVersionFromBytes, listVersionsInternal } from "@/lib/canvas-yjs";
import { wsInternalGuard } from "@/lib/canvas-ws-internal";

/** Снимок от сайдкара: ?fileId=&kind=auto|named|pre-restore&label=&authorId=, тело — octet-stream. */
export async function POST(req: NextRequest) {
  const deny = wsInternalGuard(req);
  if (deny) return deny;
  const q = req.nextUrl.searchParams;
  if (Number(req.headers.get("content-length") || 0) > YJS_DOC_MAX_BYTES) return NextResponse.json({ error: "Снимок больше 50 МБ" }, { status: 413 });
  try {
    const data = new Uint8Array(await req.arrayBuffer());
    const res = await createVersionFromBytes({
      fileId: q.get("fileId") || "",
      kind: q.get("kind") || "auto",
      label: q.get("label") || "",
      authorId: q.get("authorId") || null,
      data,
      ip: auditRequestIp(req),
    });
    return NextResponse.json(res);
  } catch (error) {
    return canvasErrorResponse(error);
  }
}

/** Список версий файла, новые сверху. */
export async function GET(req: NextRequest) {
  const deny = wsInternalGuard(req);
  if (deny) return deny;
  try {
    return NextResponse.json(await listVersionsInternal(req.nextUrl.searchParams.get("fileId") || ""), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return canvasErrorResponse(error);
  }
}
