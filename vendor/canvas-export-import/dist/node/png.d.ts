import { type SvgExportOptions } from '../export/svg.js';
import type { RawDoc, ResolveAsset, SceneDoc } from '../types.js';
export interface PngExportOptions extends SvgExportOptions {
    /** Масштаб ×1/×2/×3 (допускается 0.5–4). */
    scale?: number;
    /** Асинхронный резолвер картинок (SCHEMA §2.1); альтернатива assetResolver. */
    resolveAsset?: ResolveAsset;
    /** Таймаут на один resolveAsset, мс (по умолчанию 15000; 0 — без таймаута) → ExportTimeoutError (504). */
    assetTimeoutMs?: number;
    /** Пути к локальным TTF/OTF (без CDN). По умолчанию — DejaVuSans из системы, если есть. */
    fontFiles?: string[];
    fontDirs?: string[];
    /** Семейство по умолчанию, если шрифт узла не найден. */
    defaultFontFamily?: string;
    /** Загружать системные шрифты (по умолчанию false — детерминированный результат). */
    loadSystemFonts?: boolean;
    /** Перенос строк через @napi-rs/canvas (по умолчанию true, если модуль доступен). */
    measure?: boolean;
}
export interface PngResult {
    png: Uint8Array;
    width: number;
    height: number;
    svg: string;
    warnings: string[];
}
export declare function defaultFontFiles(): string[];
/** SVG → PNG через resvg (сервер). */
export declare function svgToPng(svg: string, o?: Pick<PngExportOptions, 'scale' | 'fontFiles' | 'fontDirs' | 'defaultFontFamily' | 'loadSystemFonts' | 'background'>): {
    png: Uint8Array;
    width: number;
    height: number;
};
/** Экспорт сцены в PNG: размер = round(w·scale) × round(h·scale). */
export declare function exportPngWithInfo(raw: RawDoc | SceneDoc, o?: PngExportOptions): Promise<PngResult>;
export declare function exportPng(raw: RawDoc | SceneDoc, o?: PngExportOptions): Promise<Uint8Array>;
//# sourceMappingURL=png.d.ts.map