// Клиентская точка входа (браузер): всё изоморфное + PDF через браузерный DOM, импорт PDF через <canvas>.
import { jsPDF } from 'jspdf';
import { svg2pdf } from 'svg2pdf.js';
import { normalizeDoc } from '../adapter.js';
import { prefetchAssets } from '../export/assets.js';
import { buildPdf } from '../export/pdf-core.js';
import { importPdfWith } from '../import/pdf.js';
import { assertNotEmpty, renderSvg, resolveFrameIds } from '../export/svg.js';
export * from '../index.js';
export { buildPdf, topLevelFrames, pickPdfFace } from '../export/pdf-core.js';
/** DOM-окружение браузера для svg2pdf (SVG временно вставляется в скрытый контейнер для измерения текста). */
export function browserEnv() {
    const holder = document.createElement('div');
    holder.style.cssText = 'position:absolute;left:-99999px;top:0;width:0;height:0;overflow:hidden;visibility:hidden';
    return {
        jsPDF: jsPDF,
        svg2pdf: svg2pdf,
        parseSvg(svg) {
            const d = new DOMParser().parseFromString(svg, 'image/svg+xml');
            if (d.getElementsByTagName('parsererror').length)
                throw new Error('svg2pdf: некорректный SVG');
            const el = document.importNode(d.documentElement, true);
            holder.appendChild(el);
            return el;
        },
        async run(fn) {
            document.body.appendChild(holder);
            try {
                return await fn();
            }
            finally {
                holder.remove();
            }
        },
    };
}
/** Клиентский PDF. Шрифты (TTF-байты) передайте явно: fetch('/fonts/DejaVuSans.ttf') — локально, без CDN. */
export async function exportPdf(raw, o) {
    const doc = normalizeDoc(raw);
    const picked = resolveFrameIds(doc, o.frameIds); // FrameNotFoundError — до загрузки ассетов
    const assetResolver = o.assetResolver ?? (o.resolveAsset ? await prefetchAssets(doc, o.resolveAsset, picked?.frames.map((f) => f.id), { assetTimeoutMs: o.assetTimeoutMs }) : undefined);
    return buildPdf(doc, { ...o, assetResolver }, browserEnv());
}
/** PNG на клиенте: SVG → <img> → <canvas>. Шрифты должны быть подключены через @font-face (локально). */
export async function exportPngBrowser(raw, o = {}) {
    const doc = normalizeDoc(raw);
    const assetResolver = o.assetResolver ?? (o.resolveAsset ? await prefetchAssets(doc, o.resolveAsset, undefined, { assetTimeoutMs: o.assetTimeoutMs }) : undefined);
    const rendered = renderSvg(doc, { ...o, assetResolver });
    assertNotEmpty(rendered);
    const { svg, width, height } = rendered;
    const scale = o.scale ?? 1;
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    try {
        const img = new Image();
        img.decoding = 'async';
        img.src = url;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = Math.round(width * scale);
        c.height = Math.round(height * scale);
        const ctx = c.getContext('2d');
        ctx.drawImage(img, 0, 0, c.width, c.height);
        return await new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('toBlob failed'))), 'image/png'));
    }
    finally {
        URL.revokeObjectURL(url);
    }
}
/**
 * Рендерер PDF для браузера. workerSrc — локальный путь к pdf.worker.min.mjs (скопируйте в /public, без CDN).
 */
export function browserPdfRenderer(workerSrc) {
    return {
        async open(bytes) {
            const pdfjs = await import('pdfjs-dist');
            pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;
            const task = pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, enableXfa: false });
            const doc = await task.promise;
            return {
                pageCount: doc.numPages,
                async render(i, scale) {
                    const page = await doc.getPage(i + 1);
                    const base = page.getViewport({ scale: 1 });
                    const vp = page.getViewport({ scale });
                    const c = document.createElement('canvas');
                    c.width = Math.ceil(vp.width);
                    c.height = Math.ceil(vp.height);
                    const ctx = c.getContext('2d');
                    ctx.fillStyle = '#fff';
                    ctx.fillRect(0, 0, c.width, c.height);
                    await page.render({ canvas: c, canvasContext: ctx, viewport: vp }).promise;
                    const blob = await new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('toBlob failed'))), 'image/png'));
                    page.cleanup();
                    return { png: new Uint8Array(await blob.arrayBuffer()), width: c.width, height: c.height, pageWidth: base.width, pageHeight: base.height };
                },
                async close() { await task.destroy(); },
            };
        },
    };
}
export function importPdf(bytes, o) {
    return importPdfWith(browserPdfRenderer(o.workerSrc), bytes, o);
}
//# sourceMappingURL=index.js.map