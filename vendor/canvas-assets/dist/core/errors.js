const STATUS = {
    EMPTY: 400,
    TOO_LARGE: 413,
    UNSUPPORTED_TYPE: 415,
    TYPE_DISABLED: 415,
    DECODE_FAILED: 415,
    SVG_INVALID: 422,
    SVG_TOO_COMPLEX: 422,
    TOO_MANY_PIXELS: 422,
    POSTER_INVALID: 422,
    TIMEOUT: 422,
    BUSY: 503,
};
export class AssetError extends Error {
    code;
    status;
    details;
    constructor(code, message, details = {}) {
        super(message);
        this.name = 'AssetError';
        this.code = code;
        this.status = STATUS[code];
        this.details = details;
    }
    toJSON() {
        return { error: this.message, code: this.code, status: this.status, ...this.details };
    }
}
export const isAssetError = (e) => e instanceof AssetError || (typeof e === 'object' && e !== null && e.name === 'AssetError');
export const statusOf = (code) => STATUS[code];
/** «25 МБ», «1,5 МБ», «800 КБ». */
export function formatBytesRu(n) {
    if (n >= 1024 * 1024) {
        const mb = n / 1024 / 1024;
        return `${Number.isInteger(mb) ? mb : mb.toFixed(1).replace('.', ',')} МБ`;
    }
    return `${Math.max(1, Math.round(n / 1024))} КБ`;
}
//# sourceMappingURL=errors.js.map