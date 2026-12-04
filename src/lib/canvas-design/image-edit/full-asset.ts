import path from "path";
import { stat as statFile } from "fs/promises";
import { prisma } from "@/lib/prisma";
import { CanvasError, getCanvasFile } from "@/lib/canvas";
import { isAssetKey } from "@/lib/canvas-assets";
import { assertInside, fileRoot } from "@/lib/files";
import { editSourceStoredId } from "./edit-doc";

/** Полный файл холста для редактора (storedFileId), без превью и без HEIC-оригинала. */
export async function openCanvasAssetFull(canvasId: string, key: string) {
  await getCanvasFile(canvasId);
  if (!isAssetKey(key)) throw new CanvasError(404, "Фото не найдено");
  const asset =
    (await prisma.canvasAsset.findUnique({ where: { fileId_assetKey: { fileId: canvasId, assetKey: key } } })) ??
    (await prisma.canvasAsset.findFirst({ where: { id: key, fileId: canvasId } }));
  if (!asset) throw new CanvasError(404, "Фото не найдено");
  const storedId = editSourceStoredId(asset);
  const rec = await prisma.storedFile.findUnique({ where: { id: storedId } });
  if (!rec || rec.path.includes("..") || path.isAbsolute(rec.path)) throw new CanvasError(404, "Файл фото пропал с диска");
  const abs = assertInside(fileRoot(), path.join(/* turbopackIgnore: true */ fileRoot(), rec.path));
  const st = await statFile(/* turbopackIgnore: true */ abs).catch(() => null);
  if (!st) throw new CanvasError(404, "Файл фото пропал с диска");
  return { abs, size: st.size, mime: rec.mimeType || "application/octet-stream", name: rec.originalName || "photo", width: asset.width, height: asset.height };
}
