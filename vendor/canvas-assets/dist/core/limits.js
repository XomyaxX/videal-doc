import { AssetError, formatBytesRu } from './errors.js';
const MB = 1024 * 1024;
export const DEFAULT_LIMITS = Object.freeze({
    imageBytes: 25 * MB,
    heicBytes: 25 * MB,
    svgBytes: 25 * MB,
    videoBytes: 15 * MB,
    posterBytes: 2 * MB,
    maxPixels: 120_000_000, // как limitInputPixels в canvas-assets.ts
    svgMaxDepth: 64,
    svgMaxNodes: 50_000,
});
function mbFromEnv(v, fallback) {
    if (v === undefined || v === '')
        return fallback;
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? Math.round(n * MB) : fallback;
}
/** Лимиты из env (CANVAS_MAX_IMAGE_MB, CANVAS_MAX_HEIC_MB, CANVAS_MAX_SVG_MB, CANVAS_MAX_VIDEO_MB) поверх умолчаний. */
export function limitsFromEnv(env = {}, base = {}) {
    const b = { ...DEFAULT_LIMITS, ...base };
    const imageBytes = mbFromEnv(env.CANVAS_MAX_IMAGE_MB, b.imageBytes);
    // HEIC и SVG по умолчанию следуют лимиту фото (BRIEF: «лимит входа — CANVAS_MAX_IMAGE_MB»), если их не задали явно.
    return {
        ...b,
        imageBytes,
        heicBytes: mbFromEnv(env.CANVAS_MAX_HEIC_MB, base.heicBytes ?? imageBytes),
        svgBytes: mbFromEnv(env.CANVAS_MAX_SVG_MB, base.svgBytes ?? imageBytes),
        videoBytes: mbFromEnv(env.CANVAS_MAX_VIDEO_MB, b.videoBytes),
    };
}
export const resolveLimits = (l) => ({ ...DEFAULT_LIMITS, ...(l ?? {}) });
const WHAT = {
    image: 'Фото', file: 'Файл', gif: 'GIF', heic: 'Фото HEIC', svg: 'SVG', video: 'Видео', poster: 'Постер видео',
};
/** Бросает AssetError TOO_LARGE (413) с русским текстом «Фото больше 25 МБ». */
export function assertSize(bytes, limit, kind = 'image') {
    if (bytes === 0)
        throw new AssetError('EMPTY', 'Пустой файл');
    if (bytes > limit) {
        throw new AssetError('TOO_LARGE', `${WHAT[kind] ?? 'Файл'} больше ${formatBytesRu(limit)}`, { limitBytes: limit, sizeBytes: bytes, kind });
    }
}
/** Ответ для `GET /api/canvas/limits` (UI показывает эти значения вместо захардкоженных «15 МБ»). */
export function limitsForClient(l, accept = {}) {
    return {
        imageBytes: l.imageBytes,
        heicBytes: l.heicBytes,
        svgBytes: l.svgBytes,
        videoBytes: l.videoBytes,
        imageMb: Math.round((l.imageBytes / MB) * 10) / 10,
        heicMb: Math.round((l.heicBytes / MB) * 10) / 10,
        svgMb: Math.round((l.svgBytes / MB) * 10) / 10,
        videoMb: Math.round((l.videoBytes / MB) * 10) / 10,
        accept: acceptList(accept),
    };
}
/**
 * Типы по умолчанию: GIF, HEIC (решение SEO 22:52, libheif-js), SVG (санитайз) — включены;
 * видео — выключено до решения владельца по лимиту (PLAN §9.11 №7), включается флагом.
 */
export const DEFAULT_ACCEPT = Object.freeze({ gif: true, heic: true, svg: true, video: false });
/** Единый список типов для `<input accept>` и сервера. */
export function acceptList(f = {}) {
    const on = { ...DEFAULT_ACCEPT, ...f };
    const mimes = ['image/jpeg', 'image/png', 'image/webp'];
    const extensions = ['.jpg', '.jpeg', '.png', '.webp'];
    const names = ['JPEG', 'PNG', 'WebP'];
    if (on.gif) {
        mimes.push('image/gif');
        extensions.push('.gif');
        names.push('GIF');
    }
    if (on.heic) {
        mimes.push('image/heic', 'image/heif');
        extensions.push('.heic', '.heif');
        names.push('HEIC');
    }
    if (on.svg) {
        mimes.push('image/svg+xml');
        extensions.push('.svg');
        names.push('SVG');
    }
    if (on.video) {
        mimes.push('video/mp4', 'video/webm', 'video/quicktime');
        extensions.push('.mp4', '.webm', '.mov');
        names.push('MP4', 'WebM', 'MOV');
    }
    const hint = `Подходят ${names.slice(0, -1).join(', ')}${names.length > 1 ? ' и ' : ''}${names[names.length - 1]}`;
    return { mimes, extensions, inputAccept: [...mimes, ...extensions].join(','), hint };
}
//# sourceMappingURL=limits.js.map