export interface RGBA {
    r: number;
    g: number;
    b: number;
    a: number;
}
/** Разбор CSS-цвета: #rgb, #rgba, #rrggbb, #rrggbbaa, rgb()/rgba(), hsl()/hsla(), имена. */
export declare function parseColor(input: string | undefined | null): RGBA | null;
export declare function toHex(c: {
    r: number;
    g: number;
    b: number;
}): string;
/** Нормализует любой цвет в '#RRGGBB' (альфа отбрасывается) или возвращает fallback. */
export declare function normalizeHex(input: unknown, fallback?: string): string;
export declare function rgbToHsl(r: number, g: number, b: number): [number, number, number];
export declare function hslToRgb(h: number, s: number, l: number): [number, number, number];
/** CSS-строка цвета с учётом прозрачности: #RRGGBB или rgba(). */
export declare function cssColor(hex: string, opacity?: number): string;
//# sourceMappingURL=color.d.ts.map