import type { SceneNode } from '../types.js';
import type { ImportedAsset } from './svg.js';
export interface RenderedPage {
    /** PNG-байты растра. */
    png: Uint8Array;
    /** размер растра, px */
    width: number;
    height: number;
    /** размер страницы при scale=1 (1 pt PDF = 1 px холста, как у Figma) — размер фрейма */
    pageWidth: number;
    pageHeight: number;
}
export interface PdfPageRenderer {
    /** Число страниц. */
    open(bytes: Uint8Array): Promise<{
        pageCount: number;
        render(pageIndex: number, scale: number): Promise<RenderedPage>;
        close(): Promise<void>;
    }>;
}
export interface PdfImportOptions {
    /** Масштаб растра: 1 → 1 px растра на 1 pt страницы (по умолчанию 2 — «ретина»). */
    scale?: number;
    /** Номера страниц (с 1). По умолчанию все, но не больше maxPages. */
    pages?: number[];
    maxPages?: number;
    /** Лимит входа, байт (по умолчанию 50 МБ — PLAN §5). */
    maxBytes?: number;
    /** Лимит пикселей одного растра (по умолчанию 40 Мп). */
    maxPixels?: number;
    parentId?: string | null;
    /** Отступ между фреймами-страницами по горизонтали, px (по умолчанию 40). */
    gap?: number;
    x?: number;
    y?: number;
    idGenerator?: () => string;
    name?: string;
    /** Соседи в целевом родителе: ключи фреймов строятся строго между afterIndex и beforeIndex. */
    afterIndex?: string | null;
    beforeIndex?: string | null;
}
export interface PdfImportResult {
    nodes: Record<string, SceneNode>;
    /** id фреймов по порядку страниц */
    frameIds: string[];
    assets: ImportedAsset[];
    pageCount: number;
    warnings: string[];
}
export declare class PdfImportError extends Error {
}
export declare function importPdfWith(renderer: PdfPageRenderer, bytes: Uint8Array, o?: PdfImportOptions): Promise<PdfImportResult>;
//# sourceMappingURL=pdf.d.ts.map