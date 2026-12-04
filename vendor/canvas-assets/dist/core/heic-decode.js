export class HeicDecodeFailure extends Error {
    code;
    details;
    constructor(code, message, details = {}) {
        super(message);
        this.code = code;
        this.details = details;
    }
}
export async function decodeHeicRgba(lib, buf, maxPixels) {
    if (lib.ready)
        await lib.ready;
    const decoder = new lib.HeifDecoder();
    let images = [];
    try {
        images = decoder.decode(buf);
        if (!images.length)
            throw new HeicDecodeFailure('DECODE_FAILED', 'Не удалось прочитать HEIC');
        const primary = images.find((im) => { try {
            return !!lib.heif_image_handle_is_primary_image?.(im.handle);
        }
        catch {
            return false;
        } }) ?? images[0];
        const width = primary.get_width();
        const height = primary.get_height();
        if (!(width > 0 && height > 0))
            throw new HeicDecodeFailure('DECODE_FAILED', 'Не удалось прочитать HEIC');
        if (width * height > maxPixels)
            throw new HeicDecodeFailure('TOO_MANY_PIXELS', 'Фото HEIC слишком большое по размеру в пикселях', { width, height });
        const data = await new Promise((resolve, reject) => {
            primary.display({ data: new Uint8ClampedArray(width * height * 4), width, height }, (r) => (r ? resolve(r.data) : reject(new HeicDecodeFailure('DECODE_FAILED', 'Не удалось декодировать HEIC'))));
        });
        return { data, width, height, images: images.length };
    }
    finally {
        for (const im of images) {
            try {
                im.free();
            }
            catch { /* ignore */ }
        }
        try {
            decoder.decoder?.delete();
        }
        catch { /* ignore */ }
    }
}
//# sourceMappingURL=heic-decode.js.map