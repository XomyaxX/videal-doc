/**
 * Таймауты экспорта. Таймер — обычный setTimeout БЕЗ unref: он держит event loop, пока операция
 * не завершилась, поэтому «повисший» промис (без resolve/reject) превращается в ExportTimeoutError,
 * а не в тихий выход Node (код 13, unsettled top-level await). После завершения таймер очищается.
 */
/** Дефолт: загрузка одного ассета через resolveAsset. */
export declare const DEFAULT_ASSET_TIMEOUT_MS = 15000;
/** Дефолт: рендер одной страницы PDF (svg2pdf). */
export declare const DEFAULT_PAGE_TIMEOUT_MS = 60000;
export interface ExportTimeoutDetails {
    /** Что не уложилось в срок. */
    stage: 'asset' | 'page';
    timeoutMs: number;
    /** stage='asset': id ассета. */
    assetId?: string;
    /** Узлы, ссылающиеся на ассет (stage='asset') или image-узлы страницы (stage='page'). */
    nodeIds?: string[];
    /** stage='page': номер страницы (с 1) и id фрейма. */
    page?: number;
    frameId?: string;
}
/**
 * Экспорт не уложился в таймаут (зависший resolveAsset или рендер страницы PDF).
 * CRM отвечает 504 (`err.code === 'EXPORT_TIMEOUT'`); `details` — какой ассет/узел/страница.
 */
export declare class ExportTimeoutError extends Error {
    readonly code: "EXPORT_TIMEOUT";
    /** HTTP-статус для API CRM: 504 Gateway Timeout (зависла зависимость — хранилище ассетов/рендер, а не запрос клиента). */
    readonly status: 504;
    readonly details: ExportTimeoutDetails;
    constructor(message: string, details: ExportTimeoutDetails);
}
export interface ExportTimeouts {
    /** Таймаут на один ассет (resolveAsset), мс. По умолчанию 15000. 0/Infinity — без таймаута. */
    assetTimeoutMs?: number;
    /** Таймаут на рендер одной страницы PDF, мс. По умолчанию 60000. 0/Infinity — без таймаута. */
    pageTimeoutMs?: number;
}
/** Промис с таймаутом. Таймер держит event loop и очищается при любом исходе. */
export declare function withTimeout<T>(work: PromiseLike<T> | T, ms: number | undefined, onTimeout: () => Error): Promise<T>;
//# sourceMappingURL=timeout.d.ts.map