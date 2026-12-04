import { NextRequest, NextResponse } from "next/server";
import { canvasErrorResponse } from "@/lib/canvas";
import { readVersionBytes } from "@/lib/canvas-yjs";
import { wsInternalGuard } from "@/lib/canvas-ws-internal";

type Ctx = { params: Promise<{ versionId: string }> };

/** Байты снимка (octet-stream). Необязательный ?fileId= — проверка, что версия этого файла. */
export async function GET(req: NextRequest, ctx: Ctx) {
  const deny = wsInternalGuard(req);
  if (deny) return deny;
  const { versionId } = await ctx.params;
  try {
    const data = await readVersionBytes(versionId, req.nextUrl.searchParams.get("fileId"));
    return new NextResponse(Buffer.from(data), { headers: { "Content-Type": "application/octet-stream", "Cache-Control": "no-store" } });
  } catch (error) {
    return canvasErrorResponse(error);
  }
}
