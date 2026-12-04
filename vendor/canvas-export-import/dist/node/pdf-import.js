import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { importPdfWith } from '../import/pdf.js';
/**
 * Рендерер страниц PDF для Node: pdfjs-dist (legacy-сборка) + @napi-rs/canvas.
 * Безопасность: isEvalSupported=false, без XFA, без скриптов, шрифты — из пакета (без сети).
 */
export function nodePdfRenderer() {
    return {
        async open(bytes) {
            const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
            const canvasMod = await import('@napi-rs/canvas');
            const req = createRequire(import.meta.url);
            const root = dirname(req.resolve('pdfjs-dist/package.json'));
            const task = pdfjs.getDocument({
                data: new Uint8Array(bytes), // pdfjs может «забрать» буфер
                isEvalSupported: false,
                enableXfa: false,
                disableFontFace: true,
                useSystemFonts: false,
                stopAtErrors: false,
                standardFontDataUrl: pathToFileURL(join(root, 'standard_fonts') + '/').href,
                cMapUrl: pathToFileURL(join(root, 'cmaps') + '/').href,
                cMapPacked: true,
                wasmUrl: pathToFileURL(join(root, 'wasm') + '/').href,
                verbosity: 0,
            });
            const doc = await task.promise;
            return {
                pageCount: doc.numPages,
                async render(i, scale) {
                    const page = await doc.getPage(i + 1);
                    const base = page.getViewport({ scale: 1 });
                    // 1 pt PDF = 1 px холста (как у Figma: A4 = 595×842)
                    const vp = page.getViewport({ scale });
                    const w = Math.max(1, Math.ceil(vp.width)), h = Math.max(1, Math.ceil(vp.height));
                    const factory = doc.canvasFactory;
                    // canvasFactory документа: pdf.js 4.x требует контекст/Path2D из «своего» экземпляра @napi-rs/canvas
                    const made = factory ? factory.create(w, h) : null;
                    const canvas = made ? made.canvas : canvasMod.createCanvas(w, h);
                    const ctx = made ? made.context : canvas.getContext('2d');
                    ctx.fillStyle = '#ffffff';
                    ctx.fillRect(0, 0, w, h);
                    await page.render({ canvas: canvas, canvasContext: ctx, viewport: vp, intent: 'print' }).promise;
                    const png = new Uint8Array(await canvas.encode('png'));
                    page.cleanup();
                    return { png, width: w, height: h, pageWidth: base.width, pageHeight: base.height };
                },
                async close() { await task.destroy(); },
            };
        },
    };
}
/** Импорт PDF в Node: frame на страницу + image-узел с растром (assets — PNG-байты для files.ts). */
export function importPdf(bytes, o = {}) {
    return importPdfWith(nodePdfRenderer(), bytes, o);
}
//# sourceMappingURL=pdf-import.js.map