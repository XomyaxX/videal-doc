export interface SvgSanitizeOptions {
    maxBytes?: number;
    maxDepth?: number;
    maxNodes?: number;
    /** Максимальная длина одной встроенной data:-картинки (символов base64), по умолчанию 10 МБ. */
    maxDataUri?: number;
}
export interface SvgSanitizeResult {
    /** Безопасный SVG (XML, UTF-8, без XML-декларации). */
    svg: string;
    /** Что удалено — для журнала/подсказки пользователю (без содержимого файла). */
    removed: string[];
    /** Размер по width/height (px) или viewBox; 0 — не задан. */
    width: number;
    height: number;
}
/** Быстрый подсчёт глубины и числа элементов по тексту (до DOM — защита от «огромной вложенности»). */
export declare function measureSvgStructure(src: string): {
    depth: number;
    nodes: number;
};
export declare function sanitizeSvg(input: string | Uint8Array, o?: SvgSanitizeOptions): SvgSanitizeResult;
/** Заголовки для отдачи санитизированного SVG (PLAN §9.5). */
export declare const SVG_RESPONSE_HEADERS: Readonly<Record<string, string>>;
//# sourceMappingURL=svg.d.ts.map