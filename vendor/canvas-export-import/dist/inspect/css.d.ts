import type { RawDoc, SceneDoc, SceneNode } from '../types.js';
export interface CssOptions {
    units?: 'px' | 'rem';
    /** база для rem (по умолчанию 16) */
    remBase?: number;
    /** добавить position/left/top для детей без auto layout (по умолчанию false) */
    includePosition?: boolean;
    /** резолвер url() для image-заливок (по умолчанию `url(asset:<id>)`) */
    assetUrl?: (assetId: string) => string;
}
export interface CssResult {
    /** Готовая строка «prop: value;» по строкам. */
    css: string;
    /** Те же свойства объектом (camel-case НЕ применяется — ключи как в CSS). */
    props: Record<string, string>;
}
export declare function nodeToCss(node: SceneNode | string, raw: RawDoc | SceneDoc, o?: CssOptions): CssResult;
export interface ColorFormats {
    hex: string;
    rgb: string;
    hsl: string;
    /** с альфой, если opacity < 1 */
    hexa: string;
    rgba: string;
    hsla: string;
    r: number;
    g: number;
    b: number;
    a: number;
    h: number;
    s: number;
    l: number;
}
/** HEX / RGB / HSL для панели Inspect. */
export declare function colorFormats(color: string, opacity?: number): ColorFormats;
export interface Distance {
    /** Зазор по горизонтали (>0 — между краями; 0 — пересекаются по X), null при вложенности */
    horizontal: number | null;
    vertical: number | null;
    /** b внутри a (или a внутри b) — отступы от краёв внешнего до внутреннего */
    inside: {
        top: number;
        right: number;
        bottom: number;
        left: number;
    } | null;
    /** расстояние между центрами */
    centerDx: number;
    centerDy: number;
}
/** Расстояния между узлами (Alt-наведение в Figma) в абсолютных координатах (AABB). */
export declare function distanceBetween(raw: RawDoc | SceneDoc, aId: string, bId: string): Distance;
//# sourceMappingURL=css.d.ts.map