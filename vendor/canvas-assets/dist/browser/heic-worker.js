/**
 * Web Worker: HEIC → JPEG в браузере (PLAN §9.5 — не грузит память CRM).
 * libheif-js (LGPL-3.0, немодифицированная зависимость) — WASM встроен в бандл, сеть не нужна.
 * CSP страницы: `script-src 'self' 'wasm-unsafe-eval'` и `worker-src 'self' blob:` (в CRM next.config.ts уже есть).
 * Протокол: {id, buf: ArrayBuffer, quality, maxPixels} → {id, ok, jpeg: ArrayBuffer, width, height} | {id, ok:false, code, message}.
 */
// @ts-expect-error — у ESM-бандла libheif-js нет d.ts
import createLibheif from 'libheif-js/libheif-wasm/libheif-bundle.mjs';
import { HeicDecodeFailure, decodeHeicRgba } from '../core/heic-decode.js';
const scope = globalThis;
let lib = null;
scope.onmessage = async (e) => {
    const { id, buf, quality, maxPixels } = e.data;
    try {
        if (!lib) {
            const log = console.log;
            console.log = () => undefined;
            try {
                lib = (await createLibheif());
            }
            finally {
                console.log = log;
            }
        }
        const log = console.log;
        console.log = () => undefined;
        let r;
        try {
            r = await decodeHeicRgba(lib, new Uint8Array(buf), maxPixels);
        }
        finally {
            console.log = log;
        }
        const canvas = new OffscreenCanvas(r.width, r.height);
        const ctx = canvas.getContext('2d');
        if (!ctx)
            throw new HeicDecodeFailure('DECODE_FAILED', 'Браузер не умеет OffscreenCanvas');
        // Прозрачность заливаем белым (как на сервере), затем рисуем кадр поверх.
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, r.width, r.height);
        const bmp = await createImageBitmap(new ImageData(r.data, r.width, r.height));
        ctx.drawImage(bmp, 0, 0);
        const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: quality / 100 });
        const jpeg = await blob.arrayBuffer();
        scope.postMessage({ id, ok: true, jpeg, width: r.width, height: r.height }, [jpeg]);
    }
    catch (err) {
        const f = err;
        scope.postMessage({ id, ok: false, code: f instanceof HeicDecodeFailure ? f.code : 'DECODE_FAILED', message: f instanceof HeicDecodeFailure ? f.message : 'Не удалось прочитать HEIC' });
    }
};
//# sourceMappingURL=heic-worker.js.map