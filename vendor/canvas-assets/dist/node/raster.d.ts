export interface ImageInfo {
    mime: string;
    width: number;
    height: number;
    hasAlpha: boolean;
    orientation: number | null;
}
/** Размеры JPEG/PNG/WebP с учётом EXIF-ориентации (как makePreview в canvas-assets.ts). */
export declare function imageInfo(buf: Uint8Array, o?: {
    maxBytes?: number;
    maxPixels?: number;
}): Promise<ImageInfo>;
/**
 * Растровое превью санитизированного SVG — для списка, панели ассетов и resolveAsset (export-import
 * принимает только PNG/JPEG/WebP/GIF). Рисует resvg (@resvg/resvg-js, Rust, тот же, что в export-import),
 * а не librsvg из sharp: librsvg в sharp < 0.35.5 — CVE-2026-96889 (GHSA-wq5f-xc86-pv6w, RCE на glibc).
 * Сеть и системные шрифты не используются; шрифты — fontFiles (например ttfFiles() из @videal-doc/canvas-fonts).
 * Вызывать только после sanitizeSvg.
 */
export declare function svgToPng(svg: string, o?: {
    maxEdge?: number;
    maxPixels?: number;
    fontFiles?: string[];
    defaultFontFamily?: string;
}): Promise<{
    png: Uint8Array;
    width: number;
    height: number;
}>;
//# sourceMappingURL=raster.d.ts.map