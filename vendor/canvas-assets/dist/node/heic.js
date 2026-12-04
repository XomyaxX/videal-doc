import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { Worker } from 'node:worker_threads';
import { AssetError } from '../core/errors.js';
import { DEFAULT_LIMITS, assertSize } from '../core/limits.js';
import { sniffMedia } from '../core/sniff.js';
import { HeicDecodeFailure, decodeHeicRgba } from '../core/heic-decode.js';
import { loadSharp } from './sharp.js';
// ---- очередь 1 (BRIEF): один HEIC за раз на процесс
let chain = Promise.resolve();
let pending = 0;
function enqueue(fn, maxQueue) {
    if (pending > maxQueue)
        return Promise.reject(new AssetError('BUSY', 'Сервер занят обработкой HEIC, попробуйте через минуту'));
    pending++;
    const run = chain.then(fn, fn);
    chain = run.catch(() => undefined);
    return run.finally(() => { pending--; });
}
export const heicQueueSize = () => pending;
// ---- worker_threads
let worker = null;
let idleTimer = null;
let seq = 0;
const waiters = new Map();
function threadFile() {
    const js = new URL('./heic-thread.js', import.meta.url);
    return existsSync(fileURLToPath(js)) ? js : new URL('./heic-thread.ts', import.meta.url);
}
function getWorker() {
    if (worker)
        return worker;
    // execArgv родителя не наследуем: --input-type/--expose-gc и пр. ломают запуск воркера, ему флаги не нужны.
    const w = new Worker(threadFile(), { execArgv: [], resourceLimits: { maxOldGenerationSizeMb: 256 } });
    w.unref();
    w.on('message', (m) => {
        const wt = waiters.get(m.id);
        if (!wt)
            return;
        waiters.delete(m.id);
        if (m.ok && m.data)
            wt.resolve({ width: m.width, height: m.height, data: new Uint8Array(m.data.buffer, m.data.byteOffset, m.data.byteLength) });
        else
            wt.reject(new AssetError(m.code === 'TOO_MANY_PIXELS' ? 'TOO_MANY_PIXELS' : 'DECODE_FAILED', m.message ?? 'Не удалось прочитать HEIC', m.width ? { width: m.width, height: m.height } : {}));
    });
    const fail = (e) => {
        for (const [, wt] of waiters)
            wt.reject(new AssetError('DECODE_FAILED', 'Не удалось прочитать HEIC', { reason: String(e?.message ?? e).slice(0, 200) }));
        waiters.clear();
        worker = null;
    };
    w.on('error', fail);
    w.on('exit', (code) => { if (worker === w) {
        worker = null;
        if (code !== 0)
            fail(new Error(`exit ${code}`));
    } });
    worker = w;
    return w;
}
/** Завершить поток HEIC сейчас (тесты, graceful shutdown). */
export async function shutdownHeic() {
    if (idleTimer) {
        clearTimeout(idleTimer);
        idleTimer = null;
    }
    const w = worker;
    worker = null;
    if (w)
        await w.terminate();
}
function decodeInThread(buf, maxPixels, idleMs) {
    if (idleTimer) {
        clearTimeout(idleTimer);
        idleTimer = null;
    }
    const w = getWorker();
    const id = ++seq;
    return new Promise((resolve, reject) => {
        waiters.set(id, { resolve, reject });
        const copy = new Uint8Array(buf); // вход копируется — исходный буфер вызывающего не трогаем
        w.postMessage({ id, buf: copy, maxPixels }, [copy.buffer]);
    }).finally(() => {
        if (idleTimer)
            clearTimeout(idleTimer);
        idleTimer = setTimeout(() => { void shutdownHeic(); }, idleMs);
        idleTimer.unref();
    });
}
let inlineLib = null;
async function decodeInline(buf, maxPixels) {
    if (!inlineLib) {
        const log = console.log;
        console.log = () => undefined;
        try {
            inlineLib = createRequire(import.meta.url)('libheif-js/wasm-bundle');
        }
        finally {
            console.log = log;
        }
    }
    const log = console.log;
    console.log = () => undefined; // libheif-js пишет диагностику в console.log
    try {
        const r = await decodeHeicRgba(inlineLib, buf, maxPixels);
        return { width: r.width, height: r.height, data: new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.byteLength) };
    }
    catch (e) {
        if (e instanceof HeicDecodeFailure)
            throw new AssetError(e.code, e.message, e.details);
        throw new AssetError('DECODE_FAILED', 'Не удалось прочитать HEIC');
    }
    finally {
        console.log = log;
    }
}
/**
 * HEIC/HEIF → JPEG (серверный фоллбэк, PLAN §9.5): libheif-js (WASM) декодирует, sharp кодирует JPEG.
 * Прозрачность (редко у HEIF) заливается белым. Ориентация — по irot/imir контейнера (см. heic-decode.ts).
 */
export function heicToJpeg(buf, o = {}) {
    assertSize(buf.length, o.maxBytes ?? DEFAULT_LIMITS.heicBytes, 'heic');
    if (sniffMedia(buf).kind !== 'heic')
        return Promise.reject(new AssetError('UNSUPPORTED_TYPE', 'Это не HEIC/HEIF'));
    const quality = Math.min(100, Math.max(1, Math.round(o.quality ?? 85)));
    const maxPixels = o.maxPixels ?? DEFAULT_LIMITS.maxPixels;
    return enqueue(async () => {
        const raw = (o.mode ?? 'thread') === 'inline' ? await decodeInline(buf, maxPixels) : await decodeInThread(buf, maxPixels, o.idleMs ?? 30_000);
        const sharp = await loadSharp();
        try {
            const out = await sharp(Buffer.from(raw.data.buffer, raw.data.byteOffset, raw.data.byteLength), { raw: { width: raw.width, height: raw.height, channels: 4 }, limitInputPixels: maxPixels })
                .flatten({ background: '#ffffff' })
                .jpeg({ quality, mozjpeg: o.mozjpeg ?? false })
                .toBuffer({ resolveWithObject: true });
            return { jpeg: new Uint8Array(out.data), width: out.info.width, height: out.info.height };
        }
        catch {
            throw new AssetError('DECODE_FAILED', 'Не удалось сохранить HEIC как JPEG');
        }
    }, o.maxQueue ?? 4);
}
//# sourceMappingURL=heic.js.map