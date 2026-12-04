import { AssetError } from '../core/errors.js';
let mod;
/** sharp — peer-зависимость (в CRM уже 0.35.4). Глобальные настройки sharp (cache/concurrency) пакет не меняет. */
export async function loadSharp() {
    if (mod === undefined) {
        try {
            const m = (await import('sharp'));
            mod = (m.default ?? m);
        }
        catch {
            mod = null;
        }
    }
    if (!mod)
        throw new AssetError('DECODE_FAILED', 'Обработка картинок недоступна на сервере (нет sharp)');
    return mod;
}
export const toBuffer = (b) => (Buffer.isBuffer(b) ? b : Buffer.from(b.buffer, b.byteOffset, b.byteLength));
//# sourceMappingURL=sharp.js.map