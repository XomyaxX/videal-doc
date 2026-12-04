/**
 * Декодирование HEIC/HEIF через libheif-js (LGPL-3.0, WASM, немодифицированная npm-зависимость).
 * Модуль libheif передаётся снаружи (Node: libheif-js/wasm-bundle, браузер: libheif-bundle.mjs).
 * Ориентация: применяются преобразования контейнера HEIF (irot/imir/clap) — так делает libheif по
 * умолчанию; EXIF Orientation в HEIF по спецификации (ISO/IEC 23008-12) игнорируется, иначе фото с
 * iPhone (irot + EXIF=6) повернётся дважды. На выходе EXIF не пишется.
 */
export interface LibheifImage {
    handle: unknown;
    get_width(): number;
    get_height(): number;
    display(img: {
        data: Uint8ClampedArray;
        width: number;
        height: number;
    }, cb: (r: {
        data: Uint8ClampedArray;
    } | null) => void): void;
    free(): void;
}
export interface LibheifModule {
    HeifDecoder: new () => {
        decode(buf: Uint8Array): LibheifImage[];
        decoder: {
            delete(): void;
        } | null;
    };
    heif_image_handle_is_primary_image?: (h: unknown) => number;
    ready?: Promise<unknown>;
}
export type HeicDecodeError = 'DECODE_FAILED' | 'TOO_MANY_PIXELS';
export declare class HeicDecodeFailure extends Error {
    readonly code: HeicDecodeError;
    readonly details: Record<string, unknown>;
    constructor(code: HeicDecodeError, message: string, details?: Record<string, unknown>);
}
export declare function decodeHeicRgba(lib: LibheifModule, buf: Uint8Array, maxPixels: number): Promise<{
    data: Uint8ClampedArray;
    width: number;
    height: number;
    images: number;
}>;
//# sourceMappingURL=heic-decode.d.ts.map