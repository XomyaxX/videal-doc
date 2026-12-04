import { childrenOf, normalizeDoc } from '../adapter.js';
import { toBase64 } from '../util/base64.js';
import { DEFAULT_PAGE_TIMEOUT_MS, ExportTimeoutError, withTimeout } from './timeout.js';
import { assertNotEmpty, missingFramesWarning, renderSvg, resolveFrameIds } from './svg.js';
/**
 * Выбор начертания по правилам CSS Fonts §5.2 (font matching): сначала курсив/прямое, затем вес —
 * 400–500: точный, вверх до 500, потом вниз, потом вверх; <400: вниз, потом вверх; >500: вверх, потом вниз.
 * Возвращает индекс кандидата (или -1, если список пуст).
 */
export function pickPdfFace(faces, weight, italic) {
    if (!faces.length)
        return -1;
    const sameStyle = faces.map((f, i) => ({ f, i })).filter((x) => x.f.italic === italic);
    const pool = sameStyle.length ? sameStyle : faces.map((f, i) => ({ f, i }));
    const exact = pool.find((x) => x.f.weight === weight);
    if (exact)
        return exact.i;
    const up = pool.filter((x) => x.f.weight > weight).sort((p, q) => p.f.weight - q.f.weight);
    const down = pool.filter((x) => x.f.weight < weight).sort((p, q) => q.f.weight - p.f.weight);
    let order;
    if (weight >= 400 && weight <= 500)
        order = [...up.filter((x) => x.f.weight <= 500), ...down, ...up.filter((x) => x.f.weight > 500)];
    else if (weight < 400)
        order = [...down, ...up];
    else
        order = [...up, ...down];
    return order[0].i;
}
/** Страница PDF = видимый frame/section/component — прямой ребёнок page (SCHEMA v1.1 §2.3 п.15). */
const PAGE_TYPES = new Set(['frame', 'component', 'section']);
/** Фреймы верхнего уровня по порядку. */
export function topLevelFrames(raw) {
    const doc = normalizeDoc(raw);
    const out = [];
    for (const r of childrenOf(doc, null)) {
        if (r.type === 'page')
            out.push(...childrenOf(doc, r.id).filter((n) => PAGE_TYPES.has(n.type) && n.visible));
        else if (PAGE_TYPES.has(r.type) && r.visible)
            out.push(r);
    }
    return out;
}
export async function buildPdf(raw, o, env) {
    if (!o.fonts?.length)
        throw new Error('exportPdf: нужен хотя бы один TTF-шрифт (fonts) — иначе кириллица не отобразится');
    const doc = normalizeDoc(raw);
    const picked = resolveFrameIds(doc, o.frameIds);
    const frames = picked ? picked.frames : topLevelFrames(doc);
    const pages = frames.length ? frames.map((f) => ({ rootId: f.id })) : [{ rootId: undefined }];
    const registered = new Map();
    for (const f of o.fonts)
        if (!registered.has(f.family.toLowerCase()))
            registered.set(f.family.toLowerCase(), f.family);
    const fallback = o.fonts[0].family;
    const faces = [];
    for (const f of o.fonts) {
        const style = f.style ?? 'normal';
        const italic = style === 'italic' || style === 'bolditalic';
        const styleWeight = style === 'bold' || style === 'bolditalic' ? 700 : 400;
        const weight = f.weight ?? styleWeight;
        const fam = f.family.toLowerCase();
        if (faces.some((x) => x.family === fam && x.weight === weight && x.italic === italic))
            continue;
        const custom = weight !== styleWeight;
        const pdfFamily = custom ? `${f.family} ${weight}` : f.family;
        const pdfStyle = custom ? (italic ? 'italic' : 'normal') : style;
        if (faces.some((x) => x.pdfFamily === pdfFamily && x.pdfStyle === pdfStyle))
            continue;
        faces.push({ family: fam, weight, italic, pdfFamily, pdfStyle, font: f });
        registered.set(pdfFamily.toLowerCase(), pdfFamily);
    }
    const fontResolver = (family) => {
        const f = registered.get(family.toLowerCase()) ?? fallback;
        return /[\s,]/.test(f) ? `'${f}'` : f;
    };
    const faceWarnings = [];
    const fontFace = (st) => {
        const fam = registered.get(st.fontFamily.toLowerCase()) ?? fallback;
        const w = Number(st.fontWeight) || 400;
        const it = !!st.italic;
        const cands = faces.filter((x) => x.family === fam.toLowerCase());
        const k = pickPdfFace(cands, w, it);
        if (k < 0)
            return { fontWeight: 400, italic: false };
        const c = cands[k];
        if (c.weight !== w || c.italic !== it) {
            faceWarnings.push(`шрифт «${fam}» ${w}${it ? ' italic' : ''} не зарегистрирован для PDF — использован ${c.weight}${c.italic ? ' italic' : ''}`);
        }
        const bold = c.pdfStyle === 'bold' || c.pdfStyle === 'bolditalic';
        return { fontFamily: c.pdfFamily, fontWeight: bold ? 700 : 400, italic: c.pdfStyle === 'italic' || c.pdfStyle === 'bolditalic' };
    };
    const pageTimeout = o.pageTimeoutMs ?? DEFAULT_PAGE_TIMEOUT_MS;
    const imageNodesOf = (rootId) => {
        const out = [];
        const visit = (id) => {
            const n = doc.nodes[id];
            if (!n)
                return;
            if (n.type === 'image' || n.fills.some((f) => f.type === 'image'))
                out.push(n.id);
            for (const c of childrenOf(doc, id))
                visit(c.id);
        };
        if (rootId)
            visit(rootId);
        else
            Object.keys(doc.nodes).filter((id) => doc.nodes[id].type === 'image' || doc.nodes[id].fills.some((f) => f.type === 'image')).forEach((id) => out.push(id));
        return out;
    };
    return env.run(async () => {
        let pdf = null;
        const warned = new Set();
        const warn = (m) => { if (!warned.has(m)) {
            warned.add(m);
            o.onWarning?.(m);
        } };
        if (picked?.missing.length) {
            const w = missingFramesWarning(picked.missing);
            warned.add(w);
            o.onWarning?.(w);
        }
        for (const [i, pg] of pages.entries()) {
            const r = renderSvg(doc, { ...o, rootId: pg.rootId, fontResolver, fontFace, idPrefix: `${o.idPrefix ?? 'vd-'}p${i}-` });
            assertNotEmpty(r, pg.rootId ? `страница ${i + 1} (${pg.rootId})` : undefined);
            for (const w of r.warnings)
                warn(w);
            for (const w of faceWarnings.splice(0))
                warn(w);
            const w = Math.max(1, r.width), h = Math.max(1, r.height);
            const orientation = w > h ? 'landscape' : 'portrait';
            if (!pdf) {
                pdf = new env.jsPDF({ unit: 'pt', format: [w, h], orientation, compress: o.compress ?? true, putOnlyUsedFonts: true });
                for (const [k, f] of faces.entries()) {
                    const file = f.font.fileName ? `${k}-${f.font.fileName}` : `font-${k}.ttf`;
                    pdf.addFileToVFS(file, toBase64(f.font.data));
                    pdf.addFont(file, f.pdfFamily, f.pdfStyle);
                }
                pdf.setFont(fallback, 'normal');
                pdf.setProperties({ title: o.title ?? frames[0]?.name ?? 'Холст', author: o.author ?? '', creator: 'Видеал.Док «Холст»' });
            }
            else {
                pdf.addPage([w, h], orientation);
            }
            const el = env.parseSvg(r.svg);
            await withTimeout(env.svg2pdf(el, pdf, { x: 0, y: 0, width: w, height: h }), pageTimeout, () => {
                const nodeIds = imageNodesOf(pg.rootId);
                return new ExportTimeoutError(`таймаут рендера PDF: страница ${i + 1}${pg.rootId ? ` (${pg.rootId})` : ''} не отрисовалась за ${pageTimeout} мс`
                    + (nodeIds.length ? `; image-узлы страницы: ${nodeIds.join(', ')}` : ''), { stage: 'page', timeoutMs: pageTimeout, page: i + 1, frameId: pg.rootId, nodeIds });
            });
            for (const m of env.imageWarnings?.splice(0) ?? [])
                warn(m);
        }
        const buf = pdf.output('arraybuffer');
        return new Uint8Array(buf);
    });
}
//# sourceMappingURL=pdf-core.js.map