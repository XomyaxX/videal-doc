export interface GifStill {
    /** Первый кадр, PNG (с прозрачностью, если она есть в GIF). */
    png: Uint8Array;
    width: number;
    height: number;
    /** Число кадров (1 — статичный GIF). */
    frames: number;
    /** Задержки кадров, мс (если есть). */
    delayMs: number[];
    /** Повторы: 0 — бесконечно, null — не указано. */
    loop: number | null;
}
export interface GifOptions {
    maxBytes?: number;
    maxPixels?: number;
}
/** GIF → первый кадр PNG через sharp (PLAN §9.5: на холст — PNG, оригинал GIF хранится отдельно). */
export declare function gifToStill(buf: Uint8Array, o?: GifOptions): Promise<GifStill>;
//# sourceMappingURL=gif.d.ts.map