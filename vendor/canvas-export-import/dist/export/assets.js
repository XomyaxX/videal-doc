import { childrenOf, normalizeDoc } from '../adapter.js';
import { toBase64 } from '../util/base64.js';
import { DEFAULT_ASSET_TIMEOUT_MS, ExportTimeoutError, withTimeout } from './timeout.js';
const SAFE_MIME = /^image\/(png|jpeg|webp|gif)$/;
const MIME_ALIAS = { 'image/jpg': 'image/jpeg', 'image/pjpeg': 'image/jpeg', 'image/x-png': 'image/png' };
/** assetId → id узлов, которые на него ссылаются (поддерево или весь документ). */
export function collectAssetRefs(raw, rootIds) {
    const doc = normalizeDoc(raw);
    const refs = new Map();
    const add = (a, n) => { const l = refs.get(a) ?? []; if (!l.includes(n))
        l.push(n); refs.set(a, l); };
    const visit = (id, seen) => {
        if (seen.has(id))
            return;
        seen.add(id);
        const n = doc.nodes[id];
        if (!n)
            return;
        if (n.assetId)
            add(n.assetId, n.id);
        for (const f of n.fills)
            if (f.type === 'image' && f.assetId)
                add(f.assetId, n.id);
        for (const c of childrenOf(doc, id))
            visit(c.id, seen);
        if (n.type === 'instance' && n.componentRef)
            visit(n.componentRef, seen);
    };
    const seen = new Set();
    if (rootIds?.length)
        rootIds.forEach((r) => visit(r, seen));
    else
        Object.keys(doc.nodes).forEach((id) => visit(id, seen));
    return refs;
}
/** Все assetId, на которые ссылается поддерево (или весь документ). */
export function collectAssetIds(raw, rootIds) {
    return [...collectAssetRefs(raw, rootIds).keys()];
}
/**
 * Превращает асинхронный resolveAsset (SCHEMA §2.1) в синхронный AssetResolver для sceneToSvg:
 * заранее загружает байты и кодирует в data: URI. Пакет сам к диску/БД не обращается.
 * resolveAsset может быть синхронным или асинхронным; завис дольше assetTimeoutMs → ExportTimeoutError (504).
 */
export async function prefetchAssets(raw, resolveAsset, rootIds, o = {}) {
    const map = new Map();
    const ms = o.assetTimeoutMs ?? DEFAULT_ASSET_TIMEOUT_MS;
    await Promise.all([...collectAssetRefs(raw, rootIds)].map(async ([id, nodeIds]) => {
        const a = await withTimeout(Promise.resolve().then(() => resolveAsset(id)), ms, () => new ExportTimeoutError(`таймаут загрузки ассета «${id}» (узлы: ${nodeIds.join(', ')}): resolveAsset не ответил за ${ms} мс`, { stage: 'asset', timeoutMs: ms, assetId: id, nodeIds }));
        if (!a)
            return;
        const mime = MIME_ALIAS[a.mime.toLowerCase()] ?? a.mime.toLowerCase();
        if (!SAFE_MIME.test(mime))
            return;
        map.set(id, { href: `data:${mime};base64,${toBase64(a.bytes)}`, width: a.width, height: a.height });
    }));
    return (id) => map.get(id) ?? null;
}
//# sourceMappingURL=assets.js.map