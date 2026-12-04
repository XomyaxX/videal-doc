/**
 * Санитайзер SVG по белому списку (PLAN §5, этап 6).
 * Удаляет: script, foreignObject, style-элементы, анимации, on*-атрибуты, внешние ссылки (href/url()
 * вне '#id'), javascript:/vbscript:, data: кроме image/png|jpeg|webp; DOCTYPE/ENTITY — ошибка.
 * Изоморфный: свой XML-парсер, без DOM.
 */
import { type XmlElement } from './xml.js';
export declare class SvgSanitizeError extends Error {
}
export interface SanitizeOptions {
    /** Максимальный размер входа, байт UTF-8 (по умолчанию 2 МБ). */
    maxBytes?: number;
    maxElements?: number;
    maxDepth?: number;
    /** Максимальный размер одной встроенной data:-картинки, байт base64 (по умолчанию 5 МБ). */
    maxDataUriBytes?: number;
}
export interface SanitizeResult {
    /** Безопасная строка SVG. */
    svg: string;
    /** Дерево после очистки (используется импортёром). */
    tree: XmlElement;
    /** Что было удалено (для журнала/предупреждения пользователю). */
    removed: string[];
}
export declare function sanitizeSvg(input: string | Uint8Array, opts?: SanitizeOptions): SanitizeResult;
//# sourceMappingURL=sanitize.d.ts.map