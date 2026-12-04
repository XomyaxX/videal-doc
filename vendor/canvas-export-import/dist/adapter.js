import { NODE_TYPES } from './types.js';
import { parseColor, toHex } from './util/color.js';
import { generateNKeysBetween } from './util/order-key.js';
const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v, d) => {
    const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
    return typeof n === 'number' && Number.isFinite(n) ? n : d;
};
const str = (v, d) => (typeof v === 'string' ? v : d);
const bool = (v, d) => (typeof v === 'boolean' ? v : d);
const oneOf = (v, list, d) => (typeof v === 'string' && list.includes(v) ? v : d);
const clamp01 = (v) => Math.min(1, Math.max(0, v));
export const DEFAULT_TEXT_STYLE = {
    fontFamily: 'DejaVu Sans',
    fontSize: 16,
    fontWeight: 400,
    italic: false,
    lineHeight: 'auto',
    letterSpacing: 0,
    align: 'left',
    color: '#000000',
    decoration: 'none',
    textCase: 'none',
    verticalAlign: 'top',
};
/** Типы с текстом в Y.Text (SCHEMA §2.2 Q1): подпись стрелки/коннектора — тот же `text`. */
export const TEXT_NODE_TYPES = new Set(['text', 'sticky', 'arrow', 'connector']);
/** Цвет текста по умолчанию у sticky и подписей (SCHEMA v1.1 §2.3 п.16). */
export const LABEL_TEXT_COLOR = '#1E1E1E';
export const STICKY_DEFAULT_SIZE = 240;
export const DEFAULT_LAYOUT = {
    mode: 'none', gap: 0, padding: [0, 0, 0, 0],
    align: { main: 'start', cross: 'start' }, wrap: false, sizing: { h: 'fixed', v: 'fixed' },
};
export const STICKY_DEFAULT_FILL = '#FFE27A';
export const STICKY_PADDING = 16;
export const STAR_DEFAULT_INNER = 0.382;
const NODE_TYPE_ALIASES = {
    rectangle: 'rect', circle: 'ellipse', oval: 'ellipse', path: 'vector', picture: 'image',
    note: 'sticky', 'component-set': 'component',
};
const BLENDS = [
    'normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn',
    'hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity',
];
/** '#RRGGBBAA' / rgba() → { hex '#RRGGBB', alpha } */
export function splitColor(v, fallback = '#000000') {
    const c = parseColor(typeof v === 'string' ? v : undefined);
    if (!c)
        return { hex: fallback, alpha: 1 };
    return { hex: toHex(c), alpha: c.a };
}
function withOpacity(o, alpha, raw) {
    const base = raw === undefined ? undefined : clamp01(num(raw, 1));
    const op = (base ?? 1) * alpha;
    if (base !== undefined || alpha < 1)
        o.opacity = op;
    return o;
}
function normStops(v) {
    if (!Array.isArray(v))
        return [];
    return v.filter(isObj).map((s, i, a) => {
        const { hex, alpha } = splitColor(s.color);
        const st = { offset: clamp01(num(s.offset ?? s.position, a.length > 1 ? i / (a.length - 1) : 0)), color: hex };
        return withOpacity(st, alpha, s.opacity);
    }).sort((a, b) => a.offset - b.offset);
}
export function normPaint(v) {
    if (typeof v === 'string') {
        const { hex, alpha } = splitColor(v);
        return withOpacity({ type: 'solid', color: hex }, alpha, undefined);
    }
    if (!isObj(v))
        return null;
    const type = str(v.type, v.assetId || v.fileId ? 'image' : v.stops ? 'linear' : 'solid');
    const visible = v.visible === undefined ? undefined : bool(v.visible, true);
    let p = null;
    if (type === 'solid') {
        const { hex, alpha } = splitColor(v.color);
        p = withOpacity({ type: 'solid', color: hex }, alpha, v.opacity);
    }
    else if (type === 'linear' || type === 'radial' || type === 'gradient-linear' || type === 'gradient-radial') {
        const t = type.includes('radial') ? 'radial' : 'linear';
        const g = { type: t, stops: normStops(v.stops), angle: num(v.angle, 180) };
        if (t === 'radial') {
            if (isObj(v.center))
                g.center = { x: num(v.center.x, 0.5), y: num(v.center.y, 0.5) };
            if (isObj(v.radius))
                g.radius = { x: Math.max(0, num(v.radius.x, 0.5)), y: Math.max(0, num(v.radius.y, 0.5)) };
            else if (typeof v.radius === 'number')
                g.radius = { x: Math.max(0, v.radius), y: Math.max(0, v.radius) };
        }
        if (v.opacity !== undefined)
            g.opacity = clamp01(num(v.opacity, 1));
        p = g;
    }
    else if (type === 'image') {
        const fit = oneOf(v.fit ?? v.scaleMode, ['fill', 'fit', 'crop', 'tile'], 'fill');
        p = { type: 'image', assetId: str(v.assetId ?? v.fileId, ''), fit };
        if (v.opacity !== undefined)
            p.opacity = clamp01(num(v.opacity, 1));
    }
    if (p && visible !== undefined)
        p.visible = visible;
    return p;
}
export function normStroke(v) {
    if (!isObj(v))
        return null;
    const { hex, alpha } = splitColor(v.color);
    const s = {
        color: hex,
        width: Math.max(0, num(v.width ?? v.weight, 1)),
        align: oneOf(v.align, ['inside', 'center', 'outside'], 'center'),
    };
    withOpacity(s, alpha, v.opacity);
    if (Array.isArray(v.dash) && v.dash.length)
        s.dash = v.dash.map((d) => Math.max(0, num(d, 0)));
    const cap = oneOf(v.cap, ['butt', 'round', 'square'], 'butt');
    if (v.cap !== undefined)
        s.cap = cap;
    const join = oneOf(v.join, ['miter', 'round', 'bevel'], 'miter');
    if (v.join !== undefined)
        s.join = join;
    if (v.visible !== undefined)
        s.visible = bool(v.visible, true);
    return s;
}
const EFFECT_ALIASES = {
    'drop-shadow': 'drop-shadow', dropShadow: 'drop-shadow', DROP_SHADOW: 'drop-shadow', shadow: 'drop-shadow',
    'inner-shadow': 'inner-shadow', innerShadow: 'inner-shadow', INNER_SHADOW: 'inner-shadow',
    'layer-blur': 'layer-blur', blur: 'layer-blur', layerBlur: 'layer-blur', LAYER_BLUR: 'layer-blur',
    'background-blur': 'background-blur', backgroundBlur: 'background-blur', BACKGROUND_BLUR: 'background-blur',
};
export function normEffect(v) {
    if (!isObj(v))
        return null;
    const type = EFFECT_ALIASES[str(v.type, '')];
    if (!type)
        return null;
    const { hex, alpha } = splitColor(v.color ?? '#00000040');
    const e = {
        type, x: num(v.x ?? (isObj(v.offset) ? v.offset.x : undefined), 0), y: num(v.y ?? (isObj(v.offset) ? v.offset.y : undefined), 0),
        blur: Math.max(0, num(v.blur ?? v.radius, 0)), spread: num(v.spread, 0), color: hex,
    };
    withOpacity(e, alpha, v.opacity);
    if (v.visible !== undefined)
        e.visible = bool(v.visible, true);
    return e;
}
export function normCorner(v) {
    if (typeof v === 'number') {
        const r = Math.max(0, v);
        return [r, r, r, r];
    }
    if (Array.isArray(v)) {
        const a = v.map((x) => Math.max(0, num(x, 0)));
        if (a.length === 1)
            return [a[0], a[0], a[0], a[0]];
        if (a.length >= 4)
            return [a[0], a[1], a[2], a[3]];
        return [a[0] ?? 0, a[1] ?? 0, a[0] ?? 0, a[1] ?? 0];
    }
    if (isObj(v))
        return [num(v.tl ?? v.topLeft, 0), num(v.tr ?? v.topRight, 0), num(v.br ?? v.bottomRight, 0), num(v.bl ?? v.bottomLeft, 0)];
    return [0, 0, 0, 0];
}
/** padding: число | [v,h] | [t,r,b,l] | {t,r,b,l} | {top,right,bottom,left} → [t,r,b,l] */
export function normPadding(v) {
    if (typeof v === 'number')
        return [v, v, v, v];
    if (Array.isArray(v)) {
        const a = v.map((x) => num(x, 0));
        if (a.length === 1)
            return [a[0], a[0], a[0], a[0]];
        if (a.length === 2)
            return [a[0], a[1], a[0], a[1]];
        if (a.length === 3)
            return [a[0], a[1], a[2], a[1]];
        return [a[0] ?? 0, a[1] ?? 0, a[2] ?? 0, a[3] ?? 0];
    }
    if (isObj(v))
        return [num(v.t ?? v.top, 0), num(v.r ?? v.right, 0), num(v.b ?? v.bottom, 0), num(v.l ?? v.left, 0)];
    return [0, 0, 0, 0];
}
const MAIN = ['start', 'center', 'end', 'space-between'];
const CROSS = ['start', 'center', 'end', 'stretch', 'baseline'];
const SYN = { min: 'start', max: 'end', left: 'start', top: 'start', right: 'end', bottom: 'end', middle: 'center', 'flex-start': 'start', 'flex-end': 'end', between: 'space-between' };
/**
 * layout.align:
 *  - объект { main, cross } (предпочтительно), синонимы min/max/left/top…;
 *  - строка 'space-between' | 'start' | 'center' | 'end' — применяется к main и cross;
 *  - строка «9-сетки» Figma: 'top-left' … 'bottom-right' (вертикаль-горизонталь), маппится с учётом направления.
 */
export function normAlign(v, mode) {
    const s = (x) => (typeof x === 'string' ? (SYN[x] ?? x) : undefined);
    if (isObj(v))
        return { main: oneOf(s(v.main ?? v.primary ?? v.justify), MAIN, 'start'), cross: oneOf(s(v.cross ?? v.counter ?? v.items), CROSS, 'start') };
    if (typeof v === 'string') {
        const parts = v.split(/[-_\s]/);
        if (v !== 'space-between' && parts.length === 2) {
            const vert = SYN[parts[0]] ?? parts[0], hor = SYN[parts[1]] ?? parts[1];
            return mode === 'vertical'
                ? { main: oneOf(vert, MAIN, 'start'), cross: oneOf(hor, CROSS, 'start') }
                : { main: oneOf(hor, MAIN, 'start'), cross: oneOf(vert, CROSS, 'start') };
        }
        const one = s(v);
        return { main: oneOf(one, MAIN, 'start'), cross: oneOf(one === 'space-between' ? 'start' : one, CROSS, 'start') };
    }
    return { main: 'start', cross: 'start' };
}
export function normLayout(v) {
    if (!isObj(v))
        return structuredClone(DEFAULT_LAYOUT);
    const modeRaw = str(v.mode, 'none');
    const mode = modeRaw === 'row' || modeRaw === 'horizontal' ? 'horizontal' : modeRaw === 'column' || modeRaw === 'vertical' ? 'vertical' : 'none';
    const sz = isObj(v.sizing) ? v.sizing : {};
    const sizing = (x) => oneOf(x === 'auto' ? 'hug' : x, ['fixed', 'hug', 'fill'], 'fixed');
    const l = {
        mode, gap: num(v.gap ?? v.spacing, 0), padding: normPadding(v.padding),
        align: normAlign(v.align, mode), wrap: v.wrap === true || v.wrap === 'wrap',
        sizing: { h: sizing(sz.h ?? sz.horizontal), v: sizing(sz.v ?? sz.vertical) },
    };
    if (v.absolute === true || v.positioning === 'absolute')
        l.absolute = true;
    return l;
}
export function normTextStyle(v, fallbackColor, fallback = {}) {
    const o = isObj(v) ? v : {};
    const lh = o.lineHeight;
    const tc = str(o.textCase ?? o.textTransform, 'none');
    const dec = str(o.decoration ?? o.textDecoration, 'none');
    return {
        fontFamily: str(o.fontFamily, fallback.fontFamily ?? DEFAULT_TEXT_STYLE.fontFamily),
        fontSize: Math.max(1, num(o.fontSize, fallback.fontSize ?? DEFAULT_TEXT_STYLE.fontSize)),
        fontWeight: num(o.fontWeight === 'bold' ? 700 : o.fontWeight === 'normal' ? 400 : o.fontWeight, 400),
        italic: o.italic === true || o.fontStyle === 'italic',
        lineHeight: lh === 'auto' || lh === undefined || lh === null ? 'auto' : Math.max(0, num(lh, 0)) || 'auto',
        letterSpacing: num(o.letterSpacing, 0),
        align: oneOf(o.align ?? o.textAlign, ['left', 'center', 'right', 'justify'], fallback.align ?? 'left'),
        color: splitColor(o.color ?? fallbackColor, DEFAULT_TEXT_STYLE.color).hex,
        decoration: dec === 'strikethrough' ? 'line-through' : oneOf(dec, ['none', 'underline', 'line-through'], 'none'),
        textCase: { uppercase: 'upper', lowercase: 'lower', capitalize: 'title', upper: 'upper', lower: 'lower', title: 'title' }[tc] ?? 'none',
        verticalAlign: oneOf(SYN_VALIGN[str(o.verticalAlign ?? o.textAlignVertical, '')] ?? o.verticalAlign, ['top', 'middle', 'bottom'], 'top'),
    };
}
const SYN_VALIGN = { center: 'middle', TOP: 'top', CENTER: 'middle', BOTTOM: 'bottom', start: 'top', end: 'bottom' };
/**
 * Partial<style> для runs и атрибутов Y.Text: оставляем только явно заданные ключи (в т.ч. italic:false,
 * decoration:'none'). Канон — ключи TextStyle (как formatText в modules/realtime); Quill-ключи
 * bold/italic/underline/strike — только алиасы при чтении. verticalAlign в runs не бывает (§2.3 п.12).
 */
export function normPartialStyle(v) {
    if (!isObj(v))
        return {};
    const src = {};
    for (const [k, x] of Object.entries(v))
        if (x !== undefined && x !== null)
            src[k] = x;
    // Quill-алиасы (если канонический ключ не задан)
    if (src.fontWeight === undefined && typeof src.bold === 'boolean')
        src.fontWeight = src.bold ? 700 : 400;
    if (src.decoration === undefined && src.textDecoration === undefined) {
        if (src.underline === true)
            src.decoration = 'underline';
        else if (src.strike === true || src.strikethrough === true)
            src.decoration = 'line-through';
        else if (src.underline === false || src.strike === false)
            src.decoration = 'none';
    }
    const full = normTextStyle(src);
    const out = {};
    const map = { fontFamily: 'fontFamily', fontSize: 'fontSize', fontWeight: 'fontWeight', italic: 'italic', fontStyle: 'italic', lineHeight: 'lineHeight', letterSpacing: 'letterSpacing', align: 'align', color: 'color', decoration: 'decoration', textDecoration: 'decoration', textCase: 'textCase', textTransform: 'textCase' };
    for (const [k, key] of Object.entries(map))
        if (src[k] !== undefined)
            out[key] = full[key];
    return out;
}
export function normPoints(v) {
    if (!Array.isArray(v))
        return undefined;
    if (v.length && typeof v[0] === 'number') {
        const out = [];
        for (let i = 0; i + 1 < v.length; i += 2)
            out.push({ x: num(v[i], 0), y: num(v[i + 1], 0) });
        return out;
    }
    return v.map((p) => (Array.isArray(p) ? { x: num(p[0], 0), y: num(p[1], 0) } : isObj(p) ? { x: num(p.x, 0), y: num(p.y, 0) } : null)).filter((p) => !!p);
}
function normEnd(v) {
    if (!isObj(v))
        return undefined;
    const p = isObj(v.point) ? v.point : v;
    const e = { point: { x: num(p.x, 0), y: num(p.y, 0) } };
    if (typeof v.nodeId === 'string' && v.nodeId)
        e.nodeId = v.nodeId;
    if (v.side !== undefined)
        e.side = oneOf(v.side, ['top', 'right', 'bottom', 'left', 'auto'], 'auto');
    return e;
}
const HEADS = ['none', 'arrow', 'triangle', 'dot'];
/** Символ-заместитель встраивания (не-строковый insert Y.Text) в `text`: держит индексы как в Y.Text. */
export const EMBED_CHAR = '\uFFFC';
const sameStyle = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/**
 * Y.Text.toDelta() → { text, runs } (SCHEMA §2.2 Q1, §2.3 п.17).
 *  - атрибуты — ключи Partial<style> (как formatText в modules/realtime), через normPartialStyle;
 *    Quill-ключи (bold/underline/strike) — алиасы;
 *  - индексы — UTF-16 code units, end исключительно; не-строковый insert (embed) имеет длину 1
 *    и попадает в text как U+FFFC (при отрисовке пропускается);
 *  - соседние runs с одинаковым стилем склеиваются (как textRuns в realtime).
 */
export function deltaToRuns(delta) {
    let text = '';
    const runs = [];
    for (const op of Array.isArray(delta) ? delta : []) {
        if (!isObj(op) || op.insert === undefined || op.insert === null)
            continue;
        const piece = typeof op.insert === 'string' ? op.insert : EMBED_CHAR;
        const start = text.length;
        text += piece;
        const st = isObj(op.attributes) ? normPartialStyle(op.attributes) : {};
        if (!Object.keys(st).length)
            continue;
        const last = runs[runs.length - 1];
        if (last && last.end === start && sameStyle(last.style, st))
            last.end = text.length;
        else
            runs.push({ start, end: text.length, style: st });
    }
    return { text, runs };
}
/** Похоже на Y.Text (без зависимости от yjs): есть toDelta(). */
const isYTextLike = (v) => typeof v === 'object' && v !== null && typeof v.toDelta === 'function';
/** Сырой узел → SceneNode. */
export function normalizeNode(raw, idHint = '') {
    const r = isObj(raw) ? raw : {};
    const tRaw = str(r.type, 'rect');
    const type = NODE_TYPES.includes(tRaw) ? tRaw : NODE_TYPE_ALIASES[tRaw] ?? 'rect';
    const fillsRaw = Array.isArray(r.fills) ? r.fills : r.fill !== undefined ? [r.fill] : [];
    const fills = fillsRaw.map(normPaint).filter((p) => !!p);
    const n = {
        id: str(r.id, idHint),
        type,
        parentId: typeof r.parentId === 'string' && r.parentId ? r.parentId : null,
        index: typeof r.index === 'string' ? r.index : typeof r.index === 'number' ? String(r.index) : '',
        name: str(r.name, type),
        visible: bool(r.visible, true),
        locked: bool(r.locked, false),
        x: num(r.x, 0), y: num(r.y, 0),
        w: Math.max(0, num(r.w ?? r.width, 0)), h: Math.max(0, num(r.h ?? r.height, 0)),
        rotation: num(r.rotation, 0),
        opacity: clamp01(num(r.opacity, 1)),
        blendMode: oneOf(str(r.blendMode, 'normal').toLowerCase().replace(/_/g, '-'), BLENDS, 'normal'),
        fills,
        strokes: (Array.isArray(r.strokes) ? r.strokes : []).map(normStroke).filter((s) => !!s),
        effects: (Array.isArray(r.effects) ? r.effects : []).map(normEffect).filter((e) => !!e),
        cornerRadius: normCorner(r.cornerRadius ?? r.radius),
        constraints: {
            h: oneOf(isObj(r.constraints) ? r.constraints.h : undefined, ['left', 'right', 'left-right', 'center', 'scale'], 'left'),
            v: oneOf(isObj(r.constraints) ? r.constraints.v : undefined, ['top', 'bottom', 'top-bottom', 'center', 'scale'], 'top'),
        },
        layout: normLayout(r.layout),
        clipContent: bool(r.clipContent ?? r.clip, type === 'frame' || type === 'component' || type === 'instance'),
    };
    if (type === 'sticky') {
        if (r.w === undefined && r.width === undefined)
            n.w = STICKY_DEFAULT_SIZE;
        if (r.h === undefined && r.height === undefined)
            n.h = STICKY_DEFAULT_SIZE;
    }
    if (TEXT_NODE_TYPES.has(type)) {
        // text: строка (снимок/nodeToSnapshot) | дельта Y.Text | сам Y.Text (есть toDelta)
        const delta = Array.isArray(r.text) ? deltaToRuns(r.text) : isYTextLike(r.text) ? deltaToRuns(r.text.toDelta()) : null;
        n.text = typeof r.text === 'string' ? r.text : delta ? delta.text : '';
        const solid = fills.find((f) => f.type === 'solid');
        const isLabel = type === 'arrow' || type === 'connector';
        n.style = normTextStyle(r.style, type === 'text' ? solid?.color : LABEL_TEXT_COLOR, isLabel ? { align: 'center', fontSize: 14 } : {});
        if (delta && delta.runs.length && !Array.isArray(r.runs))
            n.runs = delta.runs;
        if (Array.isArray(r.runs)) {
            n.runs = r.runs.filter(isObj).map((x) => ({ start: Math.max(0, Math.floor(num(x.start, 0))), end: Math.max(0, Math.floor(num(x.end, 0))), style: normPartialStyle(x.style) })).filter((x) => x.end > x.start);
        }
        if (type === 'text' || type === 'sticky') {
            n.textAutoResize = oneOf(r.textAutoResize, ['width', 'height', 'fixed'], type === 'sticky' ? 'fixed' : 'width');
        }
        if (isLabel && !n.text) {
            delete n.text;
            delete n.style;
            delete n.runs;
        }
    }
    if (type === 'image') {
        n.assetId = str(r.assetId ?? r.fileId, '');
        n.fit = oneOf(r.fit ?? r.imageFit, ['fill', 'fit', 'crop', 'tile'], 'fill');
    }
    const pts = normPoints(r.points);
    if (pts)
        n.points = pts;
    if (typeof r.path === 'string')
        n.path = r.path;
    else if (typeof r.d === 'string')
        n.path = r.d;
    if (r.closed !== undefined)
        n.closed = bool(r.closed, false);
    if (r.fillRule !== undefined)
        n.fillRule = oneOf(r.fillRule, ['nonzero', 'evenodd'], 'nonzero');
    if (type === 'polygon')
        n.sides = Math.max(3, Math.round(num(r.sides ?? r.pointCount, 3)));
    if (type === 'star') {
        n.starPoints = Math.max(3, Math.round(num(r.starPoints ?? r.pointCount, 5)));
        n.innerRadius = clamp01(num(r.innerRadius ?? r.ratio, STAR_DEFAULT_INNER));
    }
    if (type === 'arrow' || type === 'connector' || type === 'line') {
        if (r.startHead !== undefined || type !== 'line')
            n.startHead = oneOf(r.startHead, HEADS, 'none');
        if (r.endHead !== undefined || type !== 'line')
            n.endHead = oneOf(r.endHead, HEADS, type === 'line' ? 'none' : 'arrow');
    }
    if (type === 'connector') {
        const f = normEnd(r.from), t = normEnd(r.to);
        if (f)
            n.from = f;
        if (t)
            n.to = t;
        n.routing = oneOf(r.routing, ['straight', 'elbow', 'curve'], 'straight');
    }
    if (type === 'mask')
        n.maskType = oneOf(r.maskType, ['alpha', 'luminance'], 'alpha');
    if (type === 'boolean')
        n.booleanOp = oneOf(r.booleanOp ?? r.op, ['union', 'subtract', 'intersect', 'exclude'], 'union');
    if (typeof r.componentRef === 'string')
        n.componentRef = r.componentRef;
    if (r.overrides !== undefined)
        n.overrides = r.overrides;
    if (isObj(r.variables))
        n.variables = Object.fromEntries(Object.entries(r.variables).filter(([, v]) => typeof v === 'string'));
    if (r.prototype !== undefined)
        n.prototype = r.prototype;
    return n;
}
/** Снимок документа (`{nodes}` или сразу `Record<id, Node>`) → SceneDoc. Повторная нормализация идемпотентна. */
export function normalizeDoc(raw) {
    const src = isObj(raw) && isObj(raw.nodes) ? raw.nodes : raw;
    const nodes = {};
    for (const [id, v] of Object.entries(src ?? {})) {
        if (!isObj(v))
            continue;
        const n = normalizeNode(v, id);
        n.id = id; // ключ карты — источник истины
        nodes[id] = n;
    }
    return { nodes };
}
/** Лексикографическое сравнение fractional index (по кодовым единицам, не localeCompare). */
export function compareIndex(a, b) {
    if (a.index < b.index)
        return -1;
    if (a.index > b.index)
        return 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}
/** Дети по порядку отрисовки (первый — нижний). parentId=null → корни. */
export function childrenOf(doc, parentId) {
    return Object.values(doc.nodes).filter((n) => n.parentId === parentId && n.id !== parentId).sort(compareIndex);
}
/** Заготовка узла с умолчаниями — для импортёров. */
export function createNode(p) {
    const base = normalizeNode({ id: p.id, type: p.type });
    return { ...base, ...p };
}
/** Поля SceneNode, которых нет в Y.Map: text — Y.Text, runs — атрибуты Y.Text (SCHEMA §2.3 «Обратная запись»). */
const NOT_IN_YMAP = new Set(['text', 'runs']);
/**
 * Обратный маппинг SceneNode → plain-поля для `Y.Map` узла (SCHEMA v1.1 §2.1/§2.3, только канонические имена:
 * `fit`, `booleanOp`, `layout.align {main, cross}` …).
 *
 * ВНИМАНИЕ: только для НОВЫХ узлов (импорт SVG/PDF, createNode). normalizeNode отбрасывает поля, которых
 * пакет не знает, поэтому `toRawNode(normalizeNode(x))` теряет неизвестные поля x — не используйте его
 * для перезаписи существующих узлов документа.
 *
 * `text` и `runs` сюда НЕ попадают: возьмите их из `toRawNodeParts` и запишите в Y.Text
 * (`applyRunsToYText` / `runsToDelta`).
 */
export function toRawNode(n) {
    return toRawNodeParts(n).fields;
}
/** Поля для Y.Map + отдельно текст и runs для Y.Text (у типов с текстом, TEXT_NODE_TYPES). */
export function toRawNodeParts(n) {
    const fields = {};
    for (const [k, v] of Object.entries(n))
        if (v !== undefined && !NOT_IN_YMAP.has(k))
            fields[k] = structuredClone(v);
    if (!TEXT_NODE_TYPES.has(n.type))
        return { fields };
    return { fields, text: { text: n.text ?? '', runs: structuredClone(n.runs ?? []) } };
}
/** Атрибуты для Y.Text.format/insert из стиля run (канонические ключи Partial<style>, без verticalAlign). */
export function runStyleToAttrs(style) {
    const out = {};
    for (const [k, v] of Object.entries(normPartialStyle(style)))
        if (v !== undefined)
            out[k] = v;
    return out;
}
/** text + runs → дельта Y.Text ([{insert, attributes?}]) для `ytext.applyDelta(...)`. Перекрытия: поздний run сильнее. */
export function runsToDelta(text, runs = []) {
    const cuts = new Set([0, text.length]);
    const rs = runs.filter((r) => r.end > r.start);
    for (const r of rs) {
        cuts.add(Math.min(Math.max(0, r.start), text.length));
        cuts.add(Math.min(Math.max(0, r.end), text.length));
    }
    const pos = [...cuts].sort((a, b) => a - b);
    const out = [];
    for (let i = 0; i + 1 < pos.length; i++) {
        const a = pos[i], b = pos[i + 1];
        if (b <= a)
            continue;
        const attrs = {};
        for (const r of rs)
            if (r.start <= a && r.end >= b)
                Object.assign(attrs, runStyleToAttrs(r.style));
        const piece = text.slice(a, b);
        const last = out[out.length - 1];
        const has = Object.keys(attrs).length > 0;
        if (last && JSON.stringify(last.attributes ?? {}) === JSON.stringify(has ? attrs : {}))
            last.insert += piece;
        else
            out.push(has ? { insert: piece, attributes: attrs } : { insert: piece });
    }
    return out;
}
/**
 * Записать text + runs в (пустой или очищаемый вызывающим) Y.Text: insert всего текста, затем
 * format по каждому run с ключами Partial<style> — совместимо с formatText(doc, id, start, end, style)
 * из modules/realtime. Вызывайте внутри doc.transact(). `at` — позиция вставки (по умолчанию конец).
 * Граница run внутри суррогатной пары (эмодзи) расширяется до целого символа.
 */
export function applyRunsToYText(t, text, runs = [], at = t.length) {
    if (!text)
        return;
    t.insert(at, text);
    // границы внутри суррогатной пары сдвигаем наружу: Y.Text иначе разрежет эмодзи на U+FFFD
    const low = (i) => i > 0 && i < text.length && /[\uDC00-\uDFFF]/.test(text[i]) && /[\uD800-\uDBFF]/.test(text[i - 1]);
    for (const r of runs) {
        let start = Math.max(0, Math.min(r.start, text.length)), end = Math.max(start, Math.min(r.end, text.length));
        if (low(start))
            start -= 1;
        if (low(end))
            end += 1;
        const attrs = runStyleToAttrs(r.style);
        if (end > start && Object.keys(attrs).length)
            t.format(at + start, end - start, attrs);
    }
}
/**
 * i-й валидный ключ fractional-indexing по порядку: 'a0', 'a1', … 'a9', 'aA' … (генерация 0..i — O(i)).
 * Для набора соседей лучше indexKeys(n) — один вызов generateNKeysBetween.
 */
export function indexAt(i) {
    return generateNKeysBetween(null, null, Math.max(0, Math.floor(i)) + 1)[Math.max(0, Math.floor(i))];
}
/** n валидных возрастающих ключей между after и before (null — край). */
export function indexKeys(n, after = null, before = null) {
    return n > 0 ? generateNKeysBetween(after, before, n) : [];
}
//# sourceMappingURL=adapter.js.map