/**
 * Выгрузка по плану export-spec: один файл или ZIP, копирование PNG/SVG в буфер.
 * QA C-1: PDF настройки — серверный векторный PDF (текст, встроенные шрифты), как быстрая кнопка «PDF»; срез — по своей рамке.
 */
import type * as Y from "yjs";
import type { NodeIndex } from "@/lib/canvas-ydoc";
import { download, exportPngBlob, exportSvgBlob, type ExportTarget } from "../clientExport";
import {
  copyTarget,
  isValidSvg,
  planExport,
  svgSized,
  type ExportCommand,
  type ExportNodeInfo,
} from "@/lib/canvas-design/view-proto/export-spec";
import { zipFiles } from "@/lib/canvas-design/view-proto/zip-pack";
import { pdfBodyFor } from "@/lib/canvas-design/view-proto/slice-doc";

function nodesOf(ix: NodeIndex): ExportNodeInfo[] {
  return Object.values(ix.byId).map((n) => ({
    id: n.id,
    name: n.name,
    type: n.type,
    parentId: n.parentId,
    index: n.index,
    w: n.w,
    h: n.h,
    visible: n.visible,
    exportSettings: n.exportSettings,
    slice: n.slice === true,
  }));
}

async function pngToJpeg(png: Blob): Promise<Blob> {
  const bmp = await createImageBitmap(png);
  try {
    const c = document.createElement("canvas");
    c.width = bmp.width;
    c.height = bmp.height;
    const ctx = c.getContext("2d");
    if (!ctx) throw new Error("нет холста для JPEG");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(bmp, 0, 0);
    const blob = await new Promise<Blob | null>((resolve) => c.toBlob((b) => resolve(b), "image/jpeg", 0.92));
    if (!blob) throw new Error("JPEG не собрался");
    return blob;
  } finally {
    bmp.close();
  }
}

/** Серверный PDF узла (POST /export/pdf): тот же путь, что у быстрой кнопки «PDF». */
async function serverPdf(canvasId: string, body: { rootId?: string; nodeIds?: string[] }): Promise<Blob> {
  const res = await fetch(`/api/canvas/${canvasId}/export/pdf`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const j = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(j.error || "PDF не получился");
  }
  return res.blob();
}

function bytesBlob(data: Uint8Array, type: string): Blob {
  const buf = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
  return new Blob([buf], { type });
}

async function fileBlob(canvasId: string, doc: Y.Doc, nodes: Record<string, unknown>, nodeId: string, format: string, scale: number, width: number, height: number): Promise<Blob> {
  if (format === "pdf") return serverPdf(canvasId, pdfBodyFor(nodes, nodeId));
  const t: ExportTarget = { rootId: nodeId };
  if (format === "svg") {
    const raw = await (await exportSvgBlob(canvasId, doc, t)).text();
    const svg = svgSized(raw, width, height);
    if (!isValidSvg(svg)) throw new Error("SVG получился пустым");
    return new Blob([svg], { type: "image/svg+xml" });
  }
  const png = await exportPngBlob(canvasId, doc, t, scale);
  if (format === "jpg") return pngToJpeg(png);
  return png;
}

async function copyPng(blob: Blob) {
  if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined") throw new Error("буфер обмена недоступен");
  const png = blob.type === "image/png" ? blob : new Blob([await blob.arrayBuffer()], { type: "image/png" });
  await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
}

export async function runExportCommand(opts: {
  kind: ExportCommand;
  canvasId: string;
  title: string;
  doc: Y.Doc;
  ix: NodeIndex;
  pageId: string;
  selected: string[];
  say: (m: string) => void;
  /** Дождаться записи doc.bin перед серверным PDF (как у быстрой кнопки). */
  flush?: () => Promise<void>;
}): Promise<void> {
  const nodes = nodesOf(opts.ix);
  try {
    if (opts.kind === "copy-png" || opts.kind === "copy-svg") {
      const t = copyTarget(nodes, opts.selected, opts.pageId);
      if (opts.kind === "copy-svg") {
        const text = await (await exportSvgBlob(opts.canvasId, opts.doc, t)).text();
        if (!isValidSvg(text)) throw new Error("SVG получился пустым");
        if (!navigator.clipboard?.writeText) throw new Error("буфер обмена недоступен");
        await navigator.clipboard.writeText(text);
        opts.say("SVG скопирован");
        return;
      }
      await copyPng(await exportPngBlob(opts.canvasId, opts.doc, t, 1));
      opts.say("PNG скопирован");
      return;
    }
    const plan = planExport({ nodes, selectedIds: opts.selected, pageId: opts.pageId, title: opts.title });
    if (!plan.files.length) {
      opts.say("Нечего экспортировать: выделите объект или добавьте фрейм");
      return;
    }
    opts.say(plan.files.length > 1 ? "Собираю ZIP…" : "Экспортирую…");
    if (plan.files.some((f) => f.setting.format === "pdf")) await opts.flush?.();
    const raw = opts.ix.byId as unknown as Record<string, unknown>;
    const made: { name: string; data: Uint8Array }[] = [];
    for (const f of plan.files) {
      const blob = await fileBlob(opts.canvasId, opts.doc, raw, f.nodeId, f.setting.format, f.scale, f.width, f.height);
      made.push({ name: f.fileName, data: new Uint8Array(await blob.arrayBuffer()) });
    }
    if (made.length === 1) {
      const only = made[0];
      const type = only.name.endsWith(".svg") ? "image/svg+xml" : only.name.endsWith(".pdf") ? "application/pdf" : only.name.endsWith(".jpg") ? "image/jpeg" : "image/png";
      download(bytesBlob(only.data, type), only.name);
      opts.say(`Сохранено: ${only.name}`);
      return;
    }
    download(bytesBlob(zipFiles(made), "application/zip"), plan.zipName);
    opts.say(`Сохранено: ${plan.zipName} (${made.length})`);
  } catch (e) {
    opts.say(`Экспорт не удался: ${(e as Error).message}`);
  }
}
