export type SharpFn = typeof import('sharp').default;
/** sharp — peer-зависимость (в CRM уже 0.35.4). Глобальные настройки sharp (cache/concurrency) пакет не меняет. */
export declare function loadSharp(): Promise<SharpFn>;
export declare const toBuffer: (b: Uint8Array) => Buffer;
//# sourceMappingURL=sharp.d.ts.map