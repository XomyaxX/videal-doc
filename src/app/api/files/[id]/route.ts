import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { auditRemote, auditRequestIp } from "@/lib/audit";
import { canReadStoredFile, readStoredFile } from "@/lib/files";
import { filePreviewPngs } from "@/lib/pdf/raster";
import { stat } from "fs/promises";
import { readStoredFileSmall, storedFileAbs } from "@/lib/big-upload";
import { streamFileResponse } from "@/lib/stream-file";

const STREAM_FROM_BYTES = 64 * 1024 * 1024;

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return new NextResponse("Нужно войти", { status: 401 });
  const { id } = await params;
  if (!(await canReadStoredFile(session.user, id))) {
    return new NextResponse("Нет права", { status: 403 });
  }
  const preview = req.nextUrl.searchParams.get("preview") === "1";
  // Большие вложения (> 64 МБ, до 5 ГБ) — потоком с Range, без чтения в память и без превью PDF/картинок.
  const meta = await prisma.storedFile.findUnique({ where: { id } });
  if (!meta) return new NextResponse("Файл не найден", { status: 404 });
  const abs = await storedFileAbs(meta);
  const st = abs ? await stat(/* turbopackIgnore: true */ abs).catch(() => null) : null;
  if (!st) return new NextResponse("Файл не найден на диске", { status: 404 });
  if (abs && st && st.size > STREAM_FROM_BYTES) {
    await auditRemote({ user: session.user, action: preview ? "file.view" : "file.download", entity: "file", entityId: id, details: meta.originalName, ip: auditRequestIp(req) });
    if (preview) {
      // Превью большого файла: только готовый GLB-сайдкар (3D); картинки/PDF такого размера не растрируем — 204, интерфейс покажет значок.
      const sidecar =
        (await prisma.meetingFile.findFirst({ where: { fileId: id, previewFileId: { not: "" } }, select: { previewFileId: true } })) ||
        (await prisma.libraryFile.findFirst({ where: { fileId: id, previewFileId: { not: "" } }, select: { previewFileId: true } })) ||
        (await prisma.prodChatFile.findFirst({ where: { fileId: id, previewFileId: { not: "" } }, select: { previewFileId: true } }));
      const glb = sidecar?.previewFileId ? await readStoredFileSmall(sidecar.previewFileId) : null;
      if (!glb) return new NextResponse(null, { status: 204 });
      return new NextResponse(new Uint8Array(glb.buffer), { headers: { "Content-Type": "model/gltf-binary", "Cache-Control": "private, max-age=3600" } });
    }
    return streamFileResponse(abs, st.size, {
      "Content-Type": meta.mimeType,
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(meta.originalName)}`,
      "Cache-Control": "private, max-age=3600",
    }, req.headers.get("range"));
  }
  const file = await readStoredFile(id);
  if (!file) return new NextResponse("Файл не найден", { status: 404 });
  await auditRemote({
    user: session.user,
    action: preview ? "file.view" : "file.download",
    entity: "file",
    entityId: id,
    details: file.rec.originalName,
    ip: auditRequestIp(req),
  });
  if (preview) {
    const sidecar =
      (await prisma.meetingFile.findFirst({ where: { fileId: id, previewFileId: { not: "" } }, select: { previewFileId: true } })) ||
      (await prisma.libraryFile.findFirst({ where: { fileId: id, previewFileId: { not: "" } }, select: { previewFileId: true } })) ||
      (await prisma.prodChatFile.findFirst({ where: { fileId: id, previewFileId: { not: "" } }, select: { previewFileId: true } }));
    if (sidecar?.previewFileId) {
      const glb = await readStoredFile(sidecar.previewFileId);
      if (glb) {
        return new NextResponse(new Uint8Array(glb.buffer), {
          headers: {
            "Content-Type": "model/gltf-binary",
            "Cache-Control": "private, max-age=3600",
          },
        });
      }
    }
    const pages = await filePreviewPngs({
      buffer: file.buffer,
      mimeType: file.rec.mimeType,
      originalName: file.rec.originalName,
    });
    if (pages[0]) {
      return new NextResponse(new Uint8Array(pages[0].buffer), {
        headers: {
          "Content-Type": pages[0].mime,
          "Cache-Control": "private, max-age=3600",
        },
      });
    }
  }
  return new NextResponse(new Uint8Array(file.buffer), {
    headers: {
      "Content-Type": file.rec.mimeType,
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(file.rec.originalName)}`,
      "Cache-Control": "private, max-age=3600",
    },
  });
}
