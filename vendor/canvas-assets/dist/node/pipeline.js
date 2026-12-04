/**
 * Единая точка для uploadCanvasAsset (предложение интегратору — integration/canvas-assets.diff):
 * определяет тип по содержимому, проверяет лимиты и возвращает, что положить на холст и что хранить.
 * Чистая функция: без БД и диска.
 */
import { AssetError } from '../core/errors.js';
import { DEFAULT_ACCEPT, acceptList, assertSize, resolveLimits } from '../core/limits.js';
import { canonicalName, sniffMedia } from '../core/sniff.js';
import { gifToStill } from './gif.js';
import { heicToJpeg } from './heic.js';
import { imageInfo, svgToPng } from './raster.js';
import { sanitizeSvg } from './svg.js';
const DISABLED = {
    heic: 'Фото HEIC пока не принимаются — сохраните как JPEG',
    svg: 'SVG сюда не вставляется — используйте «Импорт SVG»',
    video: 'Видео пока не поддерживаются',
    gif: 'GIF пока не принимаются',
};
export async function processCanvasUpload(input, o = {}) {
    const L = resolveLimits(o.limits);
    const flags = { ...DEFAULT_ACCEPT, ...(o.accept ?? {}) };
    const name = input.name ?? '';
    const buf = input.bytes;
    if (!buf || buf.length === 0)
        throw new AssetError('EMPTY', 'Пустой файл');
    const s = sniffMedia(buf, name);
    // Как в CRM: сначала размер (413), потом тип (415). Текст — по распознанному типу («Фото больше 25 МБ»),
    // для нераспознанного — общий потолок (наибольший из включённых лимитов) и «Файл больше …».
    if (s.kind)
        assertSize(buf.length, limitFor(s.kind, L), s.kind);
    else
        assertSize(buf.length, Math.max(L.imageBytes, flags.heic ? L.heicBytes : 0, flags.svg ? L.svgBytes : 0, flags.video ? L.videoBytes : 0), 'file');
    const warnings = [];
    if (!s.mime || !s.kind) {
        const what = s.mime === 'image/avif' ? 'AVIF' : s.mime === 'video/quicktime' ? 'MOV' : s.mime === 'video/x-matroska' ? 'MKV' : null;
        throw new AssetError('UNSUPPORTED_TYPE', what ? `${what} не поддерживается. ${acceptList(flags).hint}` : acceptList(flags).hint, { mime: s.mime });
    }
    if (!flags[s.kind] && s.kind !== 'image')
        throw new AssetError('TYPE_DISABLED', DISABLED[s.kind] ?? acceptList(flags).hint, { kind: s.kind });
    if (s.extMismatch)
        warnings.push(`Расширение файла не совпадает с содержимым — сохранено как ${s.ext}`);
    const part = (bytes, mime, width, height, fallback = 'photo') => ({ bytes, mime, width, height, name: canonicalName(name, mime, fallback) });
    switch (s.kind) {
        case 'image': {
            const info = await imageInfo(buf, { maxBytes: L.imageBytes, maxPixels: L.maxPixels });
            const asset = part(buf, info.mime, info.width, info.height);
            return { kind: 'image', sourceKind: 'image', sourceMime: info.mime, asset, original: null, poster: null, raster: strip(asset), removed: [], warnings };
        }
        case 'gif': {
            const g = await gifToStill(buf, { maxBytes: L.imageBytes, maxPixels: L.maxPixels });
            const asset = part(g.png, 'image/png', g.width, g.height);
            const original = part(buf, 'image/gif', g.width, g.height);
            if (g.frames > 1)
                warnings.push(`Анимированный GIF (${g.frames} кадр.) — на холсте первый кадр, оригинал открывается по клику`);
            return { kind: 'gif', sourceKind: 'gif', sourceMime: 'image/gif', asset, original, poster: asset, raster: strip(asset), frames: g.frames, removed: [], warnings };
        }
        case 'heic': {
            const h = await heicToJpeg(buf, { maxBytes: L.heicBytes, maxPixels: L.maxPixels, ...(o.heic ?? {}) });
            assertSize(h.jpeg.length, L.imageBytes, 'image');
            const asset = part(h.jpeg, 'image/jpeg', h.width, h.height);
            const original = part(buf, s.mime, h.width, h.height);
            return { kind: 'image', sourceKind: 'heic', sourceMime: s.mime, asset, original, poster: null, raster: strip(asset), removed: [], warnings };
        }
        case 'svg': {
            const r = sanitizeSvg(buf, { maxBytes: L.svgBytes, maxDepth: L.svgMaxDepth, maxNodes: L.svgMaxNodes });
            const bytes = new TextEncoder().encode(r.svg);
            const asset = part(bytes, 'image/svg+xml', r.width, r.height, 'vector');
            let poster = null;
            if (o.svgRaster !== false) {
                try {
                    const p = await svgToPng(r.svg, { maxPixels: L.maxPixels, ...(o.fontFiles ? { fontFiles: o.fontFiles } : {}) });
                    poster = { ...part(p.png, 'image/png', p.width, p.height, 'vector'), name: canonicalName(name.replace(/\.[^.]+$/, '') + '-preview', 'image/png', 'vector-preview') };
                }
                catch {
                    warnings.push('Не удалось сделать превью SVG');
                }
            }
            if (r.removed.length)
                warnings.push(`Из SVG удалено небезопасное: ${r.removed.length}`);
            // Оригинал SVG не хранится: небезопасный текст не должен попасть в отдачу.
            return { kind: 'svg', sourceKind: 'svg', sourceMime: 'image/svg+xml', asset, original: null, poster, raster: poster ? strip(poster) : null, removed: r.removed, warnings };
        }
        case 'video': {
            assertSize(buf.length, L.videoBytes, 'video');
            let poster = null;
            if (o.videoPoster?.png) {
                const p = o.videoPoster.png;
                assertSize(p.length, L.posterBytes, 'poster');
                if (sniffMedia(p).mime !== 'image/png')
                    throw new AssetError('POSTER_INVALID', 'Постер видео должен быть PNG');
                const info = await imageInfo(p, { maxBytes: L.posterBytes, maxPixels: L.maxPixels });
                poster = { ...part(p, 'image/png', info.width, info.height, 'video'), name: canonicalName(name.replace(/\.[^.]+$/, '') + '-poster', 'image/png', 'video-poster') };
            }
            else
                warnings.push('Нет кадра-превью видео (браузер не прислал постер)');
            const asset = part(buf, s.mime, poster?.width ?? 0, poster?.height ?? 0, 'video');
            const dur = o.videoPoster?.durationSec;
            return { kind: 'video', sourceKind: 'video', sourceMime: s.mime, asset, original: null, poster, raster: poster ? strip(poster) : null, ...(dur !== undefined ? { durationSec: dur } : {}), removed: [], warnings };
        }
    }
}
const limitFor = (k, L) => (k === 'heic' ? L.heicBytes : k === 'svg' ? L.svgBytes : k === 'video' ? L.videoBytes : L.imageBytes);
const strip = (p) => ({ bytes: p.bytes, mime: p.mime, width: p.width, height: p.height });
/** Быстрая проверка до чтения всего тела (по первым байтам и размеру) — для раннего 413/415. */
export function precheckUpload(head, size, name, o = {}) {
    const L = resolveLimits(o.limits);
    const flags = { ...DEFAULT_ACCEPT, ...(o.accept ?? {}) };
    const s = sniffMedia(head, name);
    if (!s.kind || !s.mime)
        throw new AssetError('UNSUPPORTED_TYPE', acceptList(flags).hint, { mime: s.mime });
    if (s.kind !== 'image' && !flags[s.kind])
        throw new AssetError('TYPE_DISABLED', DISABLED[s.kind] ?? acceptList(flags).hint, { kind: s.kind });
    const limit = limitFor(s.kind, L);
    assertSize(size, limit, s.kind);
    return { kind: s.kind, mime: s.mime, limit };
}
//# sourceMappingURL=pipeline.js.map