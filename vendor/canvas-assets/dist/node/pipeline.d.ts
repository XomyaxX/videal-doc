import { type AcceptFlags, type AssetLimits } from '../core/limits.js';
import { type MediaKind } from '../core/sniff.js';
import { type HeicOptions } from './heic.js';
/** Совместимо с resolveAsset(assetId) export-import / SCHEMA §2.1. */
export interface ResolvedAsset {
    bytes: Uint8Array;
    mime: string;
    width: number;
    height: number;
}
export interface StoredPart extends ResolvedAsset {
    name: string;
}
export interface ProcessedUpload {
    /** CanvasAsset.kind (SCHEMA §3.4): image | svg | gif | video. HEIC после конвертации — 'image'. */
    kind: 'image' | 'svg' | 'gif' | 'video';
    /** Исходный тип по содержимому. */
    sourceKind: MediaKind;
    sourceMime: string;
    /** Что идёт на холст (StoredFile, CanvasAsset.storedFileId): JPEG/PNG/WebP, PNG-кадр GIF, JPEG из HEIC, санитизированный SVG, видео как есть. */
    asset: StoredPart;
    /** Оригинал, если на холст идёт конвертированная копия (GIF, HEIC) → CanvasAsset.originalFileId. */
    original: StoredPart | null;
    /** Кадр-превью: видео (от браузера), GIF (= asset), SVG (растр для списка/экспорта) → posterFileId / previewStoredFileId. */
    poster: StoredPart | null;
    /** Растр для resolveAsset export-import (PNG/JPEG/WebP/GIF): asset для фото, кадр для GIF/видео, PNG для SVG. */
    raster: ResolvedAsset | null;
    frames?: number;
    durationSec?: number;
    /** Что удалил санитайзер SVG. */
    removed: string[];
    warnings: string[];
}
export interface ProcessOptions {
    limits?: Partial<AssetLimits>;
    /** Какие типы принимать (по умолчанию: JPEG/PNG/WebP/GIF; HEIC/SVG/видео — включаются интегратором). */
    accept?: AcceptFlags;
    heic?: Pick<HeicOptions, 'quality' | 'mode' | 'maxQueue' | 'idleMs' | 'mozjpeg'>;
    /** Видео: PNG-постер, снятый в браузере (videoPoster), и длительность. */
    videoPoster?: {
        png: Uint8Array;
        durationSec?: number;
    } | null;
    /** Делать PNG-превью для SVG (по умолчанию true; нужен @resvg/resvg-js). */
    svgRaster?: boolean;
    /** TTF для текста в превью SVG (например ttfFiles() из @videal-doc/canvas-fonts). */
    fontFiles?: string[];
}
export declare function processCanvasUpload(input: {
    bytes: Uint8Array;
    name?: string;
}, o?: ProcessOptions): Promise<ProcessedUpload>;
/** Быстрая проверка до чтения всего тела (по первым байтам и размеру) — для раннего 413/415. */
export declare function precheckUpload(head: Uint8Array, size: number, name: string, o?: Pick<ProcessOptions, 'limits' | 'accept'>): {
    kind: MediaKind;
    mime: string;
    limit: number;
};
//# sourceMappingURL=pipeline.d.ts.map