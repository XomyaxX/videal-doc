export interface HeicOptions {
    /** Качество JPEG 1–100, по умолчанию 85 (как превью в canvas-assets.ts). */
    quality?: number;
    /** Лимит входа, по умолчанию 25 МБ (= CANVAS_MAX_IMAGE_MB, BRIEF 22:53). */
    maxBytes?: number;
    maxPixels?: number;
    /**
     * 'thread' (по умолчанию) — декодирование в worker_threads, поток завершается после простоя и отдаёт
     * WASM-память; 'inline' — в текущем потоке (тесты/скрипты; память WASM не возвращается до выхода).
     */
    mode?: 'thread' | 'inline';
    /** Сколько запросов может ждать в очереди (очередь исполняется по одному). Сверх — BUSY (503). По умолчанию 4. */
    maxQueue?: number;
    /** mozjpeg: файл на ~10–20% меньше, но кодирование 12 Мп в 2–3 раза дольше. По умолчанию false. */
    mozjpeg?: boolean;
    /** Завершить поток после простоя, мс (по умолчанию 30 000). */
    idleMs?: number;
}
export interface HeicResult {
    jpeg: Uint8Array;
    width: number;
    height: number;
}
export declare const heicQueueSize: () => number;
/** Завершить поток HEIC сейчас (тесты, graceful shutdown). */
export declare function shutdownHeic(): Promise<void>;
/**
 * HEIC/HEIF → JPEG (серверный фоллбэк, PLAN §9.5): libheif-js (WASM) декодирует, sharp кодирует JPEG.
 * Прозрачность (редко у HEIF) заливается белым. Ориентация — по irot/imir контейнера (см. heic-decode.ts).
 */
export declare function heicToJpeg(buf: Uint8Array, o?: HeicOptions): Promise<HeicResult>;
//# sourceMappingURL=heic.d.ts.map