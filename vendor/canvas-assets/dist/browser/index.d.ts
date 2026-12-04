export * from '../core/index.js';
export interface HeicWorkerOptions {
    quality?: number;
    maxBytes?: number;
    maxPixels?: number;
    timeoutMs?: number;
    /** Свой конструктор воркера (по умолчанию — `new Worker(new URL('./heic-worker.js', import.meta.url), {type:'module'})`). */
    createWorker?: () => Worker;
    /** Не завершать воркер после ответа (серия файлов). По умолчанию воркер завершается — память WASM освобождается. */
    keepWorker?: boolean;
}
/** HEIC/HEIF (File/Blob) → JPEG Blob в Web Worker. Ошибки — AssetError с кодом и русским текстом. */
export declare function heicToJpegInWorker(file: Blob, o?: HeicWorkerOptions): Promise<{
    jpeg: Blob;
    width: number;
    height: number;
}>;
/** Завершить общий воркер (после серии с keepWorker). */
export declare function disposeHeicWorker(): void;
export interface VideoPosterOptions {
    /** Секунда кадра; по умолчанию min(0.5 с, 10% длительности). */
    atSec?: number;
    /** Длинная сторона постера, px (по умолчанию 1600, как CANVAS_PREVIEW_PX). */
    maxEdge?: number;
    maxBytes?: number;
    timeoutMs?: number;
}
/**
 * Кадр-превью видео в браузере (`<video>` + canvas, без ffmpeg): PNG Blob, размеры кадра и длительность.
 * Поддерживаемые кодеки — какие умеет браузер (MP4/H.264 и WebM/VP8/VP9 в Chrome/Edge/Firefox/Яндекс).
 */
export declare function videoPoster(file: Blob, o?: VideoPosterOptions): Promise<{
    png: Blob;
    width: number;
    height: number;
    videoWidth: number;
    videoHeight: number;
    durationSec: number;
}>;
//# sourceMappingURL=index.d.ts.map