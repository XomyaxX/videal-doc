import type { SceneNode } from '../types.js';
import { type Matrix } from '../util/matrix.js';
import { type SanitizeOptions } from './sanitize.js';
export interface SvgImportOptions extends SanitizeOptions {
    /** parentId для корневого узла (например, id страницы). */
    parentId?: string | null;
    /** Тип корня: 'frame' (по умолчанию, как в Figma) или 'group'. */
    rootType?: 'frame' | 'group';
    /** Генератор id узлов. */
    idGenerator?: () => string;
    /** Смещение корня на холсте. */
    x?: number;
    y?: number;
    /** Лимит создаваемых узлов (по умолчанию 5000). */
    maxNodes?: number;
    /** Имя корня, если нет <title>. */
    name?: string;
    /** Соседи корня в целевом родителе: ключ корня строится строго между afterIndex и beforeIndex (fractional-indexing). */
    afterIndex?: string | null;
    beforeIndex?: string | null;
}
/** Встроенная картинка: интегратор сохраняет байты через files.ts и заменяет assetId на CanvasAsset.id. */
export interface ImportedAsset {
    assetId: string;
    mime: string;
    bytes: Uint8Array;
    width: number;
    height: number;
}
export interface SvgImportResult {
    nodes: Record<string, SceneNode>;
    rootId: string;
    assets: ImportedAsset[];
    /** Санитизированная строка SVG (можно хранить как файл). */
    sanitizedSvg: string;
    warnings: string[];
}
export declare function importSvg(input: string | Uint8Array, o?: SvgImportOptions): SvgImportResult;
export declare function viewBoxMatrix(vb: [number, number, number, number], w: number, h: number, par?: string): Matrix;
/** Размер PNG/JPEG/WebP/GIF по заголовку (без декодирования). */
export declare function imageSize(b: Uint8Array, mime: string): {
    width: number;
    height: number;
} | null;
//# sourceMappingURL=svg.d.ts.map