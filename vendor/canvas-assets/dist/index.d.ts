/** @videal-doc/canvas-assets — серверный вход (Node ≥ 22). Браузер: '@videal-doc/canvas-assets/browser'. */
export * from './core/index.js';
export { gifToStill, type GifStill, type GifOptions } from './node/gif.js';
export { sanitizeSvg, measureSvgStructure, SVG_RESPONSE_HEADERS, type SvgSanitizeOptions, type SvgSanitizeResult } from './node/svg.js';
export { heicToJpeg, shutdownHeic, heicQueueSize, type HeicOptions, type HeicResult } from './node/heic.js';
export { imageInfo, svgToPng, type ImageInfo } from './node/raster.js';
export { processCanvasUpload, precheckUpload, type ProcessedUpload, type ProcessOptions, type ResolvedAsset, type StoredPart } from './node/pipeline.js';
//# sourceMappingURL=index.d.ts.map