import { createReadStream } from "fs";
import { stat } from "fs/promises";
import { NextRequest, NextResponse } from "next/server";
import { Readable } from "stream";
import { canvasFileGuard } from "@/lib/canvas";
import { findBuiltinFile, loadBuiltinCatalog } from "@/lib/canvas-design/fonts/builtin";
import { fontsourceAbs } from "@/lib/canvas-design/fonts/io";

const CACHE = "private, max-age=31536000, immutable";

export async function GET(req: NextRequest, ctx: { params: Promise<{ slug: string; file: string }> }) {
  const { slug, file } = await ctx.params;
  const fileId = req.nextUrl.searchParams.get("fileId") || "";
  if (!fileId) return NextResponse.json({ error: "Не указан холст" }, { status: 400 });
  const guard = await canvasFileGuard(req, fileId, "viewer");
  if (!guard.ok) return guard.res;
  await loadBuiltinCatalog();
  const hit = findBuiltinFile(slug, file);
  if (!hit) return NextResponse.json({ error: "Шрифт не найден" }, { status: 404 });
  let abs = "";
  try {
    abs = fontsourceAbs(hit.slug, hit.file);
    const st = await stat(/* turbopackIgnore: true */ abs);
    const body = Readable.toWeb(createReadStream(/* turbopackIgnore: true */ abs)) as ReadableStream;
    const type = hit.file.endsWith(".woff2") ? "font/woff2" : "font/woff";
    return new NextResponse(body, {
      status: 200,
      headers: {
        "Content-Type": type,
        "Content-Length": String(st.size),
        "Cache-Control": CACHE,
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return NextResponse.json({ error: "Шрифт не найден" }, { status: 404 });
  }
}
