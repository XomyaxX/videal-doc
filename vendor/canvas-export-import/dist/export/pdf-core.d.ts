/**
 * Многостраничный PDF: одна страница на frame верхнего уровня (SVG → svg2pdf.js → jsPDF).
 * DOM инжектируется (PdfDomEnv): в Node — jsdom (src/node/pdf.ts), в браузере — window.
 * Масштаб: 1 px макета = 1 pt PDF (как у Figma).
 */
import type { jsPDF as JsPdfClass, jsPDFOptions } from 'jspdf';
import type { RawDoc, SceneDoc, SceneNode } from '../types.js';
import { type SvgExportOptions } from './svg.js';
export interface PdfFont {
    /** Имя семейства, как в style.fontFamily узлов (сравнение без учёта регистра). */
    family: string;
    /** Байты TTF. */
    data: Uint8Array;
    style?: 'normal' | 'bold' | 'italic' | 'bolditalic';
    /**
     * Числовой вес файла (100–900), 0.1.4+. Нужен для промежуточных весов: { family:'Inter', weight:500, data:Inter-500.ttf }.
     * По умолчанию 700 для bold/bolditalic, иначе 400. Курсив задаётся style italic/bolditalic.
     */
    weight?: number;
    fileName?: string;
}
export interface PdfDomEnv {
    /** Разобрать строку SVG в Element (SVGSVGElement). */
    parseSvg(svg: string): Element;
    /** Выполнить fn в окружении, где svg2pdf видит DOM (для Node — временные глобалы). */
    run<T>(fn: () => Promise<T>): Promise<T>;
    /** Конструктор jsPDF (Node: require('jspdf'); браузер: import { jsPDF } from 'jspdf'). */
    jsPDF: new (o?: jsPDFOptions) => JsPdfClass;
    /** svg2pdf из svg2pdf.js */
    svg2pdf: (el: Element, pdf: JsPdfClass, o: {
        x?: number;
        y?: number;
        width?: number;
        height?: number;
    }) => Promise<JsPdfClass>;
    /** Сюда окружение кладёт сообщения о картинках, которые не удалось декодировать (уходят в onWarning). */
    imageWarnings?: string[];
}
export interface PdfBuildOptions extends Omit<SvgExportOptions, 'rootId' | 'nodeIds' | 'fontResolver'> {
    /**
     * Фреймы-страницы. Пусто/не задано — видимые frame/component/section верхнего уровня (дети page или корни).
     * Ни один id не найден → FrameNotFoundError (422); часть не найдена → страницы из найденных + предупреждение (onWarning).
     */
    frameIds?: string[];
    /** TTF-шрифты для встраивания (кириллица!). Первый — запасной для неизвестных семейств. */
    fonts: PdfFont[];
    title?: string;
    author?: string;
    /** Сжатие потоков (по умолчанию true). */
    compress?: boolean;
    /** Предупреждения экспорта (background-blur, overrides …), по одному вызову на уникальный текст. */
    onWarning?: (message: string) => void;
    /** Таймаут рендера одной страницы, мс (по умолчанию 60000; 0 — без таймаута) → ExportTimeoutError (504). */
    pageTimeoutMs?: number;
}
/** Зарегистрированное начертание: вес/курсив исходного TTF. */
export interface PdfFaceCandidate {
    weight: number;
    italic: boolean;
}
/**
 * Выбор начертания по правилам CSS Fonts §5.2 (font matching): сначала курсив/прямое, затем вес —
 * 400–500: точный, вверх до 500, потом вниз, потом вверх; <400: вниз, потом вверх; >500: вверх, потом вниз.
 * Возвращает индекс кандидата (или -1, если список пуст).
 */
export declare function pickPdfFace(faces: readonly PdfFaceCandidate[], weight: number, italic: boolean): number;
/** Фреймы верхнего уровня по порядку. */
export declare function topLevelFrames(raw: RawDoc | SceneDoc): SceneNode[];
export declare function buildPdf(raw: RawDoc | SceneDoc, o: PdfBuildOptions, env: PdfDomEnv): Promise<Uint8Array>;
//# sourceMappingURL=pdf-core.d.ts.map