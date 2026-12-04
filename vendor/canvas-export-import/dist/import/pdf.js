/**
 * Импорт PDF: страница → frame + image-узел с растром страницы. Векторный разбор — не делаем (PLAN этап 6).
 * Рендер страниц инжектируется (PdfPageRenderer): Node — `@videal-doc/canvas-export-import/node`
 * (pdfjs-dist + @napi-rs/canvas), браузер — `…/browser` (pdfjs-dist + <canvas>).
 */
import { createNode, indexKeys } from '../adapter.js';
export class PdfImportError extends Error {
}
export async function importPdfWith(renderer, bytes, o = {}) {
    const maxBytes = o.maxBytes ?? 50 * 1024 * 1024;
    if (bytes.length > maxBytes)
        throw new PdfImportError(`PDF больше лимита ${maxBytes} байт`);
    if (!(bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46))
        throw new PdfImportError('Это не PDF (нет сигнатуры %PDF)');
    const scale = o.scale ?? 2;
    if (!(scale > 0 && scale <= 8))
        throw new PdfImportError('scale должен быть в (0, 8]');
    const maxPages = o.maxPages ?? 50;
    const maxPixels = o.maxPixels ?? 40_000_000;
    let c = 0;
    const stamp = Date.now().toString(36);
    const gen = o.idGenerator ?? (() => `pdf_${stamp}_${(++c).toString(36)}`);
    const doc = await renderer.open(bytes);
    const warnings = [];
    const nodes = {};
    const frameIds = [];
    const assets = [];
    try {
        let list = o.pages?.length ? o.pages.filter((p) => p >= 1 && p <= doc.pageCount) : Array.from({ length: doc.pageCount }, (_, i) => i + 1);
        if (list.length > maxPages) {
            warnings.push(`импортированы первые ${maxPages} из ${list.length} страниц`);
            list = list.slice(0, maxPages);
        }
        let x = o.x ?? 0;
        const frameKeys = indexKeys(list.length, o.afterIndex ?? null, o.beforeIndex ?? null);
        const [imageKey] = indexKeys(1);
        for (const [i, pageNo] of list.entries()) {
            let s = scale;
            let r = await doc.render(pageNo - 1, s);
            if (r.width * r.height > maxPixels) {
                s = scale * Math.sqrt(maxPixels / (r.width * r.height)) * 0.99;
                warnings.push(`страница ${pageNo}: растр уменьшен до scale=${s.toFixed(2)}`);
                r = await doc.render(pageNo - 1, s);
            }
            const frameId = gen(), imageId = gen(), assetId = `asset_${gen()}`;
            const fw = Math.round(r.pageWidth * 1000) / 1000, fh = Math.round(r.pageHeight * 1000) / 1000;
            nodes[frameId] = createNode({ id: frameId, type: 'frame', parentId: o.parentId ?? null, index: frameKeys[i], name: `${o.name ?? 'PDF'} — стр. ${pageNo}`, x, y: o.y ?? 0, w: fw, h: fh, fills: [{ type: 'solid', color: '#FFFFFF' }] });
            nodes[imageId] = createNode({ id: imageId, type: 'image', parentId: frameId, index: imageKey, name: `Страница ${pageNo}`, x: 0, y: 0, w: fw, h: fh, assetId, fit: 'fill', locked: true });
            assets.push({ assetId, mime: 'image/png', bytes: r.png, width: r.width, height: r.height });
            frameIds.push(frameId);
            x += fw + (o.gap ?? 40);
        }
        return { nodes, frameIds, assets, pageCount: doc.pageCount, warnings };
    }
    finally {
        await doc.close();
    }
}
//# sourceMappingURL=pdf.js.map