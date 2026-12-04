/**
 * Ошибки конвейера: код (стабильный, для логов/тестов), HTTP-статус для CRM (413/415/422/503) и
 * понятное русское сообщение для пользователя. Содержимое файлов в сообщения не попадает.
 */
export type AssetErrorCode = 'EMPTY' | 'TOO_LARGE' | 'UNSUPPORTED_TYPE' | 'TYPE_DISABLED' | 'DECODE_FAILED' | 'SVG_INVALID' | 'SVG_TOO_COMPLEX' | 'TOO_MANY_PIXELS' | 'POSTER_INVALID' | 'TIMEOUT' | 'BUSY';
export type AssetErrorStatus = 400 | 413 | 415 | 422 | 503;
export declare class AssetError extends Error {
    readonly code: AssetErrorCode;
    readonly status: AssetErrorStatus;
    readonly details: Record<string, unknown>;
    constructor(code: AssetErrorCode, message: string, details?: Record<string, unknown>);
    toJSON(): {
        error: string;
        code: AssetErrorCode;
        status: AssetErrorStatus;
    };
}
export declare const isAssetError: (e: unknown) => e is AssetError;
export declare const statusOf: (code: AssetErrorCode) => AssetErrorStatus;
/** «25 МБ», «1,5 МБ», «800 КБ». */
export declare function formatBytesRu(n: number): string;
//# sourceMappingURL=errors.d.ts.map