import { readFile } from "fs/promises";
import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { requireMember, saveEncryptedBlob, saveEncryptedBlobFromPath } from "@/lib/chat-server";
import { rateLimit } from "@/lib/login-guard";
import { convertToGlb, needsGlbPreview } from "@/lib/glb-convert";
import { CRM_INMEM_MAX_BYTES, crmMaxUploadBytes, finishUpload, receiveChunk, uploadErrorStatus, type AssembledUpload } from "@/lib/big-upload";

async function attachGlbPreview(opts: {
  chatId: string;
  userId: string;
  blobId: string;
  buffer: Buffer;
  originalName: string;
  maxBytes: number;
}) {
  try {
    const glb = await convertToGlb(opts.buffer, opts.originalName);
    if (!glb) return;
    const prev = await saveEncryptedBlob({
      chatId: opts.chatId,
      userId: opts.userId,
      buffer: glb,
      maxBytes: Math.max(opts.maxBytes, glb.length + 1024),
      mime: "model/gltf-binary",
      originalName: "preview.glb",
    });
    await prisma.chatBlob.update({ where: { id: opts.blobId }, data: { previewId: prev.id } });
  } catch (e) {
    console.error("chat-glb-preview", opts.originalName, e);
  }
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Нужно войти" }, { status: 401 });
  const { id } = await ctx.params;
  const member = await requireMember(session.user, id);
  if (!member || !member.canWrite) return NextResponse.json({ error: "Нет чата" }, { status: 404 });
  const settings = await prisma.appSettings.findUnique({ where: { id: "default" } });
  const maxBytes = Math.max(settings?.maxUploadMb || 32, 512) * 1024 * 1024; // одним POST — как раньше
  const bigMax = crmMaxUploadBytes(settings, 512); // кусками — CRM_MAX_UPLOAD_MB (5 ГБ)
  const form = await req.formData();
  const file = form.get("file") || form.get("blob");
  if (!(file instanceof File)) return NextResponse.json({ error: "Нет файла" }, { status: 400 });
  const originalName = String(form.get("name") || file.name || "file").slice(0, 200);
  const chunkTotal = Math.max(1, Number(form.get("chunkTotal") || 1) || 1);
  const chunkIndex = Number(form.get("chunkIndex") || 0);
  // Лимит — на новые файлы (первый кусок), а не на каждый кусок: 5 ГБ = 320 кусков по 16 МБ.
  if (chunkIndex === 0 && !rateLimit(`chat-blob:${session.user.id}`, 80, 60 * 1000)) {
    return NextResponse.json({ error: "Слишком много файлов. Подождите минуту." }, { status: 429 });
  }
  try {
    if (chunkTotal > 1) {
      // До 5 ГБ кусками ≤ 16 МБ: поток в FILE_ROOT/tmp-chat (/srv), затем шифрование потоком (AES-GCM) — в памяти только кусок.
      let u: AssembledUpload | null = null;
      try {
        u = await receiveChunk({ userId: session.user.id, form, maxBytes: bigMax, subdir: "tmp-chat", chunkField: "file" });
        if (!u) return NextResponse.json({ ok: true, chunk: chunkIndex });
        const saved = await saveEncryptedBlobFromPath({
          chatId: id,
          userId: session.user.id,
          srcPath: u.path,
          size: u.size,
          maxBytes: bigMax,
          mime: file.type || u.type,
          originalName,
        });
        if (needsGlbPreview(originalName) && u.size <= CRM_INMEM_MAX_BYTES) {
          const full = await readFile(/* turbopackIgnore: true */ u.path);
          await attachGlbPreview({ chatId: id, userId: session.user.id, blobId: saved.id, buffer: full, originalName, maxBytes });
        }
        const fresh = await prisma.chatBlob.findUnique({ where: { id: saved.id }, select: { previewId: true } });
        return NextResponse.json({ id: saved.id, size: u.size, mime: saved.mime, originalName: saved.originalName, previewId: fresh?.previewId || "" });
      } catch (e) {
        return NextResponse.json({ error: e instanceof Error ? e.message : "Ошибка" }, { status: uploadErrorStatus(e) });
      } finally {
        await finishUpload(u);
      }
    }
    const buffer = Buffer.from(await file.arrayBuffer());
    const saved = await saveEncryptedBlob({
      chatId: id,
      userId: session.user.id,
      buffer,
      maxBytes,
      mime: file.type,
      originalName,
    });
    await attachGlbPreview({
      chatId: id,
      userId: session.user.id,
      blobId: saved.id,
      buffer,
      originalName,
      maxBytes,
    });
    const fresh = await prisma.chatBlob.findUnique({ where: { id: saved.id }, select: { previewId: true } });
    return NextResponse.json({
      id: saved.id,
      size: saved.size,
      mime: saved.mime,
      originalName: saved.originalName,
      previewId: fresh?.previewId || "",
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Ошибка" }, { status: 400 });
  }
}
