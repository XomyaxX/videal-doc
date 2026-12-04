import { AssetError } from '../core/errors.js';
import { DEFAULT_LIMITS, assertSize } from '../core/limits.js';
import { sniffMedia } from '../core/sniff.js';
import { loadSharp, toBuffer } from './sharp.js';
/** GIF → первый кадр PNG через sharp (PLAN §9.5: на холст — PNG, оригинал GIF хранится отдельно). */
export async function gifToStill(buf, o = {}) {
    assertSize(buf.length, o.maxBytes ?? DEFAULT_LIMITS.imageBytes, 'gif');
    if (sniffMedia(buf).kind !== 'gif')
        throw new AssetError('UNSUPPORTED_TYPE', 'Это не GIF');
    const maxPixels = o.maxPixels ?? DEFAULT_LIMITS.maxPixels;
    const sharp = await loadSharp();
    const input = toBuffer(buf);
    let meta;
    try {
        meta = await sharp(input, { animated: true, failOn: 'error', limitInputPixels: false }).metadata(); // только заголовок; лимит проверяем сами
    }
    catch {
        throw new AssetError('DECODE_FAILED', 'Не удалось прочитать GIF');
    }
    const frames = Math.max(1, meta.pages ?? 1);
    const width = meta.width ?? 0;
    const height = meta.pageHeight ?? meta.height ?? 0;
    if (!width || !height)
        throw new AssetError('DECODE_FAILED', 'Не удалось прочитать GIF');
    if (width * height > maxPixels)
        throw new AssetError('TOO_MANY_PIXELS', 'GIF слишком большой по размеру в пикселях', { width, height });
    try {
        const { data, info } = await sharp(input, { page: 0, pages: 1, failOn: 'error', limitInputPixels: maxPixels })
            .png({ compressionLevel: 6 })
            .toBuffer({ resolveWithObject: true });
        return { png: new Uint8Array(data), width: info.width, height: info.height, frames, delayMs: meta.delay ?? [], loop: meta.loop ?? null };
    }
    catch {
        throw new AssetError('DECODE_FAILED', 'Не удалось прочитать первый кадр GIF');
    }
}
//# sourceMappingURL=gif.js.map