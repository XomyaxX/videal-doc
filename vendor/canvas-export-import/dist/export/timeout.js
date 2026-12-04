/**
 * Таймауты экспорта. Таймер — обычный setTimeout БЕЗ unref: он держит event loop, пока операция
 * не завершилась, поэтому «повисший» промис (без resolve/reject) превращается в ExportTimeoutError,
 * а не в тихий выход Node (код 13, unsettled top-level await). После завершения таймер очищается.
 */
/** Дефолт: загрузка одного ассета через resolveAsset. */
export const DEFAULT_ASSET_TIMEOUT_MS = 15_000;
/** Дефолт: рендер одной страницы PDF (svg2pdf). */
export const DEFAULT_PAGE_TIMEOUT_MS = 60_000;
/**
 * Экспорт не уложился в таймаут (зависший resolveAsset или рендер страницы PDF).
 * CRM отвечает 504 (`err.code === 'EXPORT_TIMEOUT'`); `details` — какой ассет/узел/страница.
 */
export class ExportTimeoutError extends Error {
    code = 'EXPORT_TIMEOUT';
    /** HTTP-статус для API CRM: 504 Gateway Timeout (зависла зависимость — хранилище ассетов/рендер, а не запрос клиента). */
    status = 504;
    details;
    constructor(message, details) {
        super(message);
        this.name = 'ExportTimeoutError';
        this.details = details;
    }
}
/** Промис с таймаутом. Таймер держит event loop и очищается при любом исходе. */
export function withTimeout(work, ms, onTimeout) {
    const p = Promise.resolve(work);
    if (!ms || !Number.isFinite(ms) || ms <= 0)
        return p;
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            p.catch(() => undefined); // поздний reject зависшей операции не должен стать unhandledRejection
            reject(onTimeout());
        }, ms);
        p.then((v) => { clearTimeout(timer); resolve(v); }, (e) => { clearTimeout(timer); reject(e); });
    });
}
//# sourceMappingURL=timeout.js.map