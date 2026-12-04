import { NextRequest, NextResponse } from "next/server";
import { canvasFileGuard, canvasErrorResponse, loadDoc, saveDoc } from "@/lib/canvas";
import { YJS_DOC_MAX_BYTES, canvasEngine, loadYjsDoc, saveYjsUpdate } from "@/lib/canvas-yjs";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const guard = await canvasFileGuard(req, id, "viewer");
  if (!guard.ok) return guard.res;
  try {
    // engine=yjs (этап 2+): бинарный Y.encodeStateAsUpdate + X-Canvas-Version; excalidraw — как было.
    if ((await canvasEngine(id)) === "yjs") {
      const { version, data } = await loadYjsDoc(id);
      return new NextResponse(Buffer.from(data), {
        headers: { "Content-Type": "application/octet-stream", "X-Canvas-Version": String(version), "Cache-Control": "no-store" },
      });
    }
    const data = await loadDoc(id);
    return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return canvasErrorResponse(error);
  }
}

async function save(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const guard = await canvasFileGuard(req, id, "editor");
  if (!guard.ok) return guard.res;
  const len = Number(req.headers.get("content-length") || 0);
  try {
    if ((await canvasEngine(id)) === "yjs") {
      // Тело — Yjs update (octet-stream). Сайдкар держит документ → /ws-internal/apply, иначе слияние на диске под локом. Без 409.
      if (len > YJS_DOC_MAX_BYTES) return NextResponse.json({ error: "Документ больше 50 МБ" }, { status: 413 });
      const update = new Uint8Array(await req.arrayBuffer());
      if (update.byteLength > YJS_DOC_MAX_BYTES) return NextResponse.json({ error: "Документ больше 50 МБ" }, { status: 413 });
      return NextResponse.json(await saveYjsUpdate(guard.user, id, update));
    }
  } catch (error) {
    return canvasErrorResponse(error);
  }
  if (len > 52 * 1024 * 1024) return NextResponse.json({ error: "Документ больше 50 МБ" }, { status: 413 });
  const body = (await req.json().catch(() => null)) as { baseVersion?: unknown; doc?: unknown; clear?: unknown } | null;
  if (!body || typeof body.baseVersion !== "number" || !Number.isInteger(body.baseVersion)) {
    return NextResponse.json({ error: "Нет baseVersion" }, { status: 400 });
  }
  try {
    // clear=1 (query или body.clear=true) — явное «удалить всё»: только так непустая сцена может стать пустой.
    const clear = req.nextUrl.searchParams.get("clear") === "1" || body.clear === true;
    const res = await saveDoc(guard.user, id, body.baseVersion, body.doc, { clear, ip: guard.ip });
    return NextResponse.json(res);
  } catch (error) {
    return canvasErrorResponse(error);
  }
}

export const PUT = save;
/** POST — для navigator.sendBeacon при закрытии вкладки (тот же формат и та же проверка версии). */
export const POST = save;
