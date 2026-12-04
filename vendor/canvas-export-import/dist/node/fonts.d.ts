import type { MeasureText } from '../types.js';
/** Стандартные пути DejaVu (как в CRM: src/fonts) — для тестов/запасного варианта. */
export declare const SYSTEM_DEJAVU: {
    regular: string[];
    bold: string[];
};
export declare function firstExisting(paths: string[]): string | undefined;
export declare function readFont(path: string): Uint8Array;
/** measureText на @napi-rs/canvas с регистрацией тех же TTF, что и для resvg. null — модуль недоступен. */
export declare function createMeasureText(fontFiles?: string[]): Promise<MeasureText | null>;
//# sourceMappingURL=fonts.d.ts.map