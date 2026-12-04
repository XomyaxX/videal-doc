import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { saveUpload } from "@/lib/files";
import { adoptUpload, CRM_INMEM_MAX_BYTES, crmMaxUploadBytes, finishUpload, readStoredFileSmall, receiveChunk, uploadErrorStatus, type AssembledUpload } from "@/lib/big-upload";
import { requireMeetAccess } from "@/lib/meet";
import { needsGlbPreview, storeGlbPreview } from "@/lib/glb-convert";

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Нужно войти" }, { status: 401 });
  const { id } = await ctx.params;
  const meet = await requireMeetAccess(session.user, id);
  if (!meet) return NextResponse.json({ error: "Нет совещания" }, { status: 404 });
  if (meet.authorId !== session.user.id) return NextResponse.json({ error: "Файлы добавляет ведущий" }, { status: 403 });
  const settings = await prisma.appSettings.findUnique({ where: { id: "default" } });
  const maxBytes = Math.max(settings?.maxUploadMb || 32, 512) * 1024 * 1024; // одним POST — как раньше
  const bigMax = crmMaxUploadBytes(settings, 512); // кусками — CRM_MAX_UPLOAD_MB (5 ГБ)
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Нет файла" }, { status: 400 });
  const originalName = String(form.get("name") || file.name || "file.pdf").slice(0, 200);
  const chunkTotal = Math.max(1, Number(form.get("chunkTotal") || 1) || 1);
  const chunkIndex = Number(form.get("chunkIndex") || 0);
  try {
    if (chunkTotal > 1) {
      // До 5 ГБ кусками ≤ 16 МБ: поток в FILE_ROOT/tmp-meet (/srv), без сборки из .part и без копии (big-upload).
      let u: AssembledUpload | null = null;
      try {
        u = await receiveChunk({ userId: session.user.id, form, maxBytes: bigMax, subdir: "tmp-meet", chunkField: "file" });
        if (!u) return NextResponse.json({ ok: true, chunk: chunkIndex });
        const saved = await adoptUpload({ ...u, type: u.type || file.type || "application/pdf" }, { originalName, userId: session.user.id });
        await prisma.meetingFile.create({ data: { meetingId: id, fileId: saved.id, previewFileId: "" } });
        if (needsGlbPreview(originalName) && u.size <= CRM_INMEM_MAX_BYTES) {
          const small = await readStoredFileSmall(saved.id);
          const previewFileId = small
            ? await storeGlbPreview({ buffer: small.buffer, originalName, userId: session.user.id, maxBytes })
            : "";
          if (previewFileId) {
            await prisma.meetingFile.updateMany({ where: { meetingId: id, fileId: saved.id }, data: { previewFileId } });
          }
        }
        return NextResponse.json({ id: saved.id, name: saved.originalName, mime: saved.mimeType, size: u.size });
      } catch (e) {
        return NextResponse.json({ error: e instanceof Error ? e.message : "Ошибка" }, { status: uploadErrorStatus(e) });
      } finally {
        await finishUpload(u);
      }
    }
    const buffer = Buffer.from(await file.arrayBuffer());
    const saved = await saveUpload({
      buffer,
      originalName,
      declaredMime: file.type || "application/pdf",
      userId: session.user.id,
      maxBytes,
    });
    await prisma.meetingFile.create({ data: { meetingId: id, fileId: saved.id, previewFileId: "" } });
    void storeGlbPreview({
      buffer,
      originalName,
      userId: session.user.id,
      maxBytes,
    }).then((previewFileId) => {
      if (!previewFileId) return;
      return prisma.meetingFile.updateMany({ where: { meetingId: id, fileId: saved.id }, data: { previewFileId } });
    });
    return NextResponse.json({ id: saved.id, name: saved.originalName, mime: saved.mimeType, size: saved.size });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Ошибка" }, { status: 400 });
  }
}
