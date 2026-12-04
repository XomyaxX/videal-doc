import { type PdfImportOptions, type PdfImportResult, type PdfPageRenderer } from '../import/pdf.js';
/**
 * Рендерер страниц PDF для Node: pdfjs-dist (legacy-сборка) + @napi-rs/canvas.
 * Безопасность: isEvalSupported=false, без XFA, без скриптов, шрифты — из пакета (без сети).
 */
export declare function nodePdfRenderer(): PdfPageRenderer;
/** Импорт PDF в Node: frame на страницу + image-узел с растром (assets — PNG-байты для files.ts). */
export declare function importPdf(bytes: Uint8Array, o?: PdfImportOptions): Promise<PdfImportResult>;
//# sourceMappingURL=pdf-import.d.ts.map