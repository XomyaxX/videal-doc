// Изоморфная часть (браузер + Node): без нативных модулей и DOM.
export * from './types.js';
export { normalizeDoc, normalizeNode, childrenOf, compareIndex, createNode, toRawNode, toRawNodeParts, indexAt, indexKeys, deltaToRuns, normPartialStyle, runStyleToAttrs, runsToDelta, applyRunsToYText, DEFAULT_TEXT_STYLE, DEFAULT_LAYOUT, TEXT_NODE_TYPES, EMBED_CHAR, } from './adapter.js';
export { isValidIndex, generateKeyBetween, generateNKeysBetween } from './util/order-key.js';
export { absoluteBox, absoluteMatrix, localMatrix, shapePath } from './geometry.js';
export { sceneToSvg, renderSvg, nodeToSvgSnippet, layoutText, exportTargets, EmptySceneError, FrameNotFoundError, resolveFrameIds, assertNotEmpty } from './export/svg.js';
export { prefetchAssets, collectAssetIds, collectAssetRefs } from './export/assets.js';
export { ExportTimeoutError, withTimeout, DEFAULT_ASSET_TIMEOUT_MS, DEFAULT_PAGE_TIMEOUT_MS } from './export/timeout.js';
export { sanitizeSvg, SvgSanitizeError } from './import/sanitize.js';
export { importSvg } from './import/svg.js';
export { importPdfWith } from './import/pdf.js';
export { nodeToCss, colorFormats, distanceBetween } from './inspect/css.js';
//# sourceMappingURL=index.js.map