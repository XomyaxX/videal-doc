/**
 * worker_threads-исполнитель HEIC: WASM-память libheif живёт в потоке и освобождается при его
 * завершении (после простоя), а не остаётся в процессе CRM навсегда.
 * Самодостаточный файл (только node:-импорты и стираемые типы) — запускается и из dist/*.js, и из src/*.ts.
 */
import { parentPort } from 'node:worker_threads';
import { createRequire } from 'node:module';
let lib = null;
const silence = () => {
    // libheif-js пишет диагностику в console.log — не даём ей попасть в журнал CRM (там может быть имя/служебные данные).
    console.log = () => undefined;
};
parentPort.on('message', async (msg) => {
    let images = [];
    let decoder = null;
    try {
        if (!lib) {
            silence();
            lib = createRequire(import.meta.url)('libheif-js/wasm-bundle');
        }
        if (lib.ready)
            await lib.ready;
        decoder = new lib.HeifDecoder();
        images = decoder.decode(msg.buf);
        if (!images.length)
            throw Object.assign(new Error('Не удалось прочитать HEIC'), { code: 'DECODE_FAILED' });
        const L = lib;
        const primary = images.find((im) => { try {
            return !!L.heif_image_handle_is_primary_image?.(im.handle);
        }
        catch {
            return false;
        } }) ?? images[0];
        const width = primary.get_width(), height = primary.get_height();
        if (!(width > 0 && height > 0))
            throw Object.assign(new Error('Не удалось прочитать HEIC'), { code: 'DECODE_FAILED' });
        if (width * height > msg.maxPixels)
            throw Object.assign(new Error('Фото HEIC слишком большое по размеру в пикселях'), { code: 'TOO_MANY_PIXELS', width, height });
        const data = await new Promise((res, rej) => primary.display({ data: new Uint8ClampedArray(width * height * 4), width, height }, (r) => (r ? res(r.data) : rej(Object.assign(new Error('Не удалось декодировать HEIC'), { code: 'DECODE_FAILED' })))));
        parentPort.postMessage({ id: msg.id, ok: true, width, height, data }, [data.buffer]);
    }
    catch (e) {
        const err = e;
        parentPort.postMessage({ id: msg.id, ok: false, code: err.code ?? 'DECODE_FAILED', message: err.code ? err.message : 'Не удалось прочитать HEIC', width: err.width, height: err.height });
    }
    finally {
        for (const im of images) {
            try {
                im.free();
            }
            catch { /* ignore */ }
        }
        try {
            decoder?.decoder?.delete();
        }
        catch { /* ignore */ }
    }
});
//# sourceMappingURL=heic-thread.js.map