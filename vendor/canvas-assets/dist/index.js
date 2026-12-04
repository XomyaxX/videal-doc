/** @videal-doc/canvas-assets — серверный вход (Node ≥ 22). Браузер: '@videal-doc/canvas-assets/browser'. */
export * from './core/index.js';
export { gifToStill } from './node/gif.js';
export { sanitizeSvg, measureSvgStructure, SVG_RESPONSE_HEADERS } from './node/svg.js';
export { heicToJpeg, shutdownHeic, heicQueueSize } from './node/heic.js';
export { imageInfo, svgToPng } from './node/raster.js';
export { processCanvasUpload, precheckUpload } from './node/pipeline.js';
//# sourceMappingURL=index.js.map