import { childrenOf, normalizeDoc, EMBED_CHAR, STICKY_DEFAULT_FILL, STICKY_PADDING } from '../adapter.js';
import { absoluteBox, absoluteMatrix, ellipsePath, localMatrix, parentMatrix, roundedRectPath, shapePath, unionBoxes, } from '../geometry.js';
import { parseColor } from '../util/color.js';
import { invert } from '../util/matrix.js';
import { transformPathD } from '../util/path.js';
import { attrs, escapeXml, fmt } from '../util/xml.js';
/**
 * Пустая сцена: нет видимых узлов экспорта или их рамка вырождена (w ≤ 0 или h ≤ 0).
 * Бросают exportPng / exportPngWithInfo / exportPngBrowser / exportPdf (Node и браузер) — одинаково;
 * CRM отвечает 422 (`err instanceof EmptySceneError` или `err.code === 'EMPTY_SCENE'`). sceneToSvg/renderSvg не бросают.
 */
export class EmptySceneError extends Error {
    code = 'EMPTY_SCENE';
    /** HTTP-статус для API CRM */
    status = 422;
    constructor(detail = 'нет видимых узлов или нулевой размер') {
        super(`пустая сцена: ${detail}`);
        this.name = 'EmptySceneError';
    }
}
/**
 * Ни один id из непустого `frameIds` не найден в документе (exportPdf — Node и браузер).
 * CRM отвечает 422 (`err.code === 'FRAME_NOT_FOUND'`); `details.missing` — отсутствующие id (без повторов, в порядке запроса).
 * Если не найдена только часть — экспорт идёт по найденным, недостающие уходят в предупреждения.
 */
export class FrameNotFoundError extends Error {
    code = 'FRAME_NOT_FOUND';
    status = 422;
    details;
    constructor(missing) {
        super(`фреймы не найдены: ${missing.join(', ')}`);
        this.name = 'FrameNotFoundError';
        this.details = { missing: [...missing] };
    }
}
/**
 * Разбор `frameIds`: [] или undefined → null (вся сцена / страницы по умолчанию);
 * все id отсутствуют → FrameNotFoundError; иначе найденные узлы + список отсутствующих.
 */
export function resolveFrameIds(doc, frameIds) {
    if (!frameIds?.length)
        return null;
    const ids = [...new Set(frameIds)];
    const frames = ids.map((id) => doc.nodes[id]).filter((n) => !!n);
    const missing = ids.filter((id) => !doc.nodes[id]);
    if (!frames.length)
        throw new FrameNotFoundError(missing);
    return { frames, missing };
}
/** Текст предупреждения о частично отсутствующих frameIds. */
export const missingFramesWarning = (missing) => `фреймы не найдены и пропущены: ${missing.join(', ')}`;
/** Проверка результата renderSvg перед растеризацией/PDF. */
export function assertNotEmpty(r, what) {
    if (r.empty)
        throw new EmptySceneError(what ? `${what} — нет видимых узлов или нулевой размер` : undefined);
}
const DEFAULT_CONNECTOR_STROKE = { color: '#1E1E1E', width: 2, align: 'center' };
const ASCENT_SHIFT = 0.35; // baseline = top + lineHeight/2 + 0.35·fontSize
const isVisible = (x) => x.visible !== false;
export function resolvedLineHeight(s) {
    return s.lineHeight === 'auto' ? s.fontSize * 1.2 : s.lineHeight;
}
export function applyTextCase(text, c) {
    if (c === 'upper')
        return text.toLocaleUpperCase('ru');
    if (c === 'lower')
        return text.toLocaleLowerCase('ru');
    if (c === 'title')
        return text.replace(/(^|[\s\-«"(])(\p{L})/gu, (_, a, b) => a + b.toLocaleUpperCase('ru'));
    return text;
}
/** Раскладка текста по строкам: runs → сегменты, '\n' → строки, перенос по ширине при measureText. */
export function layoutText(n, style, measure, width) {
    const text = n.text ?? '';
    const cuts = new Set([0, text.length]);
    for (const r of n.runs ?? []) {
        cuts.add(Math.min(r.start, text.length));
        cuts.add(Math.min(r.end, text.length));
    }
    const pos = [...cuts].sort((a, b) => a - b);
    const segs = [];
    for (let i = 0; i + 1 < pos.length; i++) {
        const a = pos[i], b = pos[i + 1];
        if (b <= a)
            continue;
        let st = style;
        for (const r of n.runs ?? [])
            if (r.start <= a && r.end >= b)
                st = { ...st, ...r.style };
        segs.push({ text: applyTextCase(text.slice(a, b).split(EMBED_CHAR).join(''), st.textCase), style: st });
    }
    // разбить на строки по \n
    const lines = [[]];
    for (const s of segs) {
        const parts = s.text.split(/\r\n|\n|\r|\u2028/);
        parts.forEach((p, i) => {
            if (i > 0)
                lines.push([]);
            if (p)
                lines[lines.length - 1].push({ text: p, style: s.style });
        });
    }
    let out = lines;
    const wrap = measure && width && width > 0 && (n.textAutoResize === 'height' || n.textAutoResize === 'fixed');
    if (wrap) {
        out = [];
        for (const line of lines) {
            const tokens = [];
            for (const s of line)
                for (const t of s.text.split(/(\s+)/))
                    if (t)
                        tokens.push({ text: t, style: s.style });
            let cur = [], w = 0;
            for (const t of tokens) {
                const tw = measure(t.text, t.style) + t.text.length * t.style.letterSpacing;
                const isSpace = /^\s+$/.test(t.text);
                if (cur.length && !isSpace && w + tw > width + 0.5) {
                    while (cur.length && /^\s+$/.test(cur[cur.length - 1].text))
                        cur.pop();
                    out.push(cur);
                    cur = [];
                    w = 0;
                }
                if (!cur.length && isSpace)
                    continue;
                cur.push(t);
                w += tw;
            }
            out.push(cur);
        }
    }
    return out.map((segs2) => {
        const sts = segs2.length ? segs2.map((s) => s.style) : [style];
        return { segs: mergeSegs(segs2), lh: Math.max(...sts.map(resolvedLineHeight)), fs: Math.max(...sts.map((s) => s.fontSize)) };
    });
}
function mergeSegs(s) {
    const out = [];
    for (const x of s) {
        const last = out[out.length - 1];
        if (last && JSON.stringify(last.style) === JSON.stringify(x.style))
            last.text += x.text;
        else
            out.push({ ...x });
    }
    return out;
}
class Ctx {
    defs = [];
    warnings = new Set();
    n = 0;
    doc;
    o;
    stack = new Set();
    constructor(doc, o) { this.doc = doc; this.o = o; }
    id(kind) { return `${this.o.idPrefix ?? 'vd-'}${kind}${++this.n}`; }
    fontFamily(s) {
        if (this.o.fontResolver)
            return this.o.fontResolver(s.fontFamily, s.fontWeight, s.italic);
        return /[\s,]/.test(s.fontFamily) ? `'${s.fontFamily.replace(/'/g, '')}'` : s.fontFamily;
    }
    // ---------- paints ----------
    paint(p, n) {
        if (p.type === 'solid')
            return { fill: p.color, opacity: p.opacity ?? 1 };
        if (p.type === 'linear' || p.type === 'radial') {
            const id = this.id('g');
            const op = p.opacity ?? 1;
            const stops = (p.stops.length ? p.stops : [{ offset: 0, color: '#000000' }])
                .map((s) => `<stop${attrs({ offset: fmt(s.offset, 4), 'stop-color': s.color, 'stop-opacity': (s.opacity ?? 1) * op < 1 ? (s.opacity ?? 1) * op : undefined })}/>`)
                .join('');
            if (p.type === 'linear') {
                // семантика CSS linear-gradient(angle)
                const a = ((p.angle ?? 180) * Math.PI) / 180, dx = Math.sin(a), dy = -Math.cos(a);
                const L = (Math.abs(n.w * dx) + Math.abs(n.h * dy)) / 2, cx = n.w / 2, cy = n.h / 2;
                this.defs.push(`<linearGradient${attrs({ id, gradientUnits: 'userSpaceOnUse', x1: cx - dx * L, y1: cy - dy * L, x2: cx + dx * L, y2: cy + dy * L })}>${stops}</linearGradient>`);
            }
            else {
                // по умолчанию эллипс, вписанный в box (CSS closest-side); center/radius — доли box (SCHEMA v1.1 §2.3 п.2)
                const cx = (p.center?.x ?? 0.5) * n.w, cy = (p.center?.y ?? 0.5) * n.h;
                const rx = Math.max(1e-3, (p.radius?.x ?? 0.5) * n.w), ry = Math.max(1e-3, (p.radius?.y ?? 0.5) * n.h);
                const R = Math.max(rx, ry);
                const tr = rx === ry ? undefined : `translate(${fmt(cx)} ${fmt(cy)}) scale(${fmt(rx / R, 6)} ${fmt(ry / R, 6)}) translate(${fmt(-cx)} ${fmt(-cy)})`;
                this.defs.push(`<radialGradient${attrs({ id, gradientUnits: 'userSpaceOnUse', cx, cy, r: R, gradientTransform: tr })}>${stops}</radialGradient>`);
            }
            return { fill: `url(#${id})` };
        }
        // image paint → pattern
        if (p.type !== 'image')
            return null;
        const a = this.o.assetResolver?.(p.assetId);
        if (!a)
            return { fill: '#E5E5E5', opacity: 1 };
        const id = this.id('p');
        if (p.fit === 'tile') {
            const iw = a.width || n.w, ih = a.height || n.h;
            this.defs.push(`<pattern${attrs({ id, patternUnits: 'userSpaceOnUse', x: 0, y: 0, width: iw, height: ih })}><image${attrs({ href: a.href, width: iw, height: ih, preserveAspectRatio: 'none' })}/></pattern>`);
        }
        else {
            const par = p.fit === 'fit' ? 'xMidYMid meet' : 'xMidYMid slice';
            this.defs.push(`<pattern${attrs({ id, patternUnits: 'userSpaceOnUse', x: 0, y: 0, width: n.w, height: n.h })}><image${attrs({ href: a.href, width: n.w, height: n.h, preserveAspectRatio: par })}/></pattern>`);
        }
        return { fill: `url(#${id})`, opacity: p.opacity ?? 1 };
    }
    /** Заливки фигуры (снизу вверх). geom — строка «тег+геометрия» без fill. */
    fills(n, geom, fills = n.fills) {
        let out = '';
        for (const f of fills.filter(isVisible)) {
            const p = this.paint(f, n);
            if (!p)
                continue;
            out += geom(attrs({ fill: p.fill, 'fill-opacity': p.opacity !== undefined && p.opacity < 1 ? p.opacity : undefined, 'fill-rule': n.fillRule === 'evenodd' ? 'evenodd' : undefined }));
        }
        return out;
    }
    strokeAttrs(s, width = s.width) {
        return attrs({
            fill: 'none', stroke: s.color, 'stroke-width': width,
            'stroke-opacity': s.opacity !== undefined && s.opacity < 1 ? s.opacity : undefined,
            'stroke-dasharray': s.dash && s.dash.length ? s.dash.map((d) => fmt(d)).join(' ') : undefined,
            'stroke-linecap': s.cap && s.cap !== 'butt' ? s.cap : undefined,
            'stroke-linejoin': s.join && s.join !== 'miter' ? s.join : undefined,
        });
    }
    /** Обводки замкнутой фигуры с учётом align. */
    strokes(n, closed) {
        let out = '';
        const d = shapePath(n);
        for (const s of n.strokes.filter(isVisible)) {
            if (s.width <= 0)
                continue;
            const align = closed ? s.align : 'center';
            const nativeRect = n.type !== 'ellipse' && !['polygon', 'star', 'vector', 'line', 'arrow'].includes(n.type);
            if (align === 'center' || !d) {
                out += this.shapeEl(n, 0, this.strokeAttrs(s));
            }
            else if (nativeRect || n.type === 'ellipse') {
                const k = align === 'inside' ? -s.width / 2 : s.width / 2;
                out += this.shapeEl(n, k, this.strokeAttrs(s));
            }
            else if (align === 'inside') {
                const cid = this.id('c');
                this.defs.push(`<clipPath id="${cid}"><path${attrs({ d, 'clip-rule': n.fillRule === 'evenodd' ? 'evenodd' : undefined })}/></clipPath>`);
                out += `<path${attrs({ d, 'clip-path': `url(#${cid})` })}${this.strokeAttrs(s, s.width * 2)}/>`;
            }
            else {
                const mid = this.id('m');
                const pad = s.width * 2;
                this.defs.push(`<mask${attrs({ id: mid, maskUnits: 'userSpaceOnUse', x: -pad, y: -pad, width: n.w + pad * 2, height: n.h + pad * 2 })}><rect${attrs({ x: -pad, y: -pad, width: n.w + pad * 2, height: n.h + pad * 2, fill: '#FFFFFF' })}/><path${attrs({ d, fill: '#000000' })}/></mask>`);
                out += `<path${attrs({ d, mask: `url(#${mid})` })}${this.strokeAttrs(s, s.width * 2)}/>`;
            }
        }
        return out;
    }
    /** Элемент формы узла; k — смещение контура наружу (+) / внутрь (−). */
    shapeEl(n, k, extra) {
        if (n.type === 'ellipse') {
            return `<ellipse${attrs({ cx: n.w / 2, cy: n.h / 2, rx: Math.max(0, n.w / 2 + k), ry: Math.max(0, n.h / 2 + k) })}${extra}/>`;
        }
        const r = n.cornerRadius;
        const isRectLike = ['rect', 'frame', 'component', 'instance', 'section', 'sticky', 'image'].includes(n.type);
        if (isRectLike) {
            const rr = r.map((v) => (v > 0 ? Math.max(0, v + k) : 0));
            const x = -k, y = -k, w = Math.max(0, n.w + 2 * k), h = Math.max(0, n.h + 2 * k);
            if (rr.every((v) => v === rr[0])) {
                return `<rect${attrs({ x: x || undefined, y: y || undefined, width: w, height: h, rx: rr[0] || undefined })}${extra}/>`;
            }
            return `<path${attrs({ d: roundedRectPath(x, y, w, h, rr) })}${extra}/>`;
        }
        const d = shapePath(n);
        return d ? `<path${attrs({ d })}${extra}/>` : '';
    }
    // ---------- effects ----------
    filter(n) {
        const eff = n.effects.filter((e) => isVisible(e) && e.type !== 'background-blur');
        if (!eff.length)
            return undefined;
        const id = this.id('f');
        const pad = Math.max(0, ...eff.map((e) => Math.abs(e.x) + Math.abs(e.y) + e.blur * 1.5 + Math.abs(e.spread))) + 2;
        const parts = [];
        const drops = [], inners = [];
        let k = 0;
        const flood = (e) => attrs({ 'flood-color': e.color, 'flood-opacity': e.opacity ?? 1 });
        for (const e of eff) {
            const r = `r${k++}`;
            if (e.type === 'drop-shadow') {
                let src = 'SourceAlpha';
                if (e.spread) {
                    parts.push(`<feMorphology${attrs({ in: src, operator: e.spread > 0 ? 'dilate' : 'erode', radius: Math.abs(e.spread), result: `${r}m` })}/>`);
                    src = `${r}m`;
                }
                parts.push(`<feOffset${attrs({ in: src, dx: e.x, dy: e.y, result: `${r}o` })}/>`);
                parts.push(`<feGaussianBlur${attrs({ in: `${r}o`, stdDeviation: e.blur / 2, result: `${r}b` })}/>`);
                parts.push(`<feFlood${flood(e)} result="${r}c"/>`);
                parts.push(`<feComposite${attrs({ in: `${r}c`, in2: `${r}b`, operator: 'in', result: r })}/>`);
                drops.push(r);
            }
            else if (e.type === 'inner-shadow') {
                parts.push(`<feComponentTransfer in="SourceAlpha" result="${r}i"><feFuncA type="table" tableValues="1 0"/></feComponentTransfer>`);
                let src = `${r}i`;
                if (e.spread) {
                    parts.push(`<feMorphology${attrs({ in: src, operator: e.spread > 0 ? 'dilate' : 'erode', radius: Math.abs(e.spread), result: `${r}m` })}/>`);
                    src = `${r}m`;
                }
                parts.push(`<feOffset${attrs({ in: src, dx: e.x, dy: e.y, result: `${r}o` })}/>`);
                parts.push(`<feGaussianBlur${attrs({ in: `${r}o`, stdDeviation: e.blur / 2, result: `${r}b` })}/>`);
                parts.push(`<feFlood${flood(e)} result="${r}c"/>`);
                parts.push(`<feComposite${attrs({ in: `${r}c`, in2: `${r}b`, operator: 'in', result: `${r}s` })}/>`);
                parts.push(`<feComposite${attrs({ in: `${r}s`, in2: 'SourceAlpha', operator: 'in', result: r })}/>`);
                inners.push(r);
            }
        }
        parts.push(`<feMerge result="merged">${[...drops, 'SourceGraphic', ...inners].map((x) => `<feMergeNode in="${x}"/>`).join('')}</feMerge>`);
        const blur = eff.filter((e) => e.type === 'layer-blur').reduce((a, e) => a + e.blur, 0);
        if (blur > 0)
            parts.push(`<feGaussianBlur${attrs({ in: 'merged', stdDeviation: blur / 2 })}/>`);
        this.defs.push(`<filter${attrs({ id, filterUnits: 'userSpaceOnUse', x: -pad, y: -pad, width: n.w + pad * 2, height: n.h + pad * 2, 'color-interpolation-filters': 'sRGB' })}>${parts.join('')}</filter>`);
        return `url(#${id})`;
    }
    // ---------- nodes ----------
    children(n) {
        let kids = childrenOf(this.doc, n.id);
        if (!kids.length && n.type === 'instance' && n.componentRef && this.doc.nodes[n.componentRef]) {
            kids = childrenOf(this.doc, n.componentRef);
        }
        if (n.type === 'instance' && n.overrides && typeof n.overrides === 'object' && Object.keys(n.overrides).length) {
            this.warnings.add(`overrides инстанса не применяются до этапа 3 (узел ${n.id})`);
        }
        return kids.map((c) => this.node(c)).join('');
    }
    node(n, transformOverride) {
        if (!n.visible || this.stack.has(n.id))
            return '';
        this.stack.add(n.id);
        if (n.effects.some((e) => isVisible(e) && e.type === 'background-blur'))
            this.warnings.add(`background-blur не рисуется (узел ${n.id})`);
        try {
            const body = this.body(n);
            if (!body)
                return '';
            const m = n.type === 'connector' ? invert(parentMatrix(this.doc, n)) : localMatrix(n);
            const transform = transformOverride ?? matrixAttr(m);
            const filter = this.filter(n);
            return `<g${attrs({
                'data-node-id': this.o.includeNodeIds === false ? undefined : n.id,
                transform: transform || undefined,
                opacity: n.opacity < 1 ? n.opacity : undefined,
                style: n.blendMode !== 'normal' ? `mix-blend-mode:${n.blendMode}` : undefined,
                filter,
            })}>${body}</g>`;
        }
        finally {
            this.stack.delete(n.id);
        }
    }
    body(n) {
        switch (n.type) {
            case 'page':
            case 'group': return this.children(n);
            case 'frame':
            case 'component':
            case 'instance':
            case 'section': return this.frame(n);
            case 'rect':
            case 'ellipse':
            case 'polygon':
            case 'star':
                return this.fills(n, (e) => this.shapeEl(n, 0, e)) + this.strokes(n, true);
            case 'vector': {
                const d = shapePath(n);
                if (!d)
                    return '';
                const closed = n.path ? /z\s*$/i.test(n.path.trim()) || (n.closed ?? false) : (n.closed ?? false);
                return this.fills(n, (e) => `<path${attrs({ d })}${e}/>`) + this.strokes(n, closed);
            }
            case 'line':
            case 'arrow': {
                const pts = n.points && n.points.length >= 2 ? n.points : [{ x: 0, y: 0 }, { x: n.w, y: n.h }];
                return this.line(n, pts, n.strokes.filter(isVisible)[0] ?? (n.type === 'arrow' ? DEFAULT_CONNECTOR_STROKE : undefined)) + this.label(n, polylineMid(pts));
            }
            case 'text': return this.text(n, n.style, 0, 0, n.w, false, n.h);
            case 'sticky': {
                const fills = n.fills.length ? n.fills : [{ type: 'solid', color: STICKY_DEFAULT_FILL }];
                return this.fills(n, (e) => this.shapeEl(n, 0, e), fills) + this.strokes(n, true) +
                    this.text(n, n.style, STICKY_PADDING, STICKY_PADDING, Math.max(0, n.w - STICKY_PADDING * 2), true, Math.max(0, n.h - STICKY_PADDING * 2));
            }
            case 'image': return this.image(n);
            case 'connector': return this.connector(n);
            case 'boolean': return this.boolean(n);
            case 'mask': return this.mask(n);
        }
    }
    frame(n) {
        let out = this.fills(n, (e) => this.shapeEl(n, 0, e));
        const kids = this.children(n);
        if (kids) {
            if (n.clipContent) {
                const cid = this.id('c');
                this.defs.push(`<clipPath id="${cid}">${this.shapeEl(n, 0, '')}</clipPath>`);
                out += `<g clip-path="url(#${cid})">${kids}</g>`;
            }
            else
                out += kids;
        }
        return out + this.strokes(n, true);
    }
    image(n) {
        const a = n.assetId ? this.o.assetResolver?.(n.assetId) : null;
        let out = '';
        if (!a)
            out = `<rect${attrs({ width: n.w, height: n.h, fill: '#E5E5E5', rx: n.cornerRadius[0] || undefined })}/>`;
        else if (n.fit === 'tile') {
            out = this.fills(n, (e) => this.shapeEl(n, 0, e), [{ type: 'image', assetId: n.assetId, fit: 'tile' }]);
        }
        else {
            const par = n.fit === 'fit' ? 'xMidYMid meet' : 'xMidYMid slice';
            const hasR = n.cornerRadius.some((r) => r > 0);
            let clip;
            if (hasR) {
                clip = this.id('c');
                this.defs.push(`<clipPath id="${clip}">${this.shapeEl(n, 0, '')}</clipPath>`);
            }
            out = `<image${attrs({ href: a.href, width: n.w, height: n.h, preserveAspectRatio: par, 'clip-path': clip ? `url(#${clip})` : undefined })}/>`;
        }
        return this.fills(n, (e) => this.shapeEl(n, 0, e), n.fills.filter((f) => f.type !== 'image')) + out + this.strokes(n, true);
    }
    /**
     * boxH — высота области текста для style.verticalAlign (middle/bottom); без неё — от верха.
     */
    text(n, style, ox, oy, width, wrapAlways = false, boxH) {
        if (!n.text)
            return '';
        const nn = wrapAlways && (!n.textAutoResize || n.textAutoResize === 'width') ? { ...n, textAutoResize: 'fixed' } : n;
        const lines = layoutText(nn, style, this.o.measureText, width);
        const total = lines.reduce((a, l) => a + l.lh, 0);
        const k = style.verticalAlign === 'middle' ? 0.5 : style.verticalAlign === 'bottom' ? 1 : 0;
        let y = oy + (boxH !== undefined && k ? (boxH - total) * k : 0), out = '';
        const anchor = style.align === 'center' ? 'middle' : style.align === 'right' ? 'end' : undefined;
        const x = ox + (style.align === 'center' ? width / 2 : style.align === 'right' ? width : 0);
        for (const line of lines) {
            const baseline = y + line.lh / 2 + line.fs * ASCENT_SHIFT;
            if (line.segs.length) {
                const first = line.segs[0].style;
                const single = line.segs.length === 1;
                const textAttrs = this.textStyleAttrs(first, true);
                const content = single
                    ? escapeXml(line.segs[0].text)
                    : line.segs.map((s) => `<tspan${this.textStyleAttrs(s.style, false, first)}>${escapeXml(s.text)}</tspan>`).join('');
                out += `<text${attrs({ x, y: baseline, 'text-anchor': anchor })}${textAttrs} xml:space="preserve">${content}</text>`;
            }
            y += line.lh;
        }
        return out;
    }
    /** Подпись стрелки/коннектора (Y.Text `text`, SCHEMA §2.2 Q1): по центру в точке p, без переноса. */
    label(n, p) {
        if (!n.text || !n.style || !p)
            return '';
        const style = { ...n.style, align: 'center' };
        const lines = layoutText({ ...n, textAutoResize: 'width' }, style);
        const total = lines.reduce((a, l) => a + l.lh, 0);
        let y = p.y - total / 2, out = '';
        for (const line of lines) {
            const baseline = y + line.lh / 2 + line.fs * ASCENT_SHIFT;
            if (line.segs.length) {
                const first = line.segs[0].style;
                const content = line.segs.length === 1
                    ? escapeXml(line.segs[0].text)
                    : line.segs.map((s) => `<tspan${this.textStyleAttrs(s.style, false, first)}>${escapeXml(s.text)}</tspan>`).join('');
                out += `<text${attrs({ x: p.x, y: baseline, 'text-anchor': 'middle' })}${this.textStyleAttrs(first, true)} xml:space="preserve">${content}</text>`;
            }
            y += line.lh;
        }
        return out ? `<g data-label="1">${out}</g>` : '';
    }
    textStyleAttrs(s, full, base) {
        const face = this.o.fontFace;
        if (face) {
            s = { ...s, ...face(s) };
            if (base)
                base = { ...base, ...face(base) };
        }
        const a = {};
        const diff = (k) => full || !base || base[k] !== s[k];
        if (diff('fontFamily') || diff('fontWeight') || diff('italic'))
            a['font-family'] = this.fontFamily(s);
        if (diff('fontSize'))
            a['font-size'] = s.fontSize;
        if (diff('fontWeight') && (full ? s.fontWeight !== 400 : true))
            a['font-weight'] = s.fontWeight;
        if (diff('italic') && (full ? s.italic : true))
            a['font-style'] = s.italic ? 'italic' : 'normal';
        if (diff('color'))
            a.fill = s.color;
        if (diff('letterSpacing') && (full ? s.letterSpacing !== 0 : true))
            a['letter-spacing'] = s.letterSpacing;
        if (diff('decoration') && (full ? s.decoration !== 'none' : true))
            a['text-decoration'] = s.decoration;
        return attrs(a);
    }
    line(n, pts, s, curve) {
        if (!s || pts.length < 2)
            return '';
        const d = curve ?? pts.map((q, i) => `${i ? 'L' : 'M'}${fmt(q.x)} ${fmt(q.y)}`).join('');
        let out = !curve && pts.length === 2
            ? `<line${attrs({ x1: pts[0].x, y1: pts[0].y, x2: pts[1].x, y2: pts[1].y })}${this.strokeAttrs(s)}/>`
            : `<path${attrs({ d })}${this.strokeAttrs(s)}/>`;
        const head = (h, tip, from) => {
            if (!h || h === 'none')
                return '';
            const ang = Math.atan2(tip.y - from.y, tip.x - from.x);
            const size = Math.max(6, s.width * 3);
            const pt = (len, da) => ({ x: tip.x - Math.cos(ang + da) * len, y: tip.y - Math.sin(ang + da) * len });
            if (h === 'dot')
                return `<circle${attrs({ cx: tip.x, cy: tip.y, r: size / 2, fill: s.color, 'fill-opacity': s.opacity !== undefined && s.opacity < 1 ? s.opacity : undefined })}/>`;
            const a = pt(size, Math.PI / 6), b = pt(size, -Math.PI / 6);
            if (h === 'triangle')
                return `<path${attrs({ d: `M${fmt(tip.x)} ${fmt(tip.y)}L${fmt(a.x)} ${fmt(a.y)}L${fmt(b.x)} ${fmt(b.y)}Z`, fill: s.color, 'fill-opacity': s.opacity !== undefined && s.opacity < 1 ? s.opacity : undefined })}/>`;
            return `<path${attrs({ d: `M${fmt(a.x)} ${fmt(a.y)}L${fmt(tip.x)} ${fmt(tip.y)}L${fmt(b.x)} ${fmt(b.y)}` })}${this.strokeAttrs({ ...s, dash: undefined, cap: 'round', join: 'round' })}/>`;
        };
        out += head(n.endHead, pts[pts.length - 1], pts[pts.length - 2]);
        out += head(n.startHead, pts[0], pts[1]);
        return out;
    }
    connectorEnd(e, other) {
        const fallback = e?.point ?? { x: 0, y: 0 };
        const target = e?.nodeId ? this.doc.nodes[e.nodeId] : undefined;
        if (!target) {
            const dx = other.x - fallback.x, dy = other.y - fallback.y;
            return { p: fallback, side: Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'bottom' : 'top' };
        }
        const b = absoluteBox(this.doc, target.id);
        const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
        let side = e?.side && e.side !== 'auto' ? e.side : undefined;
        if (!side) {
            const dx = other.x - cx, dy = other.y - cy;
            side = Math.abs(dx) * b.h > Math.abs(dy) * b.w ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'bottom' : 'top';
        }
        const p = side === 'top' ? { x: cx, y: b.y } : side === 'bottom' ? { x: cx, y: b.y + b.h } : side === 'left' ? { x: b.x, y: cy } : { x: b.x + b.w, y: cy };
        return { p, side };
    }
    connector(n) {
        const centerOf = (e) => {
            const t = e?.nodeId ? this.doc.nodes[e.nodeId] : undefined;
            if (!t)
                return e?.point ?? { x: 0, y: 0 };
            const b = absoluteBox(this.doc, t.id);
            return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
        };
        const mid = n.points ?? [];
        const a = this.connectorEnd(n.from, mid[0] ?? centerOf(n.to));
        const b = this.connectorEnd(n.to, mid[mid.length - 1] ?? centerOf(n.from));
        let pts = [a.p, ...mid, b.p];
        let curve;
        if (n.routing === 'elbow') {
            const out = [pts[0]];
            let horizontalFirst = a.side === 'left' || a.side === 'right';
            for (let i = 1; i < pts.length; i++) {
                const p0 = out[out.length - 1], p1 = pts[i];
                if (p0.x !== p1.x && p0.y !== p1.y)
                    out.push(horizontalFirst ? { x: p1.x, y: p0.y } : { x: p0.x, y: p1.y });
                out.push(p1);
                horizontalFirst = !horizontalFirst;
            }
            pts = out;
        }
        else if (n.routing === 'curve') {
            const dist = Math.hypot(b.p.x - a.p.x, b.p.y - a.p.y) / 2;
            const nv = (s) => (s === 'left' ? { x: -1, y: 0 } : s === 'right' ? { x: 1, y: 0 } : s === 'top' ? { x: 0, y: -1 } : { x: 0, y: 1 });
            const na = nv(a.side), nb = nv(b.side);
            const c1 = { x: a.p.x + na.x * dist, y: a.p.y + na.y * dist }, c2 = { x: b.p.x + nb.x * dist, y: b.p.y + nb.y * dist };
            curve = `M${fmt(a.p.x)} ${fmt(a.p.y)}C${fmt(c1.x)} ${fmt(c1.y)} ${fmt(c2.x)} ${fmt(c2.y)} ${fmt(b.p.x)} ${fmt(b.p.y)}`;
            pts = [a.p, c1, c2, b.p];
        }
        const mid2 = curve ? bezierPoint(pts[0], pts[1], pts[2], pts[3], 0.5) : polylineMid(pts);
        return this.line(n, pts, n.strokes.filter(isVisible)[0] ?? DEFAULT_CONNECTOR_STROKE, curve) + this.label(n, mid2);
    }
    childGeom(c) {
        const d = shapePath(c);
        if (!d)
            return null;
        return `<path${attrs({ d, transform: matrixAttr(localMatrix(c)) || undefined })}`;
    }
    boolean(n) {
        const kids = childrenOf(this.doc, n.id).filter((c) => c.visible);
        const geoms = kids.map((c) => this.childGeom(c)).filter((g) => !!g);
        if (!geoms.length)
            return '';
        const op = n.booleanOp ?? 'union';
        const fills = n.fills.length ? n.fills : kids[0]?.fills ?? [];
        let out = '';
        for (const f of fills.filter(isVisible)) {
            const p = this.paint(f, n);
            if (!p)
                continue;
            const fillA = attrs({ fill: p.fill });
            const o = p.opacity !== undefined && p.opacity < 1 ? p.opacity : undefined;
            if (op === 'union')
                out += `<g${attrs({ opacity: o })}>${geoms.map((g) => `${g}${fillA}/>`).join('')}</g>`;
            else if (op === 'exclude') {
                const d = kids.map((c) => { const s = shapePath(c); return s ? transformD(s, localMatrix(c)) : ''; }).join('');
                out += `<path${attrs({ d, 'fill-rule': 'evenodd', 'fill-opacity': o })}${fillA}/>`;
            }
            else if (op === 'intersect') {
                let inner = `${geoms[0]}${fillA}/>`;
                for (const g of geoms.slice(1)) {
                    const cid = this.id('c');
                    this.defs.push(`<clipPath id="${cid}">${g}/></clipPath>`);
                    inner = `<g clip-path="url(#${cid})">${inner}</g>`;
                }
                out += `<g${attrs({ opacity: o })}>${inner}</g>`;
            }
            else {
                const mid = this.id('m');
                const pad = 1e4;
                this.defs.push(`<mask${attrs({ id: mid, maskUnits: 'userSpaceOnUse', x: -pad, y: -pad, width: pad * 2, height: pad * 2 })}><rect${attrs({ x: -pad, y: -pad, width: pad * 2, height: pad * 2, fill: '#FFFFFF' })}/>${geoms.slice(1).map((g) => `${g} fill="#000000"/>`).join('')}</mask>`);
                out += `<g${attrs({ opacity: o, mask: `url(#${mid})` })}>${geoms[0]}${fillA}/></g>`;
            }
        }
        const strokes = n.strokes.filter(isVisible);
        if (strokes.length && op !== 'union')
            this.warnings.add(`обводка boolean (${op}) рисуется по операндам, не по результату (узел ${n.id})`);
        for (const s of strokes)
            out += geoms.map((g) => `${g}${this.strokeAttrs(s)}/>`).join('');
        return out;
    }
    mask(n) {
        const [m, ...rest] = childrenOf(this.doc, n.id);
        if (!m)
            return '';
        // Простая непрозрачная форма → clipPath (поддерживается и в PDF), иначе альфа-маска.
        const d = shapePath(m);
        const opaque = m.opacity === 1 && !m.effects.some(isVisible) && m.fills.filter(isVisible).every((f) => f.type === 'solid' && (f.opacity ?? 1) === 1) && m.fills.some(isVisible);
        const luminance = n.maskType === 'luminance';
        if (d && opaque && !luminance && !['line', 'arrow'].includes(m.type)) {
            const cid = this.id('c');
            this.defs.push(`<clipPath id="${cid}"><path${attrs({ d, transform: matrixAttr(localMatrix(m)) || undefined, 'clip-rule': m.fillRule === 'evenodd' ? 'evenodd' : undefined })}/></clipPath>`);
            return `<g clip-path="url(#${cid})">${rest.map((c) => this.node(c)).join('')}</g>`;
        }
        const mid = this.id('m');
        const pad = 1e4;
        this.defs.push(`<mask${attrs({ id: mid, maskUnits: 'userSpaceOnUse', x: -pad, y: -pad, width: pad * 2, height: pad * 2, 'mask-type': luminance ? undefined : 'alpha', style: luminance ? undefined : 'mask-type:alpha' })}>${this.node({ ...m, visible: true })}</mask>`);
        return `<g mask="url(#${mid})">${rest.map((c) => this.node(c)).join('')}</g>`;
    }
}
/** Середина ломаной по длине. */
export function polylineMid(pts) {
    if (!pts.length)
        return null;
    const segs = [];
    let total = 0;
    for (let i = 1; i < pts.length; i++) {
        const l = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
        segs.push(l);
        total += l;
    }
    if (!total)
        return { ...pts[0] };
    let half = total / 2;
    for (let i = 0; i < segs.length; i++) {
        if (half <= segs[i] || i === segs.length - 1) {
            const t = segs[i] ? Math.min(1, half / segs[i]) : 0;
            return { x: pts[i].x + (pts[i + 1].x - pts[i].x) * t, y: pts[i].y + (pts[i + 1].y - pts[i].y) * t };
        }
        half -= segs[i];
    }
    return { ...pts[pts.length - 1] };
}
function bezierPoint(p0, p1, p2, p3, t) {
    const u = 1 - t;
    return {
        x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
        y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
    };
}
function transformD(d, m) {
    return transformPathD(d, m);
}
export function matrixAttr(m) {
    const [a, b, c, d, e, f] = m;
    if (a === 1 && b === 0 && c === 0 && d === 1)
        return e || f ? `translate(${fmt(e)} ${fmt(f)})` : '';
    return `matrix(${[a, b, c, d, e, f].map((v) => fmt(v, 6)).join(' ')})`;
}
/** Корни экспорта по умолчанию: дети первой страницы, иначе узлы без родителя. */
export function defaultRoots(doc) {
    const roots = childrenOf(doc, null);
    const page = roots.find((r) => r.type === 'page');
    if (page)
        return childrenOf(doc, page.id);
    return roots;
}
/** Рамка экспорта (абсолютная) и список узлов. */
export function exportTargets(doc, o) {
    let nodes;
    if (o.nodeIds?.length)
        nodes = o.nodeIds.map((id) => doc.nodes[id]).filter((n) => !!n);
    else if (o.rootId) {
        const r = doc.nodes[o.rootId];
        if (!r)
            throw new Error(`Узел ${o.rootId} не найден`);
        nodes = r.type === 'page' ? childrenOf(doc, r.id) : [r];
    }
    else
        nodes = defaultRoots(doc);
    nodes = nodes.filter((n) => n.visible);
    const b = unionBoxes(nodes.map((n) => absoluteBox(doc, n.id))) ?? { x: 0, y: 0, w: 0, h: 0 };
    const pad = o.padding ?? 0;
    const empty = !nodes.length || !(b.w > 0) || !(b.h > 0);
    return { nodes, bounds: { x: b.x - pad, y: b.y - pad, w: b.w + pad * 2, h: b.h + pad * 2 }, empty };
}
/** Полный результат экспорта (с размерами). */
export function renderSvg(raw, o = {}) {
    const doc = normalizeDoc(raw);
    const ctx = new Ctx(doc, o);
    const { nodes, bounds, empty } = exportTargets(doc, o);
    const body = nodes.map((n) => {
        const pm = parentMatrix(doc, n);
        const inner = ctx.node(n);
        const pa = matrixAttr(pm);
        return pa ? `<g transform="${pa}">${inner}</g>` : inner;
    }).join('');
    const W = Math.max(0, bounds.w), H = Math.max(0, bounds.h);
    const bg = o.background && parseColor(o.background) ? `<rect${attrs({ width: W, height: H, fill: o.background })}/>` : '';
    const shift = bounds.x || bounds.y ? ` transform="translate(${fmt(-bounds.x)} ${fmt(-bounds.y)})"` : '';
    const svg = (o.xmlDeclaration ? '<?xml version="1.0" encoding="UTF-8"?>\n' : '') +
        `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"${attrs({ width: W, height: H, viewBox: `0 0 ${fmt(W)} ${fmt(H)}` })} fill="none">` +
        (ctx.defs.length ? `<defs>${ctx.defs.join('')}</defs>` : '') +
        bg + `<g${shift}>${body}</g></svg>`;
    return { svg, width: W, height: H, bounds, empty, warnings: [...ctx.warnings] };
}
/** Экспорт сцены в строку SVG. */
export function sceneToSvg(raw, o = {}) {
    return renderSvg(raw, o).svg;
}
/** SVG-код одной иконки/узла для Inspect (без data-атрибутов). */
export function nodeToSvgSnippet(raw, nodeId, o = {}) {
    return sceneToSvg(raw, { ...o, rootId: nodeId, includeNodeIds: false });
}
export { absoluteMatrix, invert };
//# sourceMappingURL=svg.js.map