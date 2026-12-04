import type { AssetResolver, RawDoc, ResolveAsset, SceneDoc } from '../types.js';
/** assetId → id узлов, которые на него ссылаются (поддерево или весь документ). */
export declare function collectAssetRefs(raw: RawDoc | SceneDoc, rootIds?: string[]): Map<string, string[]>;
/** Все assetId, на которые ссылается поддерево (или весь документ). */
export declare function collectAssetIds(raw: RawDoc | SceneDoc, rootIds?: string[]): string[];
export interface PrefetchOptions {
    /** Таймаут на один вызов resolveAsset, мс (по умолчанию 15000; 0 — без таймаута). */
    assetTimeoutMs?: number;
}
/**
 * Превращает асинхронный resolveAsset (SCHEMA §2.1) в синхронный AssetResolver для sceneToSvg:
 * заранее загружает байты и кодирует в data: URI. Пакет сам к диску/БД не обращается.
 * resolveAsset может быть синхронным или асинхронным; завис дольше assetTimeoutMs → ExportTimeoutError (504).
 */
export declare function prefetchAssets(raw: RawDoc | SceneDoc, resolveAsset: ResolveAsset, rootIds?: string[], o?: PrefetchOptions): Promise<AssetResolver>;
//# sourceMappingURL=assets.d.ts.map