import { JSDOM } from 'jsdom';
import { buildPdf } from '../export/pdf-core.js';
import { prefetchAssets } from '../export/assets.js';
import { resolveFrameIds } from '../export/svg.js';
import { normalizeDoc } from '../adapter.js';
import { imageSize } from '../import/svg.js';
import { fromBase64 } from '../util/base64.js';
import { SYSTEM_DEJAVU, createMeasureText, firstExisting, readFont } from './fonts.js';
const GLOBALS = ['window', 'document', 'DOMParser', 'Node', 'Element', 'SVGElement', 'navigator', 'getComputedStyle', 'HTMLElement', 'HTMLCanvasElement', 'Image', 'XMLSerializer'];
let queue = Promise.resolve();
/** jsdom-окружение для svg2pdf. Глобалы ставятся на время вызова; вызовы сериализуются очередью. */
export async function jsdomEnv(fonts = []) {
    const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', { pretendToBeVisual: false });
    const win = dom.window;
    await polyfillTextMeasure(dom, fonts);
    const imageWarnings = [];
    win.Image = makeImageShim(imageWarnings);
    // У svg2pdf.js "type":"module" без поля exports, а main указывает на UMD — в Node берём ES-сборку явно.
    const { jsPDF } = await import('jspdf');
    // @ts-expect-error — у глубокого пути нет d.ts, тип задаём ниже
    const mod = (await import('svg2pdf.js/dist/svg2pdf.es.min.js'));
    const svg2pdf = mod.svg2pdf;
    return {
        jsPDF, svg2pdf, imageWarnings,
        parseSvg(svg) {
            const d = new (dom.window.DOMParser)().parseFromString(svg, 'image/svg+xml');
            const el = d.documentElement;
            if (el.nodeName === 'parsererror' || d.getElementsByTagName('parsererror').length)
                throw new Error('svg2pdf: некорректный SVG');
            const imported = dom.window.document.importNode(el, true);
            dom.window.document.body.appendChild(imported);
            return imported;
        },
        run(fn) {
            const job = queue.then(async () => {
                const g = globalThis;
                const saved = new Map();
                for (const k of GLOBALS) {
                    saved.set(k, Object.getOwnPropertyDescriptor(g, k));
                    const v = k === 'window' ? win : k === 'getComputedStyle' ? dom.window.getComputedStyle.bind(dom.window) : win[k];
                    Object.defineProperty(g, k, { value: v, configurable: true, writable: true });
                }
                try {
                    return await fn();
                }
                finally {
                    for (const k of GLOBALS) {
                        const d = saved.get(k);
                        if (d)
                            Object.defineProperty(g, k, d);
                        else
                            delete g[k];
                    }
                    dom.window.close();
                }
            });
            queue = job.catch(() => undefined);
            return job;
        },
    };
}
export function defaultPdfFonts() {
    const reg = firstExisting(SYSTEM_DEJAVU.regular), bold = firstExisting(SYSTEM_DEJAVU.bold);
    const out = [];
    if (reg)
        out.push({ family: 'DejaVu Sans', data: readFont(reg), style: 'normal', fileName: 'DejaVuSans.ttf' });
    if (bold)
        out.push({ family: 'DejaVu Sans', data: readFont(bold), style: 'bold', fileName: 'DejaVuSans-Bold.ttf' });
    return out;
}
/** PDF на сервере (Node): одна страница на frame верхнего уровня, кириллица — встроенным TTF. */
export async function exportPdf(raw, o = {}) {
    const doc = normalizeDoc(raw);
    let assetResolver = o.assetResolver;
    const picked = resolveFrameIds(doc, o.frameIds); // FrameNotFoundError — до загрузки ассетов
    if (!assetResolver && o.resolveAsset)
        assetResolver = await prefetchAssets(doc, o.resolveAsset, picked?.frames.map((f) => f.id), { assetTimeoutMs: o.assetTimeoutMs });
    const fonts = o.fonts ?? defaultPdfFonts();
    const measureText = o.measureText ?? (o.measure === false ? undefined : (await createMeasureText([firstExisting(SYSTEM_DEJAVU.regular)].filter((x) => !!x))) ?? undefined);
    return buildPdf(doc, { ...o, fonts, assetResolver, measureText }, await jsdomEnv(fonts));
}
/**
 * svg2pdf измеряет текст (text-anchor middle/end) через canvas.measureText и SVGElement.getBBox —
 * в jsdom их нет. Подставляем @napi-rs/canvas с теми же TTF, что встраиваются в PDF.
 */
async function polyfillTextMeasure(dom, fonts) {
    let c = null;
    try {
        c = await import('@napi-rs/canvas');
    }
    catch {
        c = null;
    }
    const w = dom.window;
    const fallbackFamily = fonts[0]?.family ?? 'sans-serif';
    let ctx = null;
    if (c) {
        for (const f of fonts) {
            try {
                c.GlobalFonts.register(Buffer.from(f.data), f.family);
            }
            catch { /* ignore */ }
            // промежуточный вес регистрируется в PDF как «<family> <weight>» (см. buildPdf) — то же имя для измерения
            const styleWeight = f.style === 'bold' || f.style === 'bolditalic' ? 700 : 400;
            if (f.weight && f.weight !== styleWeight) {
                try {
                    c.GlobalFonts.register(Buffer.from(f.data), `${f.family} ${f.weight}`);
                }
                catch { /* ignore */ }
            }
        }
        ctx = c.createCanvas(1, 1).getContext('2d');
    }
    const measure = (font, text, size) => {
        if (ctx) {
            ctx.font = font;
            return ctx.measureText(text).width;
        }
        return text.length * size * 0.6; // грубая оценка без canvas
    };
    const fakeCtx = {
        font: '16px sans-serif',
        measureText(t) { const m = /(\d+(?:\.\d+)?)px/.exec(this.font); return { width: measure(this.font, t, m ? Number(m[1]) : 16) }; },
    };
    w.HTMLCanvasElement.prototype.getContext = function getContext() { return Object.create(fakeCtx); };
    w.SVGElement.prototype.getBBox = function getBBox() {
        const fam = this.getAttribute('font-family') || fallbackFamily;
        const size = parseFloat(this.getAttribute('font-size') || '16') || 16;
        const font = `${this.getAttribute('font-style') || 'normal'} ${this.getAttribute('font-weight') || 'normal'} ${size}px ${fam}`;
        return { x: 0, y: 0, width: measure(font, this.textContent ?? '', size), height: size };
    };
}
/**
 * Причина зависания 0.1.1–0.1.3: svg2pdf (ImageNode.getImageDimensions) ждёт `new Image()` → onload/onerror.
 * Image из jsdom без пакета `canvas` и без resources:'usable' не грузит src и НЕ вызывает ни onload, ни onerror —
 * промис не завершается никогда, event loop пустеет, Node выходит с кодом 13. Подменяем Image на шим,
 * который читает размер из заголовка data: URI (PNG/JPEG/WebP/GIF) и всегда вызывает onload или onerror.
 */
export function makeImageShim(warnings = []) {
    return class ImageShim {
        width = 0;
        height = 0;
        naturalWidth = 0;
        naturalHeight = 0;
        complete = false;
        onload = null;
        onerror = null;
        _src = '';
        get src() { return this._src; }
        set src(v) {
            this._src = String(v);
            const size = dataUriSize(this._src);
            setTimeout(() => {
                this.complete = true;
                if (size) {
                    this.width = this.naturalWidth = size.width;
                    this.height = this.naturalHeight = size.height;
                    this.onload?.({ type: 'load' });
                }
                else {
                    warnings.push(`картинка не декодирована для PDF (${this._src.slice(0, 40)}…) — пропущена`);
                    this.onerror?.(new Error('image decode failed'));
                }
            }, 0);
        }
        decode() { return new Promise((res, rej) => { const l = this.onload, e = this.onerror; this.onload = (x) => { l?.(x); res(); }; this.onerror = (x) => { e?.(x); rej(x); }; }); }
        addEventListener(t, fn) { if (t === 'load')
            this.onload = fn;
        else if (t === 'error')
            this.onerror = fn; }
        removeEventListener() { }
    };
}
function dataUriSize(src) {
    const m = /^\s*data:([^;,]+)(;[^,]*)?,(.*)$/s.exec(src);
    if (!m)
        return null;
    let mime = m[1].toLowerCase();
    if (mime === 'image/jpg')
        mime = 'image/jpeg';
    const b64 = /;base64/i.test(m[2] ?? '');
    let bytes;
    try {
        bytes = b64 ? fromBase64(m[3].replace(/\s/g, '')) : new TextEncoder().encode(decodeURIComponent(m[3]));
    }
    catch {
        return null;
    }
    const s = imageSize(bytes, mime);
    return s && s.width > 0 && s.height > 0 ? s : null;
}
//# sourceMappingURL=pdf.js.map