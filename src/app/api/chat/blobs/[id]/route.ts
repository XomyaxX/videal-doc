import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { readEncryptedBlob, requireMember } from "@/lib/chat-server";
import { isInlineSafeMime, isSvgName, isValidPdf, normalizeMime } from "@/lib/chat-inline-mime";
import { stat } from "fs/promises";
import path from "path";
import { prisma } from "@/lib/prisma";
import { assertInside, fileRoot } from "@/lib/files";
import { getChatDek } from "@/lib/chat-key";
import { decryptBlobRange, decryptBlobStream, parseRange, toWeb } from "@/lib/chat-blob-stream";

const STREAM_FROM_BYTES = 64 * 1024 * 1024;

async function streamBlob(req: NextRequest, rec: { mime: string; originalName: string; iv: string }, abs: string, size: number) {
  const dek = await getChatDek();
  const rawMime = normalizeMime(rec.mime);
  const name = rec.originalName || "file";
  // Большой файл: inline только для безопасных типов (видео/аудио/картинки), PDF — по MIME (без чтения содержимого).
  const effMime = rawMime;
  const inline = effMime === "application/pdf" || (isInlineSafeMime(effMime) && !isSvgName(name));
  const mime = inline ? effMime : "application/octet-stream";
  const headers: Record<string, string> = {
    "Content-Type": mime,
    "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="file"; filename*=UTF-8''${encodeURIComponent(name)}`,
    "Cache-Control": "private, max-age=60, must-revalidate",
    "X-Content-Type-Options": "nosniff",
    "Accept-Ranges": "bytes",
    ...(mime === "application/pdf" ? {} : { "Content-Security-Policy": "sandbox; default-src 'none'" }),
  };
  const r = parseRange(req.headers.get("range"), size);
  if (r === "bad") return new NextResponse(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${size}` } });
  if (r) {
    return new NextResponse(toWeb(decryptBlobRange(dek, rec.iv, abs, r.start, r.end)), {
      status: 206,
      headers: { ...headers, "Content-Range": `bytes ${r.start}-${r.end}/${size}`, "Content-Length": String(r.end - r.start + 1) },
    });
  }
  return new NextResponse(toWeb(decryptBlobStream(dek, rec.iv, abs)), { status: 200, headers: { ...headers, "Content-Length": String(size) } });
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return new NextResponse("Нужно войти", { status: 401 });
  const { id } = await ctx.params;
  // Большие вложения (> 64 МБ, до 5 ГБ) — потоком с расшифровкой и Range, без чтения в память.
  const meta = await prisma.chatBlob.findUnique({ where: { id } });
  if (!meta) return new NextResponse("Нет файла", { status: 404 });
  const metaMember = await requireMember(session.user, meta.chatId);
  if (!metaMember) return new NextResponse("Нет права", { status: 403 });
  if (req.nextUrl.searchParams.get("preview") !== "1" && meta.iv && !meta.path.includes("..") && !path.isAbsolute(meta.path)) {
    const abs = assertInside(fileRoot(), path.join(/* turbopackIgnore: true */ fileRoot(), meta.path));
    const st = await stat(/* turbopackIgnore: true */ abs).catch(() => null);
    if (st && st.size > STREAM_FROM_BYTES) return streamBlob(req, meta, abs, st.size);
  }
  const file = await readEncryptedBlob(id);
  if (!file) return new NextResponse("Нет файла", { status: 404 });
  if (req.nextUrl.searchParams.get("preview") === "1") {
    if (!file.rec.previewId) return new NextResponse(null, { status: 204 });
    const glb = await readEncryptedBlob(file.rec.previewId);
    if (!glb) return new NextResponse(null, { status: 204 });
    return new NextResponse(new Uint8Array(glb.buffer), {
      headers: {
        "Content-Type": "model/gltf-binary",
        "Cache-Control": "private, max-age=60, must-revalidate",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "sandbox; default-src 'none'",
      },
    });
  }
  const rawMime = normalizeMime(file.rec.mime);
  const name = file.rec.originalName || "file";
  const pdf = isValidPdf(rawMime, name, file.buffer);
  // PDF с битым/неверным MIME: подменяем на application/pdf только если содержимое — PDF.
  const effMime = pdf ? "application/pdf" : rawMime;
  const inline = pdf || (effMime !== "application/pdf" && isInlineSafeMime(effMime) && !isSvgName(name));
  const mime = inline ? effMime : "application/octet-stream";
  const disp = inline ? "inline" : "attachment";
  return new NextResponse(new Uint8Array(file.buffer), {
    headers: {
      "Content-Type": mime,
      "Content-Disposition": `${disp}; filename="file"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "Cache-Control": "private, max-age=60, must-revalidate",
      "X-Content-Type-Options": "nosniff",
      // PDF-просмотрщик Chrome не работает под CSP sandbox; PDF и так изолирован встроенным вьюером.
      ...(mime === "application/pdf" ? {} : { "Content-Security-Policy": "sandbox; default-src 'none'" }),
    },
  });
}
