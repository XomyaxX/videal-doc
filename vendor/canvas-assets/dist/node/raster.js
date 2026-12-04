import { AssetError } from '../core/errors.js';
import { DEFAULT_LIMITS, assertSize } from '../core/limits.js';
import { sniffMedia } from '../core/sniff.js';
import { loadSharp, toBuffer } from './sharp.js';
/** Размеры JPEG/PNG/WebP с учётом EXIF-ориентации (как makePreview в canvas-assets.ts). */
export async function imageInfo(buf, o = {}) {
    assertSize(buf.length, o.maxBytes ?? DEFAULT_LIMITS.imageBytes, 'image');
    const s = sniffMedia(buf);
    if (s.kind !== 'image' || !s.mime)
        throw new AssetError('UNSUPPORTED_TYPE', 'Можно только JPEG, PNG или WebP');
    const sharp = await loadSharp();
    let meta;
    try {
        meta = await sharp(toBuffer(buf), { failOn: 'error', limitInputPixels: false }).metadata(); // только заголовок; лимит ниже
    }
    catch {
        throw new AssetError('DECODE_FAILED', 'Не удалось прочитать картинку');
    }
    let width = meta.width ?? 0;
    let height = meta.height ?? 0;
    if (width * height > (o.maxPixels ?? DEFAULT_LIMITS.maxPixels))
        throw new AssetError('TOO_MANY_PIXELS', 'Картинка слишком большая по размеру в пикселях', { width, height });
    if (meta.orientation && meta.orientation >= 5)
        [width, height] = [height, width];
    return { mime: s.mime, width, height, hasAlpha: !!meta.hasAlpha, orientation: meta.orientation ?? null };
}
/**
 * Растровое превью санитизированного SVG — для списка, панели ассетов и resolveAsset (export-import
 * принимает только PNG/JPEG/WebP/GIF). Рисует resvg (@resvg/resvg-js, Rust, тот же, что в export-import),
 * а не librsvg из sharp: librsvg в sharp < 0.35.5 — CVE-2026-96889 (GHSA-wq5f-xc86-pv6w, RCE на glibc).
 * Сеть и системные шрифты не используются; шрифты — fontFiles (например ttfFiles() из @videal-doc/canvas-fonts).
 * Вызывать только после sanitizeSvg.
 */
export async function svgToPng(svg, o = {}) {
    let Resvg;
    try {
        ({ Resvg } = await import('@resvg/resvg-js'));
    }
    catch {
        throw new AssetError('DECODE_FAILED', 'Превью SVG недоступно на сервере (нет @resvg/resvg-js)');
    }
    const maxEdge = o.maxEdge ?? 1600;
    const maxPixels = o.maxPixels ?? DEFAULT_LIMITS.maxPixels;
    const font = { loadSystemFonts: false, fontFiles: o.fontFiles ?? [], defaultFontFamily: o.defaultFontFamily ?? 'DejaVu Sans' };
    try {
        const probe = new Resvg(svg, { font, fitTo: { mode: 'original' } });
        const w0 = probe.width, h0 = probe.height;
        if (!(w0 > 0 && h0 > 0))
            throw new Error('empty');
        const k = Math.min(1, maxEdge / Math.max(w0, h0));
        const tw = Math.max(1, Math.round(w0 * k)), th = Math.max(1, Math.round(h0 * k));
        if (tw * th > maxPixels)
            throw new AssetError('TOO_MANY_PIXELS', 'SVG слишком большой для превью');
        const img = new Resvg(svg, { font, fitTo: w0 >= h0 ? { mode: 'width', value: tw } : { mode: 'height', value: th } }).render();
        return { png: new Uint8Array(img.asPng()), width: img.width, height: img.height };
    }
    catch (e) {
        if (e instanceof AssetError)
            throw e;
        throw new AssetError('DECODE_FAILED', 'Не удалось нарисовать SVG');
    }
}
//# sourceMappingURL=raster.js.map