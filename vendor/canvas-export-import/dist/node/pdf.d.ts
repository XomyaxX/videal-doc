import { type PdfBuildOptions, type PdfDomEnv, type PdfFont } from '../export/pdf-core.js';
import type { RawDoc, ResolveAsset, SceneDoc } from '../types.js';
export interface NodePdfOptions extends Omit<PdfBuildOptions, 'fonts'> {
    /** TTF для встраивания. По умолчанию — DejaVu Sans (+Bold) из системы. */
    fonts?: PdfFont[];
    resolveAsset?: ResolveAsset;
    /** Таймаут на один resolveAsset, мс (по умолчанию 15000; 0 — без таймаута) → ExportTimeoutError (504). */
    assetTimeoutMs?: number;
    measure?: boolean;
}
/** jsdom-окружение для svg2pdf. Глобалы ставятся на время вызова; вызовы сериализуются очередью. */
export declare function jsdomEnv(fonts?: PdfFont[]): Promise<PdfDomEnv>;
export declare function defaultPdfFonts(): PdfFont[];
/** PDF на сервере (Node): одна страница на frame верхнего уровня, кириллица — встроенным TTF. */
export declare function exportPdf(raw: RawDoc | SceneDoc, o?: NodePdfOptions): Promise<Uint8Array>;
/**
 * Причина зависания 0.1.1–0.1.3: svg2pdf (ImageNode.getImageDimensions) ждёт `new Image()` → onload/onerror.
 * Image из jsdom без пакета `canvas` и без resources:'usable' не грузит src и НЕ вызывает ни onload, ни onerror —
 * промис не завершается никогда, event loop пустеет, Node выходит с кодом 13. Подменяем Image на шим,
 * который читает размер из заголовка data: URI (PNG/JPEG/WebP/GIF) и всегда вызывает onload или onerror.
 */
export declare function makeImageShim(warnings?: string[]): new () => object;
//# sourceMappingURL=pdf.d.ts.map