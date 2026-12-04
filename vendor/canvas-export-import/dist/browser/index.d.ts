import { type PdfBuildOptions, type PdfDomEnv } from '../export/pdf-core.js';
import { type PdfImportOptions, type PdfImportResult, type PdfPageRenderer } from '../import/pdf.js';
import { type SvgExportOptions } from '../export/svg.js';
import type { RawDoc, ResolveAsset, SceneDoc } from '../types.js';
export * from '../index.js';
export { buildPdf, topLevelFrames, pickPdfFace, type PdfBuildOptions, type PdfFont, type PdfDomEnv } from '../export/pdf-core.js';
/** DOM-окружение браузера для svg2pdf (SVG временно вставляется в скрытый контейнер для измерения текста). */
export declare function browserEnv(): PdfDomEnv;
export interface BrowserPdfOptions extends PdfBuildOptions {
    resolveAsset?: ResolveAsset;
    /** Таймаут на один resolveAsset, мс (по умолчанию 15000; 0 — без таймаута) → ExportTimeoutError (504). */
    assetTimeoutMs?: number;
}
/** Клиентский PDF. Шрифты (TTF-байты) передайте явно: fetch('/fonts/DejaVuSans.ttf') — локально, без CDN. */
export declare function exportPdf(raw: RawDoc | SceneDoc, o: BrowserPdfOptions): Promise<Uint8Array>;
/** PNG на клиенте: SVG → <img> → <canvas>. Шрифты должны быть подключены через @font-face (локально). */
export declare function exportPngBrowser(raw: RawDoc | SceneDoc, o?: SvgExportOptions & {
    scale?: number;
    resolveAsset?: ResolveAsset;
    assetTimeoutMs?: number;
}): Promise<Blob>;
/**
 * Рендерер PDF для браузера. workerSrc — локальный путь к pdf.worker.min.mjs (скопируйте в /public, без CDN).
 */
export declare function browserPdfRenderer(workerSrc: string): PdfPageRenderer;
export declare function importPdf(bytes: Uint8Array, o: PdfImportOptions & {
    workerSrc: string;
}): Promise<PdfImportResult>;
//# sourceMappingURL=index.d.ts.map