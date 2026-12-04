import { mkdir, rm, writeFile } from "fs/promises";
import path from "path";
import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { auditRemote, auditRequestIp } from "@/lib/audit";
import { crmMaxUploadBytes } from "@/lib/big-upload";
import { assemblePartFiles, assertInside, fileRoot, pruneTmpUploads } from "@/lib/files";
import { maxUploadBytes, previewRestore } from "@/lib/restore-v2/server";
import { relatedRestoreEnabled, restoreAccess } from "@/lib/data-related-restore";
import { blockedName, canWorkData, normalizeRel, placeUpload, safeDataName } from "@/lib/share-data";

export const maxDuration = 600;

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session || !canWorkData(session.user)) {
    return NextResponse.json({ error: "Писать в Data нельзя" }, { status: 403 });
  }
  const form = await req.formData();
  const relatedRestore = String(form.get("relatedRestore") || "") === "1";
  if (relatedRestore) {
    // «Вернуть архив»: флаг DATA_RELATED_RESTORE, круг DATA_RELATED_RESTORE_SCOPE, право data.work, активная учётка —
    // до записи первого куска на диск.
    const acc = restoreAccess(session.user);
    if (!acc.apply) return NextResponse.json({ error: acc.reason, disabled: !relatedRestoreEnabled() }, { status: 403 });
  }
  const uploadId = String(form.get("uploadId") || "").replace(/[^a-zA-Z0-9_-]/g, "");
  const chunkIndex = Number(form.get("chunkIndex"));
  const chunkTotal = Number(form.get("chunkTotal"));
  let fileName = "";
  try {
    fileName = safeDataName(String(form.get("fileName") || "file"));
  } catch {
    return NextResponse.json({ error: "Пустое имя файла" }, { status: 400 });
  }
  const chunk = form.get("chunk");
  if (!uploadId || !(chunk instanceof File) || chunk.size === 0) {
    return NextResponse.json({ error: "Нет куска" }, { status: 400 });
  }
  // Возврат архива: до DATA_RESTORE_MAX_UPLOAD_GB (по умолчанию 20 ГБ) кусками по 4 МБ; обычная загрузка — до 1400 кусков (5 ГБ, crm-attach-5gb).
  const maxChunks = relatedRestore ? Math.ceil(maxUploadBytes() / (4 * 1024 * 1024)) + 1 : 1400;
  if (!Number.isFinite(chunkIndex) || chunkIndex < 0 || chunkIndex >= chunkTotal || chunkTotal > maxChunks) {
    return NextResponse.json({ error: "Неверный кусок" }, { status: 400 });
  }
  if (blockedName(fileName)) {
    return NextResponse.json({ error: "Этот тип нельзя загрузить" }, { status: 400 });
  }
  void pruneTmpUploads("tmp-data");
  const dir = assertInside(fileRoot(), path.join(/* turbopackIgnore: true */ fileRoot(), "tmp-data", uploadId));
  await mkdir(dir, { recursive: true });
  const part = assertInside(dir, path.join(dir, `${String(chunkIndex).padStart(5, "0")}.part`));
  await writeFile(/* turbopackIgnore: true */ part, Buffer.from(await chunk.arrayBuffer()));
  if (chunkIndex < chunkTotal - 1) {
    return NextResponse.json({ ok: true, chunk: chunkIndex });
  }
  const settings = await prisma.appSettings.findUnique({ where: { id: "default" } });
  const maxBytes = relatedRestore
    ? maxUploadBytes()
    : crmMaxUploadBytes(settings, 1024); // CRM_MAX_UPLOAD_MB (5 ГБ на 51), иначе как раньше
  const destDir = String(form.get("dir") || "");
  try {
    const assembled = await assemblePartFiles(dir, chunkTotal, maxBytes);
    if (relatedRestore) {
      let rootRel = "";
      try {
        rootRel = normalizeRel(String(form.get("rootRel") || ""));
      } catch {
        return NextResponse.json({ error: "Некорректный путь" }, { status: 400 });
      }
      if (!rootRel) return NextResponse.json({ error: "Нет файла" }, { status: 400 });
      // v2: только разбор и превью — в Data ничего не пишется до «Применить».
      const preview = await previewRestore({ zipAbs: assembled.path, zipName: fileName, rootRel, user: session.user });
      await auditRemote({
        user: session.user,
        action: "data.related.restore.preview",
        entity: "data",
        entityId: rootRel.slice(0, 200),
        details: `${rootRel} zip=${preview.archive.sha256.slice(0, 16)} files=${preview.archive.files} run=${preview.runId}`,
        ip: auditRequestIp(req),
        throttle: false,
      });
      return NextResponse.json(preview);
    }
    const rel = await placeUpload(destDir, fileName, assembled.path);
    await auditRemote({
      user: session.user,
      action: "data.file.put",
      entity: "data",
      entityId: rel.slice(0, 200),
      details: rel,
      ip: auditRequestIp(req),
      throttle: false,
    });
    return NextResponse.json({ ok: true, rel });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Ошибка" }, { status: 400 });
  } finally {
    await rm(/* turbopackIgnore: true */ dir, { recursive: true, force: true });
  }
}
