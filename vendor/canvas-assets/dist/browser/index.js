/**
 * Браузерный вход @videal-doc/canvas-assets/browser: HEIC → JPEG в Web Worker и постер видео.
 * Без сети и CDN: WASM libheif встроен в воркер-бандл, видео читается из File через blob:-URL.
 */
import { AssetError } from '../core/errors.js';
import { DEFAULT_LIMITS, assertSize } from '../core/limits.js';
import { sniffMedia } from '../core/sniff.js';
export * from '../core/index.js';
let shared = null;
let seq = 0;
const defaultWorker = () => new Worker(new URL('./heic-worker.js', import.meta.url), { type: 'module', name: 'vd-heic' });
/** HEIC/HEIF (File/Blob) → JPEG Blob в Web Worker. Ошибки — AssetError с кодом и русским текстом. */
export async function heicToJpegInWorker(file, o = {}) {
    assertSize(file.size, o.maxBytes ?? DEFAULT_LIMITS.heicBytes, 'heic');
    const buf = await file.arrayBuffer();
    if (sniffMedia(new Uint8Array(buf, 0, Math.min(buf.byteLength, 4096))).kind !== 'heic')
        throw new AssetError('UNSUPPORTED_TYPE', 'Это не HEIC/HEIF');
    const w = o.keepWorker ? (shared ??= (o.createWorker ?? defaultWorker)()) : (o.createWorker ?? defaultWorker)();
    const id = ++seq;
    try {
        return await new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new AssetError('TIMEOUT', 'HEIC обрабатывается слишком долго')), o.timeoutMs ?? 60_000);
            const onMsg = (e) => {
                const m = e.data;
                if (m.id !== id)
                    return;
                clearTimeout(timer);
                w.removeEventListener('message', onMsg);
                if (m.ok && m.jpeg)
                    resolve({ jpeg: new Blob([m.jpeg], { type: 'image/jpeg' }), width: m.width, height: m.height });
                else
                    reject(new AssetError(m.code === 'TOO_MANY_PIXELS' ? 'TOO_MANY_PIXELS' : 'DECODE_FAILED', m.message ?? 'Не удалось прочитать HEIC'));
            };
            w.addEventListener('message', onMsg);
            w.addEventListener('error', () => { clearTimeout(timer); reject(new AssetError('DECODE_FAILED', 'Не удалось запустить обработчик HEIC (проверьте CSP: wasm-unsafe-eval, worker-src)')); }, { once: true });
            w.postMessage({ id, buf, quality: Math.min(100, Math.max(1, o.quality ?? 85)), maxPixels: o.maxPixels ?? DEFAULT_LIMITS.maxPixels }, [buf]);
        });
    }
    finally {
        if (!o.keepWorker)
            w.terminate();
    }
}
/** Завершить общий воркер (после серии с keepWorker). */
export function disposeHeicWorker() { shared?.terminate(); shared = null; }
/**
 * Кадр-превью видео в браузере (`<video>` + canvas, без ffmpeg): PNG Blob, размеры кадра и длительность.
 * Поддерживаемые кодеки — какие умеет браузер (MP4/H.264 и WebM/VP8/VP9 в Chrome/Edge/Firefox/Яндекс).
 */
export async function videoPoster(file, o = {}) {
    assertSize(file.size, o.maxBytes ?? DEFAULT_LIMITS.videoBytes, 'video');
    const head = new Uint8Array(await file.slice(0, 4096).arrayBuffer());
    if (sniffMedia(head).kind !== 'video')
        throw new AssetError('UNSUPPORTED_TYPE', 'Подходят видео MP4, WebM и MOV (H.264)');
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.crossOrigin = 'anonymous';
    const timeoutMs = o.timeoutMs ?? 15_000;
    const once = (ev) => new Promise((resolve, reject) => {
        const t = setTimeout(() => reject(new AssetError('TIMEOUT', 'Не удалось снять кадр видео вовремя')), timeoutMs);
        video.addEventListener(ev, () => { clearTimeout(t); resolve(); }, { once: true });
        video.addEventListener('error', () => { clearTimeout(t); reject(new AssetError('DECODE_FAILED', 'Браузер не может открыть это видео (кодек не поддерживается?)')); }, { once: true });
    });
    try {
        const meta = once('loadeddata');
        video.src = url;
        await meta;
        const duration = Number.isFinite(video.duration) ? video.duration : 0;
        const at = Math.max(0, Math.min(o.atSec ?? Math.min(0.5, duration * 0.1), Math.max(0, duration - 0.05)));
        if (at > 0) {
            const seeked = once('seeked');
            video.currentTime = at;
            await seeked;
        }
        const vw = video.videoWidth, vh = video.videoHeight;
        if (!vw || !vh)
            throw new AssetError('DECODE_FAILED', 'В видео нет кадров');
        const maxEdge = o.maxEdge ?? 1600;
        const k = Math.min(1, maxEdge / Math.max(vw, vh));
        const cw = Math.max(1, Math.round(vw * k)), ch = Math.max(1, Math.round(vh * k));
        const canvas = document.createElement('canvas');
        canvas.width = cw;
        canvas.height = ch;
        const ctx = canvas.getContext('2d');
        if (!ctx)
            throw new AssetError('DECODE_FAILED', 'Браузер не умеет canvas');
        ctx.drawImage(video, 0, 0, cw, ch);
        const png = await new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new AssetError('DECODE_FAILED', 'Не удалось сохранить кадр'))), 'image/png'));
        return { png, width: cw, height: ch, videoWidth: vw, videoHeight: vh, durationSec: Math.round(duration * 1000) / 1000 };
    }
    finally {
        video.removeAttribute('src');
        video.load();
        URL.revokeObjectURL(url);
    }
}
//# sourceMappingURL=index.js.map