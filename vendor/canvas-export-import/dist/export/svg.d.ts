import { absoluteMatrix } from '../geometry.js';
import type { AssetResolver, FontResolver, MeasureText, Point, RawDoc, SceneDoc, SceneNode, TextStyle } from '../types.js';
import { type Matrix, invert } from '../util/matrix.js';
import { type Box } from '../util/path.js';
export interface SvgExportOptions {
    /** Узел-корень (frame/page/любой). Без rootId и nodeIds — первая страница или все корни. */
    rootId?: string;
    /** Экспорт набора узлов (выделение) в их абсолютных позициях. */
    nodeIds?: string[];
    /** Цвет фона ('#RRGGBB'); по умолчанию прозрачный. */
    background?: string | null;
    /** Синхронный резолвер картинок (см. prefetchAssets для async resolveAsset). */
    assetResolver?: AssetResolver;
    fontResolver?: FontResolver;
    /**
     * Подмена начертания (вес/курсив) перед записью font-weight/font-style. Используется PDF-экспортом:
     * svg2pdf/jsPDF знают только normal/bold/italic/bolditalic, а «500normal» и т.п. ломают шрифт.
     */
    fontFace?: (s: TextStyle) => {
        fontFamily?: string;
        fontWeight: number;
        italic: boolean;
    };
    /** Для переноса строк у текста с textAutoResize 'height'|'fixed'. */
    measureText?: MeasureText;
    /** Поля вокруг содержимого, px. */
    padding?: number;
    /** Префикс id в <defs> (уникализируйте, если вставляете несколько SVG в один HTML). */
    idPrefix?: string;
    /** Добавлять data-node-id (по умолчанию true). */
    includeNodeIds?: boolean;
    xmlDeclaration?: boolean;
}
/**
 * Пустая сцена: нет видимых узлов экспорта или их рамка вырождена (w ≤ 0 или h ≤ 0).
 * Бросают exportPng / exportPngWithInfo / exportPngBrowser / exportPdf (Node и браузер) — одинаково;
 * CRM отвечает 422 (`err instanceof EmptySceneError` или `err.code === 'EMPTY_SCENE'`). sceneToSvg/renderSvg не бросают.
 */
export declare class EmptySceneError extends Error {
    readonly code: "EMPTY_SCENE";
    /** HTTP-статус для API CRM */
    readonly status: 422;
    constructor(detail?: string);
}
/**
 * Ни один id из непустого `frameIds` не найден в документе (exportPdf — Node и браузер).
 * CRM отвечает 422 (`err.code === 'FRAME_NOT_FOUND'`); `details.missing` — отсутствующие id (без повторов, в порядке запроса).
 * Если не найдена только часть — экспорт идёт по найденным, недостающие уходят в предупреждения.
 */
export declare class FrameNotFoundError extends Error {
    readonly code: "FRAME_NOT_FOUND";
    readonly status: 422;
    readonly details: {
        missing: string[];
    };
    constructor(missing: string[]);
}
/**
 * Разбор `frameIds`: [] или undefined → null (вся сцена / страницы по умолчанию);
 * все id отсутствуют → FrameNotFoundError; иначе найденные узлы + список отсутствующих.
 */
export declare function resolveFrameIds(doc: SceneDoc, frameIds: readonly string[] | undefined): {
    frames: SceneNode[];
    missing: string[];
} | null;
/** Текст предупреждения о частично отсутствующих frameIds. */
export declare const missingFramesWarning: (missing: string[]) => string;
/** Проверка результата renderSvg перед растеризацией/PDF. */
export declare function assertNotEmpty(r: Pick<SvgExportResult, 'empty'>, what?: string): void;
export interface SvgExportResult {
    svg: string;
    width: number;
    height: number;
    bounds: Box;
    /** true — пустая сцена (нет видимых узлов или рамка w/h ≤ 0, без учёта padding); SVG всё равно строится. */
    empty: boolean;
    /** Что не нарисовано или нарисовано приближённо (background-blur, overrides инстансов, …). */
    warnings: string[];
}
export declare function resolvedLineHeight(s: TextStyle): number;
export declare function applyTextCase(text: string, c: TextStyle['textCase']): string;
interface Seg {
    text: string;
    style: TextStyle;
}
interface Line {
    segs: Seg[];
    lh: number;
    fs: number;
}
/** Раскладка текста по строкам: runs → сегменты, '\n' → строки, перенос по ширине при measureText. */
export declare function layoutText(n: SceneNode, style: TextStyle, measure?: MeasureText, width?: number): Line[];
/** Середина ломаной по длине. */
export declare function polylineMid(pts: Point[]): Point | null;
export declare function matrixAttr(m: Matrix): string;
/** Корни экспорта по умолчанию: дети первой страницы, иначе узлы без родителя. */
export declare function defaultRoots(doc: SceneDoc): SceneNode[];
/** Рамка экспорта (абсолютная) и список узлов. */
export declare function exportTargets(doc: SceneDoc, o: SvgExportOptions): {
    nodes: SceneNode[];
    bounds: Box;
    empty: boolean;
};
/** Полный результат экспорта (с размерами). */
export declare function renderSvg(raw: RawDoc | SceneDoc, o?: SvgExportOptions): SvgExportResult;
/** Экспорт сцены в строку SVG. */
export declare function sceneToSvg(raw: RawDoc | SceneDoc, o?: SvgExportOptions): string;
/** SVG-код одной иконки/узла для Inspect (без data-атрибутов). */
export declare function nodeToSvgSnippet(raw: RawDoc | SceneDoc, nodeId: string, o?: Omit<SvgExportOptions, 'rootId' | 'nodeIds'>): string;
export { absoluteMatrix, invert };
//# sourceMappingURL=svg.d.ts.map