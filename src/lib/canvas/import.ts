/**
 * Импорт SVG/PDF в дизайн-файл (engine=yjs) через @videal-doc/canvas-export-import (INTEGRATION.md §4).
 * Сервер: санитайзер/разбор → картинки через uploadCanvasAsset (files.ts: MIME + магические байты, лимит CANVAS_MAX_IMAGE_MB)
 * → временные assetId заменяются на CanvasAsset.id → узлы отдаются клиенту, клиент вставляет их в свой Y.Doc
 * одной транзакцией (undo, обычное автосохранение) и сам пересчитывает index корней относительно соседей.
 * Транспорт клиенту: поля узла + text/runs отдельно; в Y.Map runs не кладутся (SCHEMA §2.3 «Обратная запись»).
 */
import "server-only";
import { importSvg, toRawNodeParts, type SceneNode } from "@videal-doc/canvas-export-import";
// Node 20 (51): importPdf (/node, pdfjs + @napi-rs/canvas + jsdom) — в воркере сайдкара на Node 24.
import { callCanvasWorker } from "@/lib/canvas-worker";
import { CanvasError, getCanvasFile } from "@/lib/canvas";
import { uploadCanvasAsset } from "@/lib/canvas-assets";
import { newId } from "@/lib/canvas-ydoc";
import type { SessionUser } from "@/lib/types";

export const SVG_IMPORT_MAX = 2 * 1024 * 1024;
export const PDF_IMPORT_MAX = 50 * 1024 * 1024;

type Imported = { nodes: Record<string, Record<string, unknown>>; rootIds: string[]; warnings: string[] };

/**
 * SceneNode пакета → каноничный raw (SCHEMA §2.1/§2.3) через toRawNodeParts (0.1.1): fields без text/runs,
 * текст отдельно — клиент пишет его в Y.Text (applyRunsToYText). Обходов 0.1.0 (indexAt, imageFit) больше нет.
 */
function toTransport(nodes: Record<string, SceneNode>) {
  const out: Record<string, Record<string, unknown>> = {};
  for (const [id, n] of Object.entries(nodes)) {
    const parts = toRawNodeParts(n);
    out[id] = parts.text ? { ...parts.fields, text: parts.text.text, runs: parts.text.runs } : { ...parts.fields };
  }
  return out;
}

async function finish(
  user: SessionUser,
  fileId: string,
  res: { nodes: Record<string, SceneNode>; assets: { assetId: string; mime: string; bytes: Uint8Array; width: number; height: number }[]; warnings: string[] },
  rootIds: string[],
): Promise<Imported> {
  const map = new Map<string, string>();
  for (const a of res.assets) {
    const saved = await uploadCanvasAsset(user, fileId, { buffer: Buffer.from(a.bytes), name: `import-${a.assetId}`, type: a.mime });
    map.set(a.assetId, saved.id);
  }
  const nodes = toTransport(res.nodes);
  for (const n of Object.values(nodes)) {
    if (typeof n.assetId === "string" && map.has(n.assetId)) n.assetId = map.get(n.assetId);
    if (Array.isArray(n.fills)) {
      for (const f of n.fills as Record<string, unknown>[]) if (typeof f.assetId === "string" && map.has(f.assetId)) f.assetId = map.get(f.assetId);
    }
  }
  return { nodes, rootIds, warnings: res.warnings };
}

export async function importSvgToDesign(user: SessionUser, fileId: string, bytes: Uint8Array, opts: { parentId: string; x: number; y: number; name?: string }) {
  if ((await getCanvasFile(fileId)).engine !== "yjs") throw new CanvasError(409, "Импорт — только в дизайн-файл");
  if (bytes.byteLength > SVG_IMPORT_MAX) throw new CanvasError(413, "SVG больше 2 МБ");
  let r;
  try {
    r = importSvg(bytes, { parentId: opts.parentId, x: opts.x, y: opts.y, idGenerator: newId, name: opts.name, maxBytes: SVG_IMPORT_MAX });
  } catch (e) {
    // техническая причина — в лог сервера, пользователю — понятный текст (UX-смоук P2-04)
    console.warn(`[canvas] импорт SVG в ${fileId} отклонён:`, (e as Error).message);
    throw new CanvasError(400, "Не удалось прочитать SVG: файл повреждён или это не SVG. Сохраните его заново (например, из Figma или Illustrator) и попробуйте ещё раз.");
  }
  return finish(user, fileId, r, [r.rootId]);
}

export async function importPdfToDesign(user: SessionUser, fileId: string, bytes: Uint8Array, opts: { parentId: string; x: number; y: number; name?: string }) {
  if ((await getCanvasFile(fileId)).engine !== "yjs") throw new CanvasError(409, "Импорт — только в дизайн-файл");
  if (bytes.byteLength > PDF_IMPORT_MAX) throw new CanvasError(413, "PDF больше 50 МБ");
  let r;
  try {
    // scale 1: 1 pt = 1 px растра — укладывается в лимит фото (CANVAS_MAX_IMAGE_MB) на страницу
    // id узлов генерирует воркер тем же алгоритмом, что newId (canvas-ydoc.ts).
    r = await callCanvasWorker<{ nodes: Record<string, SceneNode>; assets: { assetId: string; mime: string; bytes: Uint8Array; width: number; height: number }[]; warnings: string[]; frameIds: string[] }>(
      "import-pdf",
      { bytes, opts: { parentId: opts.parentId, x: opts.x, y: opts.y, name: opts.name, scale: 1.5, maxPages: 50 } },
      180_000,
    );
  } catch (e) {
    if (e instanceof CanvasError) throw e;
    if ((e as { code?: unknown }).code === "WORKER_UNAVAILABLE") throw new CanvasError(503, (e as Error).message);
    console.warn(`[canvas] импорт PDF в ${fileId} отклонён:`, (e as Error).message);
    throw new CanvasError(400, "Не удалось прочитать PDF: файл повреждён или защищён паролем. Откройте его в просмотрщике, сохраните копию и попробуйте ещё раз.");
  }
  return finish(user, fileId, r, r.frameIds);
}
