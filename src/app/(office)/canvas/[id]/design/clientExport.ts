/**
 * Экспорт PNG/SVG в браузере (SCHEMA §4: «PNG/SVG на клиенте») — тем же пакетом export-import, что и сервер:
 * Y.Doc → RawDoc (deltaToRuns) → renderSvg (картинки — data URL через prefetchAssets) → PNG рисованием SVG в canvas.
 * Работает и в режиме просмотра, и при живом WS (берёт текущее состояние вкладки, а не doc.bin).
 */
import * as Y from "yjs";
import { prefetchAssets, renderSvg, type RawDoc } from "@videal-doc/canvas-export-import";
// [grok-E] begin
import { embedClientFonts } from "./fonts/embedClient";
import { assignTextWithUnits } from "@/lib/canvas-design/fonts/metrics";
import { prepareExportDoc } from "@/lib/canvas-design/fonts/basics";
import { injectSvgTextExtras } from "@/lib/canvas-design/fonts/details";
// [grok-E] end
import { exportSubset, selectionPad } from "@/lib/canvas/export-pad";
import { sliceExport } from "@/lib/canvas-design/view-proto/slice-doc";

export function rawFromYDoc(doc: Y.Doc): RawDoc {
  const nodes: Record<string, unknown> = {};
  doc.getMap<unknown>("nodes").forEach((v, id) => {
    if (!(v instanceof Y.Map)) return;
    const n = v.toJSON() as Record<string, unknown>;
    const t = v.get("text");
    if (t instanceof Y.Text) assignTextWithUnits(n, t.toDelta());
    nodes[id] = n;
  });
  return { nodes } as RawDoc;
}

export type ExportTarget = { rootId?: string; nodeIds?: string[] };

async function svgOf(canvasId: string, doc: Y.Doc, t: ExportTarget, background: string | null) {
  const raw = rawFromYDoc(doc);
  // QA C-3…C-5: срезы скрыты, подложка секций, срез — временный фрейм только с тем, что в него попадает
  const plan = sliceExport(raw.nodes as Record<string, unknown>, t);
  const nodes = plan.nodes;
  const aimed = plan.goal;
  const hidden = { nodes };
  const resolver = await prefetchAssets(
    hidden,
    async (assetId: string) => {
      const res = await fetch(`/api/canvas/${canvasId}/assets/${encodeURIComponent(assetId)}`);
      if (!res.ok) return null;
      const blob = await res.blob();
      let width = 0;
      let height = 0;
      try {
        const bmp = await createImageBitmap(blob);
        width = bmp.width;
        height = bmp.height;
        bmp.close();
      } catch {
        /* размеры не обязательны */
      }
      return { bytes: new Uint8Array(await blob.arrayBuffer()), mime: blob.type || "image/png", width, height };
    },
    aimed.nodeIds ?? (aimed.rootId ? [aimed.rootId] : undefined),
  );
  // QA P2-14: поля под тень/размытие — иначе SVG/PNG режутся по рамке объекта (у среза C — точная рамка, без полей)
  // C-10: у выделения с текстом поля и под выносные глифы (Lobster: точки Ё, хвост Л), как у PDF (N1)
  const padding = plan.sliceId ? 0 : selectionPad(nodes, aimed);
  const rendered = renderSvg(prepareExportDoc(hidden as RawDoc), {
    rootId: aimed.rootId,
    nodeIds: aimed.nodeIds,
    background,
    assetResolver: resolver,
    xmlDeclaration: true,
    ...(padding > 0 ? { padding } : {}),
  });
  // [grok-E] begin
  const painted = injectSvgTextExtras(rendered.svg, nodes);
  const fonted = await embedClientFonts(painted, exportSubset(nodes, aimed), canvasId).catch(() => painted);
  // [grok-E] end
  return { ...rendered, svg: fonted };
}

export async function exportSvgBlob(canvasId: string, doc: Y.Doc, t: ExportTarget) {
  const r = await svgOf(canvasId, doc, t, null);
  return new Blob([r.svg], { type: "image/svg+xml" });
}

export async function exportPngBlob(canvasId: string, doc: Y.Doc, t: ExportTarget, scale: number) {
  const r = await svgOf(canvasId, doc, t, null);
  const sideW = r.width;
  const sideH = r.height;
  const w = Math.max(1, Math.round(sideW * scale));
  const h = Math.max(1, Math.round(sideH * scale));
  if (w > 16384 || h > 16384) throw new Error("PNG больше 16384 px по стороне — уменьшите масштаб");
  const url = URL.createObjectURL(new Blob([r.svg], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    img.decoding = "async";
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("SVG не отрисовался"));
      img.src = url;
    });
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    c.getContext("2d")!.drawImage(img, 0, 0, w, h);
    return await new Promise<Blob>((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error("PNG не собрался"))), "image/png"));
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function download(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name.replace(/[\\/:*?"<>|]+/g, "_");
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
