/**
 * Экспорт дизайн-файла (engine=yjs) через пакет @videal-doc/canvas-export-import (vendor/, INTEGRATION.md вариант A).
 * Только сервер. Права проверяет роут (canvas.view) до вызова. Тяжёлые операции (PNG/PDF) — по одному (очередь).
 */
import "server-only";
import path from "path";
// Node 20 (51): /node пакета (jsdom 31) не грузится — рендер PNG/SVG/PDF в воркере сайдкара на Node 24 (canvas-worker.ts).
// Ассеты сцены CRM читает сама (assetResolverFor) и передаёт байтами; шрифты — путями к файлам на /srv.
import type { RawDoc, ResolveAsset } from "@videal-doc/canvas-export-import";
import { callCanvasWorker, collectAssetIds } from "@/lib/canvas-worker";
import { assetResolverFor, loadRawDoc } from "./snapshot";
import { CanvasError } from "@/lib/canvas";
import { exportTimeouts, exportWarningText, mapExportError } from "./export-errors";
import { pdfStyleOf, scanFontDir } from "./export-fonts";
import { missingPdfTarget, resolvePdfTarget, type PdfTargetBody } from "./pdf-target";
import { exportSubset, selectionPad } from "./export-pad";
import { SLICE_FRAME_ID, sliceExport, type ExportGoal } from "@/lib/canvas-design/view-proto/slice-doc";
import { families as bundledFamilies, pdfFonts as bundledPdfFonts, ttfFiles as bundledTtfFiles } from "@videal-doc/canvas-fonts";
// [grok-E] begin
import { decorateDesignSvg, extraFontFiles, extraPdf } from "@/lib/canvas-design/fonts/export-attach";
import { prepareExportDoc } from "@/lib/canvas-design/fonts/basics";
// [grok-E] end

/** Ошибки пакета по code: EMPTY_SCENE/FRAME_NOT_FOUND → 422, EXPORT_TIMEOUT → 504, с русским текстом; остальное — как есть. */
function rethrow(e: unknown): never {
  if (e && typeof e === "object" && (e as { code?: unknown }).code === "WORKER_UNAVAILABLE") throw new CanvasError(503, (e as Error).message);
  const m = mapExportError(e);
  if (m) throw new CanvasError(m.status, m.message, m.payload);
  throw e;
}

const FONTS_DIR = path.join(/* turbopackIgnore: true */ process.cwd(), "src", "fonts");
/** Все локальные начертания src/fonts (0.1.4 сводит недостающие веса к ближайшему). */
const scanned = scanFontDir(FONTS_DIR);
const LOCAL_FACES = scanned.length
  ? scanned
  : [
      { file: path.join(FONTS_DIR, "DejaVuSans.ttf"), family: "DejaVu Sans", weight: 400, italic: false },
      { file: path.join(FONTS_DIR, "DejaVuSans-Bold.ttf"), family: "DejaVu Sans", weight: 700, italic: false },
    ];
/**
 * 2.1b: self-hosted семейства @videal-doc/canvas-fonts (DejaVu Sans, Inter, Montserrat, PT Sans, PT Serif, Roboto — все их веса)
 * + начертания из src/fonts, которых нет в пакете. Пакет недоступен (сборка без него) — только src/fonts.
 */
function bundled<T>(fn: () => T, dflt: T): T {
  try {
    return fn();
  } catch {
    return dflt;
  }
}
const BUNDLED_FAMILIES = new Set(bundled(() => bundledFamilies(), [] as string[]).map((f) => f.toLowerCase()));
const EXTRA_FACES = LOCAL_FACES.filter((f) => !BUNDLED_FAMILIES.has(f.family.toLowerCase()));
export const FONT_FILES = [...bundled(() => bundledTtfFiles(), [] as string[]), ...(BUNDLED_FAMILIES.size ? EXTRA_FACES : LOCAL_FACES).map((f) => f.file)];
const MAX_SIDE = 16_384;

type Resolved = { bytes: Uint8Array; mime: string; width: number; height: number };
/** Все ассеты сцены заранее (локальный диск /srv): воркер получает карту assetId → байты. */
async function resolveAll(doc: RawDoc, resolve: ResolveAsset): Promise<Record<string, Resolved | null>> {
  const out: Record<string, Resolved | null> = {};
  for (const id of collectAssetIds(doc.nodes)) {
    try {
      out[id] = ((await resolve(id)) as Resolved | null) ?? null;
    } catch {
      out[id] = null;
    }
  }
  return out;
}

let queue: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const next = queue.catch(() => null).then(fn);
  queue = next;
  return next;
}

export type ExportTarget = { rootId?: string; nodeIds?: string[]; background?: string | null };

/** QA P2-14: поля под тень/размытие (иначе SVG/PNG режутся по рамке объекта). */
function padOf(doc: RawDoc, t: ExportTarget): { padding?: number } {
  if (t.rootId === SLICE_FRAME_ID) return {}; // срез — ровно по рамке
  const padding = selectionPad(doc.nodes as Record<string, unknown>, t); // C-10
  return padding > 0 ? { padding } : {};
}

/** QA C-3…C-5: срезы скрыты, подложка секций; цель-срез → временный фрейм с обрезкой (slice-doc). */
function planned(doc: RawDoc, t: ExportTarget): { doc: RawDoc; t: ExportTarget } {
  const goal: ExportGoal = {};
  if (t.rootId) goal.rootId = t.rootId;
  if (t.nodeIds?.length) goal.nodeIds = t.nodeIds;
  const plan = sliceExport(doc.nodes as Record<string, unknown>, goal);
  const next = { ...doc, nodes: plan.nodes } as RawDoc;
  return { doc: next, t: plan.sliceId ? { ...plan.goal, background: t.background } : t };
}

export async function exportDesignSvg(fileId: string, target: ExportTarget) {
  const loaded = await loadRawDoc(fileId);
  const title = loaded.title;
  const { doc, t } = planned(loaded.doc, target);
  const painted = prepareExportDoc(doc);
  const { assetTimeoutMs } = exportTimeouts();
  const assets = await resolveAll(doc, assetResolverFor(fileId));
  const { svg } = await callCanvasWorker<{ svg: string }>("export-svg", {
    doc: painted, assets, assetTimeoutMs, opts: { rootId: t.rootId, nodeIds: t.nodeIds, background: t.background ?? null, ...padOf(doc, t) },
  }).catch(rethrow);
  // [grok-E] begin
  const svgOut = await decorateDesignSvg(svg, exportSubset(doc.nodes as Record<string, unknown>, t)).catch(() => svg);
  return { svg: svgOut, title };
  // [grok-E] end
}

export async function exportDesignPng(fileId: string, target: ExportTarget & { scale: 1 | 2 | 3 }) {
  const loaded = await loadRawDoc(fileId);
  const title = loaded.title;
  const plannedPng = planned(loaded.doc, target);
  const doc = plannedPng.doc;
  const t = { ...plannedPng.t, scale: target.scale };
  const painted = prepareExportDoc(doc);
  return serial(async () => {
    const assets = await resolveAll(doc, assetResolverFor(fileId));
    const r = await callCanvasWorker<{ png: Uint8Array; width: number; height: number }>("export-png", {
      doc: painted,
      assets,
      opts: {
        rootId: t.rootId,
        nodeIds: t.nodeIds,
        background: t.background ?? null,
        ...padOf(doc, t),
        scale: t.scale,
        assetTimeoutMs: exportTimeouts().assetTimeoutMs,
        // [grok-E] begin
        fontFiles: [...FONT_FILES, ...(await extraFontFiles(doc.nodes as Record<string, unknown>).catch(() => [] as string[]))],
        // [grok-E] end
      },
    }).catch(rethrow); // 0.1.2+: пустая сцена — EmptySceneError (code EMPTY_SCENE), а не «SVG has an invalid size»
    if (r.width > MAX_SIDE || r.height > MAX_SIDE) throw new CanvasError(413, `PNG больше ${MAX_SIDE} px по стороне`);
    return { png: r.png, width: r.width, height: r.height, title };
  });
}

/** Шрифты PDF для воркера: начертания пакета canvas-fonts воркер берёт сам (useBundled), локальные — по пути к файлу. */
function fonts() {
  const local = (BUNDLED_FAMILIES.size ? EXTRA_FACES : LOCAL_FACES).map((f) => ({
    family: f.family,
    style: pdfStyleOf(f),
    // промежуточные веса (500/600…) — отдельным семейством «<family> <weight>» внутри пакета
    ...(f.weight !== 400 && f.weight !== 700 ? { weight: f.weight } : {}),
    file: f.file,
  }));
  return { useBundled: bundled(() => bundledPdfFonts().length > 0, false), local };
}

/**
 * PDF: страница = top-level frame (или frameIds), 1 px = 1 pt (SCHEMA §2.3 №15).
 * 0.1.3: ни один frameIds не найден → 422 FRAME_NOT_FOUND (+missing); часть не найдена — PDF из найденных и warning.
 * 0.1.4: таймаут ассета/страницы → 504 EXPORT_TIMEOUT.
 */
export async function exportDesignPdf(fileId: string, body?: PdfTargetBody) {
  const loaded = await loadRawDoc(fileId);
  const title = loaded.title;
  // QA C-9: указанной цели нет в документе — 400, а не PDF первой страницы
  const missing = missingPdfTarget(loaded.doc.nodes as Record<string, unknown>, body);
  if (missing) throw new CanvasError(400, missing);
  // QA C-1/C-2: цель-срез → страница PDF = временный фрейм по рамке среза (векторный текст, встроенные шрифты); C-3: срезы скрыты
  const goal: ExportGoal = {};
  if (typeof body?.rootId === "string") goal.rootId = body.rootId;
  if (Array.isArray(body?.nodeIds)) goal.nodeIds = body.nodeIds.filter((x): x is string => typeof x === "string");
  const plan = sliceExport(loaded.doc.nodes as Record<string, unknown>, goal);
  const doc = { ...loaded.doc, nodes: plan.nodes } as RawDoc;
  const target: PdfTargetBody | undefined = plan.sliceId ? plan.goal : body;
  // QA P1-1: страница/выделение, как у SVG/PNG ({rootId}|{nodeIds}); старое {frameIds} тоже понимаем
  const { frameIds, nodeIds } = resolvePdfTarget(doc.nodes as Record<string, Record<string, unknown>>, target);
  // N1: у выделения поля под тень и под выносные глифы (Unbounded), иначе последняя буква режется краем листа
  const selPad = nodeIds ? selectionPad(doc.nodes as Record<string, unknown>, { nodeIds }) : 0;
  const painted = prepareExportDoc(doc);
  const f = fonts();
  // [grok-E] begin
  const extra = await extraPdf(doc.nodes as Record<string, unknown>).catch(() => ({ local: [], warnings: [] as string[] }));
  f.local = [...f.local, ...extra.local];
  // [grok-E] end
  return serial(async () => {
    const assets = await resolveAll(doc, assetResolverFor(fileId));
    const { pdf, warnings } = await callCanvasWorker<{ pdf: Uint8Array; warnings: string[] }>("export-pdf", {
      doc: painted,
      assets,
      fonts: f,
      opts: { frameIds, ...(nodeIds ? { nodeIds } : {}), ...(selPad > 0 ? { padding: selPad } : {}), title, ...exportTimeouts() }, // CANVAS_EXPORT_ASSET_TIMEOUT_MS (15 с) / CANVAS_EXPORT_PAGE_TIMEOUT_MS (60 с)
    }).catch(rethrow);
    // QA P1-3: замена шрифта в PDF — предупреждение клиенту (X-Export-Warning)
    const all = [...warnings, ...extra.warnings];
    const warning = [exportWarningText(warnings), ...extra.warnings].filter(Boolean).join(". ") || null;
    return { pdf, title, warnings: all, warning };
  });
}
