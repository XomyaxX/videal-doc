/**
 * Снимок дизайн-файла (engine=yjs) для пакета export-import: doc.bin → RawDoc {nodes} (INTEGRATION.md §4).
 * Y.Text → { text, runs } через deltaToRuns пакета 0.1.1 (ключи Partial<style>, UTF-16, embed = 1). Только сервер.
 * Сервер читает doc.bin сам (deltaToRuns пакета export-import 0.1.1: UTF-16, embed = U+FFFC), семантика совпадает
 * с nodeToSnapshot modules/realtime (tgz 1687828d…e078667, раунд 2c: toDelta, U+FFFC, TextStyle, layout.align {main,cross}).
 */
import "server-only";
import * as Y from "yjs";
import { prisma } from "@/lib/prisma";
import { readStoredFile } from "@/lib/files";
import { CanvasError, getCanvasFile, readBinFile, relBinPath } from "@/lib/canvas";
import { type RawDoc, type ResolveAsset } from "@videal-doc/canvas-export-import";
import { assignTextWithUnits } from "@/lib/canvas-design/fonts/metrics";

export async function loadRawDoc(fileId: string): Promise<{ doc: RawDoc; title: string; version: number }> {
  const row = await getCanvasFile(fileId);
  if (row.engine !== "yjs") throw new CanvasError(409, "Экспорт/импорт пакета — только для дизайн-файлов (engine=yjs)");
  const ydoc = new Y.Doc();
  Y.applyUpdate(ydoc, await readBinFile(row.docPath || relBinPath(fileId)));
  const nodes: Record<string, unknown> = {};
  ydoc.getMap<unknown>("nodes").forEach((v, id) => {
    if (!(v instanceof Y.Map)) return;
    const n = v.toJSON() as Record<string, unknown>;
    const t = v.get("text");
    if (t instanceof Y.Text) assignTextWithUnits(n, t.toDelta());
    nodes[id] = n;
  });
  ydoc.destroy();
  return { doc: { nodes }, title: row.title, version: row.version };
}

/** assetId = CanvasAsset.id (SCHEMA §2.2 Q3) этого файла → байты превью (≤1600 px) или оригинала. */
export function assetResolverFor(fileId: string, opts: { original?: boolean } = {}): ResolveAsset {
  return async (assetId: string) => {
    const a = await prisma.canvasAsset.findFirst({ where: { id: assetId, fileId } });
    if (!a) return null;
    const id = !opts.original && a.previewStoredFileId ? a.previewStoredFileId : a.storedFileId;
    // Экспорт держит байты в памяти: файлы больше 64 МБ (большие оригиналы/видео без постера) пропускаем.
    const rec = await prisma.storedFile.findUnique({ where: { id }, select: { size: true } });
    if (!rec || rec.size > 64 * 1024 * 1024) return null;
    const stored = await readStoredFile(id);
    if (!stored) return null;
    return { bytes: new Uint8Array(stored.buffer), mime: stored.rec.mimeType, width: a.width, height: a.height };
  };
}
