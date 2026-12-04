import { Resvg } from '@resvg/resvg-js';
import { prefetchAssets } from '../export/assets.js';
import { EmptySceneError, assertNotEmpty, exportTargets, renderSvg } from '../export/svg.js';
import { normalizeDoc } from '../adapter.js';
import { SYSTEM_DEJAVU, createMeasureText, firstExisting } from './fonts.js';
export function defaultFontFiles() {
    return [firstExisting(SYSTEM_DEJAVU.regular), firstExisting(SYSTEM_DEJAVU.bold)].filter((x) => !!x);
}
/** SVG → PNG через resvg (сервер). */
export function svgToPng(svg, o = {}) {
    const scale = o.scale ?? 1;
    if (!(scale > 0 && scale <= 8))
        throw new Error('scale должен быть в (0, 8]');
    const fontFiles = o.fontFiles ?? defaultFontFiles();
    let r;
    try {
        r = new Resvg(svg, {
            fitTo: { mode: 'zoom', value: scale },
            font: {
                loadSystemFonts: o.loadSystemFonts ?? false,
                fontFiles, fontDirs: o.fontDirs ?? [],
                defaultFontFamily: o.defaultFontFamily ?? 'DejaVu Sans',
                sansSerifFamily: o.defaultFontFamily ?? 'DejaVu Sans',
            },
            imageRendering: 0,
            shapeRendering: 2,
            textRendering: 1,
            background: o.background ?? undefined,
        });
    }
    catch (e) {
        // resvg: «SVG has an invalid size» — нулевые width/height
        if (/invalid size/i.test(e.message))
            throw new EmptySceneError('SVG нулевого размера');
        throw e;
    }
    const img = r.render();
    return { png: new Uint8Array(img.asPng()), width: img.width, height: img.height };
}
/** Экспорт сцены в PNG: размер = round(w·scale) × round(h·scale). */
export async function exportPngWithInfo(raw, o = {}) {
    const doc = normalizeDoc(raw);
    let assetResolver = o.assetResolver;
    if (!assetResolver && o.resolveAsset) {
        const { nodes } = exportTargets(doc, o);
        assetResolver = await prefetchAssets(doc, o.resolveAsset, nodes.map((n) => n.id), { assetTimeoutMs: o.assetTimeoutMs });
    }
    const fontFiles = o.fontFiles ?? defaultFontFiles();
    const measureText = o.measureText ?? (o.measure === false ? undefined : (await createMeasureText(fontFiles)) ?? undefined);
    const rendered = renderSvg(doc, { ...o, assetResolver, measureText });
    assertNotEmpty(rendered);
    const { svg, warnings } = rendered;
    const r = svgToPng(svg, { ...o, fontFiles });
    return { ...r, svg, warnings };
}
export async function exportPng(raw, o = {}) {
    return (await exportPngWithInfo(raw, o)).png;
}
//# sourceMappingURL=png.js.map