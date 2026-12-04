/**
 * Импорт SVG → узлы «Холста». Сначала sanitizeSvg, затем разбор дерева:
 * rect/circle/ellipse/line/polyline/polygon/path/text/g/image/use/svg → узлы,
 * transform-матрицы применяются (path — пересчёт d), fill/stroke/opacity/градиенты маппятся.
 * Иконки становятся редактируемыми vector-узлами (path в координатах узла).
 */
import { createNode, indexKeys, DEFAULT_TEXT_STYLE } from '../adapter.js';
import { fromBase64 } from '../util/base64.js';
import { parseColor, toHex } from '../util/color.js';
import { IDENTITY, apply, decompose, det, multiply, parseTransform, scale, translate } from '../util/matrix.js';
import { parsePath, segsBBox, serializePath, transformSegs } from '../util/path.js';
import { sanitizeSvg } from './sanitize.js';
import { ellipsePath, pointsPath, roundedRectPath } from '../geometry.js';
const INITIAL = {
    fill: '#000000', fillOpacity: 1, fillRule: 'nonzero', stroke: 'none', strokeOpacity: 1, strokeWidth: 1,
    color: '#000000', fontFamily: DEFAULT_TEXT_STYLE.fontFamily, fontSize: 16, fontWeight: 400, italic: false,
    textAnchor: 'start', letterSpacing: 0, decoration: 'none', visibility: true,
};
const BLENDS = new Set(['multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity']);
function len(v, ref = 0) {
    if (v === undefined)
        return undefined;
    const m = /^\s*([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)\s*(px|pt|%|em|mm|cm|in)?\s*$/i.exec(v);
    if (!m)
        return undefined;
    const n = Number(m[1]);
    switch ((m[2] ?? '').toLowerCase()) {
        case '%': return (n / 100) * ref;
        case 'pt': return (n * 4) / 3;
        case 'em': return n * 16;
        case 'mm': return (n * 96) / 25.4;
        case 'cm': return (n * 96) / 2.54;
        case 'in': return n * 96;
        default: return n;
    }
}
const nums = (v) => (v ?? '').split(/[\s,]+/).filter(Boolean).map(Number).filter(Number.isFinite);
function styleMap(el) {
    const out = { ...el.attrs };
    if (el.attrs.style)
        for (const d of el.attrs.style.split(';')) {
            const i = d.indexOf(':');
            if (i > 0)
                out[d.slice(0, i).trim()] = d.slice(i + 1).trim();
        }
    return out;
}
function inherit(parent, el) {
    const a = styleMap(el);
    const st = { ...parent };
    if (a.color && parseColor(a.color))
        st.color = a.color;
    if (a.fill !== undefined)
        st.fill = a.fill.trim();
    if (a['fill-opacity'] !== undefined)
        st.fillOpacity = clamp(Number(a['fill-opacity']));
    if (a['fill-rule'] !== undefined)
        st.fillRule = a['fill-rule'] === 'evenodd' ? 'evenodd' : 'nonzero';
    if (a.stroke !== undefined)
        st.stroke = a.stroke.trim();
    if (a['stroke-opacity'] !== undefined)
        st.strokeOpacity = clamp(Number(a['stroke-opacity']));
    if (a['stroke-width'] !== undefined)
        st.strokeWidth = len(a['stroke-width']) ?? st.strokeWidth;
    if (a['stroke-linecap'])
        st.cap = ['butt', 'round', 'square'].find((c) => c === a['stroke-linecap']);
    if (a['stroke-linejoin'])
        st.join = ['miter', 'round', 'bevel'].find((c) => c === a['stroke-linejoin']);
    if (a['stroke-dasharray'] !== undefined)
        st.dash = a['stroke-dasharray'] === 'none' ? undefined : nums(a['stroke-dasharray']);
    if (a['font-family'])
        st.fontFamily = a['font-family'].split(',')[0].trim().replace(/^['"]|['"]$/g, '');
    if (a['font-size'])
        st.fontSize = len(a['font-size'], parent.fontSize) ?? st.fontSize;
    if (a['font-weight'])
        st.fontWeight = a['font-weight'] === 'bold' ? 700 : a['font-weight'] === 'normal' ? 400 : Number(a['font-weight']) || st.fontWeight;
    if (a['font-style'])
        st.italic = a['font-style'] === 'italic' || a['font-style'] === 'oblique';
    if (a['text-anchor'])
        st.textAnchor = a['text-anchor'] === 'middle' ? 'middle' : a['text-anchor'] === 'end' ? 'end' : 'start';
    if (a['letter-spacing'])
        st.letterSpacing = len(a['letter-spacing']) ?? 0;
    if (a['text-decoration'])
        st.decoration = a['text-decoration'].includes('underline') ? 'underline' : a['text-decoration'].includes('line-through') ? 'line-through' : 'none';
    if (a.visibility)
        st.visibility = a.visibility !== 'hidden' && a.visibility !== 'collapse';
    const opacity = a.opacity !== undefined ? clamp(Number(a.opacity)) : 1;
    const bm = (a['mix-blend-mode'] ?? 'normal');
    return { st, opacity, blend: BLENDS.has(bm) ? bm : 'normal', display: a.display !== 'none' };
}
const clamp = (v) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1);
export function importSvg(input, o = {}) {
    const { tree, svg: sanitizedSvg, removed } = sanitizeSvg(input, o);
    const warnings = removed.map((r) => `удалено: ${r}`);
    let counter = 0;
    const stamp = Date.now().toString(36);
    const genId = o.idGenerator ?? (() => `svg_${stamp}_${(++counter).toString(36)}`);
    const maxNodes = o.maxNodes ?? 5000;
    let made = 0;
    const assets = [];
    const byId = new Map();
    const index = (el) => { if (el.attrs.id && !byId.has(el.attrs.id))
        byId.set(el.attrs.id, el); el.children.forEach((c) => typeof c !== 'string' && index(c)); };
    index(tree);
    const warnOnce = new Set();
    const warn = (w) => { if (!warnOnce.has(w)) {
        warnOnce.add(w);
        warnings.push(w);
    } };
    // ---- размеры корня ----
    const vb = nums(tree.attrs.viewBox);
    const hasVb = vb.length === 4 && vb[2] > 0 && vb[3] > 0;
    const W = len(tree.attrs.width, hasVb ? vb[2] : 300) ?? (hasVb ? vb[2] : 300);
    const H = len(tree.attrs.height, hasVb ? vb[3] : 150) ?? (hasVb ? vb[3] : 150);
    const rootMatrix = hasVb ? viewBoxMatrix(vb, W, H, tree.attrs.preserveAspectRatio) : [...IDENTITY];
    const title = tree.children.find((c) => typeof c !== 'string' && c.name === 'title');
    const titleText = title ? title.children.filter((c) => typeof c === 'string').join('').trim() : '';
    const rootId = genId();
    const root = {
        node: createNode({ id: rootId, type: o.rootType ?? 'frame', name: titleText || o.name || 'SVG', parentId: o.parentId ?? null, x: o.x ?? 0, y: o.y ?? 0, w: W, h: H, clipContent: (o.rootType ?? 'frame') === 'frame' }),
        absX: 0, absY: 0, children: [],
    };
    // ---- paints ----
    const gradientAttr = (el, name, depth = 0) => {
        if (el.attrs[name] !== undefined)
            return el.attrs[name];
        const ref = el.attrs.href?.slice(1);
        const r = ref ? byId.get(ref) : undefined;
        return r && depth < 8 ? gradientAttr(r, name, depth + 1) : undefined;
    };
    const gradientStops = (el, depth = 0) => {
        const s = el.children.filter((c) => typeof c !== 'string' && c.name === 'stop');
        if (s.length || depth >= 8)
            return s;
        const ref = el.attrs.href?.slice(1);
        const r = ref ? byId.get(ref) : undefined;
        return r ? gradientStops(r, depth + 1) : [];
    };
    /**
     * center/radius радиального градиента в долях box узла (SCHEMA v1.1 §2.3 п.2) — только простой случай:
     * gradientUnits=objectBoundingBox (по умолчанию) и без gradientTransform; cx/cy/r/fx/fy по умолчанию 50%
     * (fx/fy = cx/cy). Оси box элемента после ctm должны остаться параллельны осям узла. Иначе — null.
     */
    const radialGeometry = (g, localBox, ctm, nodeBox, nodeRot) => {
        if ((gradientAttr(g, 'gradientUnits') ?? 'objectBoundingBox') === 'userSpaceOnUse')
            return null;
        const gt = gradientAttr(g, 'gradientTransform');
        if (gt !== undefined && gt.trim() !== '')
            return null;
        if (!(nodeBox.w > 0) || !(nodeBox.h > 0) || !(localBox.w > 0) || !(localBox.h > 0))
            return null;
        const frac = (name, d) => {
            const v = gradientAttr(g, name);
            if (v === undefined || v.trim() === '')
                return d;
            const t = v.trim();
            const n = t.endsWith('%') ? parseFloat(t) / 100 : Number(t);
            return Number.isFinite(n) ? n : null;
        };
        const cx = frac('cx', 0.5), cy = frac('cy', 0.5), r = frac('r', 0.5);
        if (cx === null || cy === null || r === null || r < 0)
            return null;
        const fx = frac('fx', cx), fy = frac('fy', cy);
        // box элемента (доли) → корень SVG → система узла (с учётом его поворота)
        const toNode = (q) => {
            const ccx = nodeBox.x + nodeBox.w / 2, ccy = nodeBox.y + nodeBox.h / 2;
            const a = (-nodeRot * Math.PI) / 180, dx = q.x - ccx, dy = q.y - ccy;
            return { x: dx * Math.cos(a) - dy * Math.sin(a) + nodeBox.w / 2, y: dx * Math.sin(a) + dy * Math.cos(a) + nodeBox.h / 2 };
        };
        const at = (u, v) => toNode(apply(ctm, localBox.x + u * localBox.w, localBox.y + v * localBox.h));
        const c = at(cx, cy), ex = at(cx + r, cy), ey = at(cx, cy + r);
        const vx = { x: ex.x - c.x, y: ex.y - c.y }, vy = { x: ey.x - c.x, y: ey.y - c.y };
        const eps = 1e-6 * Math.max(nodeBox.w, nodeBox.h, 1);
        if (Math.abs(vx.y) > eps || Math.abs(vy.x) > eps)
            return null; // эллипс повёрнут относительно узла
        const q = (v) => Math.round(v * 1e4) / 1e4;
        return {
            center: { x: q(c.x / nodeBox.w), y: q(c.y / nodeBox.h) },
            radius: { x: q(Math.abs(vx.x) / nodeBox.w), y: q(Math.abs(vy.y) / nodeBox.h) },
            focal: fx === null || fy === null || Math.abs(fx - cx) > 1e-6 || Math.abs(fy - cy) > 1e-6,
        };
    };
    /** localBox — рамка геометрии в системе элемента, ctm — в систему корня SVG, nodeBox — рамка итогового узла (в системе корня). */
    const paintFrom = (value, opacity, st, localBox, ctm, nodeBox, nodeRot) => {
        if (!value || value === 'none')
            return null;
        if (value === 'currentColor')
            value = st.color;
        const url = /^url\(\s*['"]?#([^'")]+)['"]?\s*\)/.exec(value);
        if (url) {
            const g = byId.get(url[1]);
            if (!g || (g.name !== 'linearGradient' && g.name !== 'radialGradient')) {
                const fb = value.replace(/^url\([^)]*\)\s*/, '');
                if (fb && parseColor(fb))
                    return solid(fb, opacity);
                warn(`неподдерживаемая заливка ${value}`);
                return null;
            }
            const stops = gradientStops(g).map((s) => {
                const a = styleMap(s);
                const off = a.offset?.trim().endsWith('%') ? parseFloat(a.offset) / 100 : Number(a.offset ?? 0);
                const c = parseColor(a['stop-color'] === 'currentColor' ? st.color : a['stop-color'] ?? '#000000') ?? { r: 0, g: 0, b: 0, a: 1 };
                const so = clamp(Number(a['stop-opacity'] ?? 1)) * c.a;
                const stop = { offset: clamp(off), color: toHex(c) };
                if (so < 1)
                    stop.opacity = so;
                return stop;
            });
            if (g.name === 'radialGradient') {
                const p = { type: 'radial', stops };
                if (opacity < 1)
                    p.opacity = opacity;
                const geo = radialGeometry(g, localBox, ctm, nodeBox, nodeRot);
                if (geo) {
                    const def = (v) => Math.abs(v - 0.5) < 1e-6;
                    if (!def(geo.center.x) || !def(geo.center.y))
                        p.center = geo.center;
                    if (!def(geo.radius.x) || !def(geo.radius.y))
                        p.radius = geo.radius;
                    if (geo.focal)
                        warn('radialGradient: фокус fx/fy не переносится (градиент центрирован по cx/cy)');
                }
                else {
                    warn('radialGradient с userSpaceOnUse/gradientTransform/поворотом: центр и радиус не переносятся — эллипс по рамке узла');
                }
                return p;
            }
            const obb = (gradientAttr(g, 'gradientUnits') ?? 'objectBoundingBox') !== 'userSpaceOnUse';
            const gx = (n, d, ref) => {
                const v = gradientAttr(g, n);
                if (v === undefined)
                    return d;
                return v.trim().endsWith('%') ? parseFloat(v) / 100 * (obb ? 1 : ref) : Number(v);
            };
            let p1 = { x: gx('x1', 0, W), y: gx('y1', 0, H) }, p2 = { x: gx('x2', obb ? 1 : W, W), y: gx('y2', 0, H) };
            const gt = parseTransform(gradientAttr(g, 'gradientTransform'));
            let m = multiply(ctm, gt);
            if (obb)
                m = multiply(m, [localBox.w || 1, 0, 0, localBox.h || 1, localBox.x, localBox.y]);
            p1 = apply(m, p1.x, p1.y);
            p2 = apply(m, p2.x, p2.y);
            // в систему узла (с учётом его поворота)
            const toNode = (q) => {
                const cx = nodeBox.x + nodeBox.w / 2, cy = nodeBox.y + nodeBox.h / 2;
                const r = (-nodeRot * Math.PI) / 180, dx = q.x - cx, dy = q.y - cy;
                return { x: dx * Math.cos(r) - dy * Math.sin(r) + nodeBox.w / 2, y: dx * Math.sin(r) + dy * Math.cos(r) + nodeBox.h / 2 };
            };
            p1 = toNode(p1);
            p2 = toNode(p2);
            const dx = p2.x - p1.x, dy = p2.y - p1.y;
            const angle = dx === 0 && dy === 0 ? 180 : ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
            const th = (angle * Math.PI) / 180, ux = Math.sin(th), uy = -Math.cos(th);
            const L = (Math.abs(nodeBox.w * ux) + Math.abs(nodeBox.h * uy)) / 2 || 1;
            const sx = nodeBox.w / 2 - ux * L, sy = nodeBox.h / 2 - uy * L;
            const remapped = stops.map((s) => {
                const px = p1.x + dx * s.offset, py = p1.y + dy * s.offset;
                return { ...s, offset: Math.round(clamp(((px - sx) * ux + (py - sy) * uy) / (2 * L)) * 1e4) / 1e4 };
            });
            const p = { type: 'linear', stops: remapped, angle: Math.round(angle * 1000) / 1000 };
            if (opacity < 1)
                p.opacity = opacity;
            return p;
        }
        return solid(value, opacity);
    };
    const solid = (value, opacity) => {
        const c = parseColor(value);
        if (!c) {
            warn(`неизвестный цвет «${value}»`);
            return null;
        }
        const p = { type: 'solid', color: toHex(c) };
        const op = opacity * c.a;
        if (op < 1)
            p.opacity = Math.round(op * 1000) / 1000;
        return p;
    };
    const strokeFrom = (st, ctm, closed) => {
        if (!st.stroke || st.stroke === 'none' || st.strokeWidth <= 0)
            return [];
        const val = st.stroke === 'currentColor' ? st.color : st.stroke;
        let c = parseColor(val);
        if (!c && val.startsWith('url(')) {
            const g = byId.get(/#([^'")]+)/.exec(val)?.[1] ?? '');
            const first = g ? gradientStops(g)[0] : undefined;
            c = parseColor(first ? styleMap(first)['stop-color'] : undefined);
            warn('градиентная обводка заменена сплошным цветом');
        }
        if (!c)
            return [];
        const k = Math.sqrt(Math.abs(det(ctm)));
        const s = { color: toHex(c), width: Math.round(st.strokeWidth * k * 1000) / 1000, align: 'center' };
        const op = st.strokeOpacity * c.a;
        if (op < 1)
            s.opacity = op;
        if (st.dash?.length)
            s.dash = st.dash.map((d) => d * k);
        if (st.cap)
            s.cap = st.cap;
        if (st.join)
            s.join = st.join;
        void closed;
        return [s];
    };
    const push = (parent, d) => {
        if (made >= maxNodes) {
            warn(`достигнут лимит узлов ${maxNodes}`);
            return false;
        }
        made++;
        d.node.parentId = parent.node.id;
        parent.children.push(d);
        return true;
    };
    /** Поворот+масштаб без перекоса → можно сохранить примитив (rect/ellipse/image/text) с rotation. */
    const placeBox = (ctm, b) => {
        const [a, bb, c, d] = ctm;
        if (Math.abs(a * c + bb * d) > 1e-6 * (Math.abs(a) + Math.abs(d) + 1))
            return null; // перекос
        const dc = decompose(ctm);
        if (dc.sy <= 0 || dc.sx <= 0)
            return null; // отражение
        const center = apply(ctm, b.x + b.w / 2, b.y + b.h / 2);
        const w = b.w * dc.sx, h = b.h * dc.sy;
        let rotation = Math.round(dc.rotation * 1e4) / 1e4;
        if (Math.abs(rotation) < 1e-6)
            rotation = 0;
        return { x: center.x - w / 2, y: center.y - h / 2, w, h, rotation };
    };
    const vectorFrom = (el, d, st, ctm, base, closedHint) => {
        const local = parsePath(d);
        if (!local.length)
            return null;
        const lb = segsBBox(local) ?? { x: 0, y: 0, w: 0, h: 0 };
        const abs = transformSegs(local, ctm);
        const bb = segsBBox(abs) ?? { x: 0, y: 0, w: 0, h: 0 };
        const rel = transformSegs(abs, translate(-bb.x, -bb.y));
        const closed = closedHint ?? local.some((s) => s.c === 'Z');
        const fills = closed || st.fill !== 'none' ? [paintFrom(st.fill, st.fillOpacity, st, lb, ctm, bb, 0)].filter((p) => !!p) : [];
        const node = createNode({
            ...base, id: genId(), type: 'vector', name: base.name ?? el.attrs.id ?? el.name,
            x: bb.x, y: bb.y, w: bb.w, h: bb.h, path: serializePath(rel), fills, strokes: strokeFrom(st, ctm, closed),
            ...(st.fillRule === 'evenodd' ? { fillRule: 'evenodd' } : {}),
        });
        return { node, absX: bb.x, absY: bb.y, children: [] };
    };
    const shape = (el, st, ctm, base) => {
        const A = el.attrs;
        switch (el.name) {
            case 'rect': {
                const x = len(A.x, W) ?? 0, y = len(A.y, H) ?? 0, w = len(A.width, W) ?? 0, h = len(A.height, H) ?? 0;
                if (w <= 0 || h <= 0)
                    return null;
                let rx = len(A.rx, W), ry = len(A.ry, H);
                if (rx === undefined)
                    rx = ry ?? 0;
                if (ry === undefined)
                    ry = rx;
                rx = Math.min(rx, w / 2);
                ry = Math.min(ry, h / 2);
                const pb = placeBox(ctm, { x, y, w, h });
                const dc = decompose(ctm);
                if (pb && Math.abs(rx * dc.sx - ry * dc.sy) < 0.01) {
                    const r = rx * dc.sx;
                    const lb = { x, y, w, h };
                    const node = createNode({ ...base, id: genId(), type: 'rect', name: base.name ?? A.id ?? 'rect', ...pb, cornerRadius: [r, r, r, r],
                        fills: [paintFrom(st.fill, st.fillOpacity, st, lb, ctm, pb, pb.rotation)].filter((p) => !!p), strokes: strokeFrom(st, ctm, true) });
                    return { node, absX: pb.x, absY: pb.y, children: [] };
                }
                const d = rx || ry ? `M${x + rx} ${y}H${x + w - rx}A${rx} ${ry} 0 0 1 ${x + w} ${y + ry}V${y + h - ry}A${rx} ${ry} 0 0 1 ${x + w - rx} ${y + h}H${x + rx}A${rx} ${ry} 0 0 1 ${x} ${y + h - ry}V${y + ry}A${rx} ${ry} 0 0 1 ${x + rx} ${y}Z` : roundedRectPath(x, y, w, h, [0, 0, 0, 0]);
                return vectorFrom(el, d, st, ctm, base, true);
            }
            case 'circle':
            case 'ellipse': {
                const cx = len(A.cx, W) ?? 0, cy = len(A.cy, H) ?? 0;
                const rx = el.name === 'circle' ? len(A.r, Math.hypot(W, H) / Math.SQRT2) ?? 0 : len(A.rx, W) ?? len(A.ry, H) ?? 0;
                const ry = el.name === 'circle' ? rx : len(A.ry, H) ?? rx;
                if (rx <= 0 || ry <= 0)
                    return null;
                const lb = { x: cx - rx, y: cy - ry, w: rx * 2, h: ry * 2 };
                const pb = placeBox(ctm, lb);
                if (pb) {
                    const node = createNode({ ...base, id: genId(), type: 'ellipse', name: base.name ?? A.id ?? el.name, ...pb,
                        fills: [paintFrom(st.fill, st.fillOpacity, st, lb, ctm, pb, pb.rotation)].filter((p) => !!p), strokes: strokeFrom(st, ctm, true) });
                    return { node, absX: pb.x, absY: pb.y, children: [] };
                }
                return vectorFrom(el, ellipsePath(lb.x, lb.y, lb.w, lb.h), st, ctm, base, true);
            }
            case 'line': {
                const p1 = apply(ctm, len(A.x1, W) ?? 0, len(A.y1, H) ?? 0), p2 = apply(ctm, len(A.x2, W) ?? 0, len(A.y2, H) ?? 0);
                const x = Math.min(p1.x, p2.x), y = Math.min(p1.y, p2.y);
                const node = createNode({ ...base, id: genId(), type: 'line', name: base.name ?? A.id ?? 'line', x, y, w: Math.abs(p2.x - p1.x), h: Math.abs(p2.y - p1.y),
                    points: [{ x: p1.x - x, y: p1.y - y }, { x: p2.x - x, y: p2.y - y }], strokes: strokeFrom(st, ctm, false) });
                return node.strokes.length ? { node, absX: x, absY: y, children: [] } : null;
            }
            case 'polyline':
            case 'polygon': {
                const v = nums(A.points);
                const pts = [];
                for (let i = 0; i + 1 < v.length; i += 2)
                    pts.push({ x: v[i], y: v[i + 1] });
                if (pts.length < 2)
                    return null;
                return vectorFrom(el, pointsPath(pts, el.name === 'polygon'), st, ctm, base, el.name === 'polygon');
            }
            case 'path': return A.d ? vectorFrom(el, A.d, st, ctm, base) : null;
        }
        return null;
    };
    const textNode = (el, st, ctm, base) => {
        const lines = [''];
        let styleNode = st;
        const collect = (e, s, _first) => {
            e.children.forEach((c) => {
                if (typeof c === 'string') {
                    lines[lines.length - 1] += c.replace(/[\r\n\t]+/g, e.attrs['xml:space'] === 'preserve' ? ' ' : ' ');
                    return;
                }
                if (c.name !== 'tspan')
                    return;
                const cs = inherit(s, c).st;
                if ((c.attrs.x !== undefined || c.attrs.dy !== undefined || c.attrs.y !== undefined) && lines[lines.length - 1].trim().length)
                    lines.push('');
                if (lines.length === 1 && !lines[0])
                    styleNode = cs;
                collect(c, cs, false);
            });
        };
        collect(el, st, true);
        const text = lines.map((l) => (el.attrs['xml:space'] === 'preserve' ? l : l.replace(/\s+/g, ' ').trim())).join('\n');
        if (!text.trim())
            return null;
        const fs = styleNode.fontSize;
        const lh = fs * 1.2;
        const x0 = nums(el.attrs.x)[0] ?? nums(firstTspan(el)?.attrs.x)[0] ?? 0;
        const y0 = nums(el.attrs.y)[0] ?? nums(firstTspan(el)?.attrs.y)[0] ?? 0;
        const longest = Math.max(...text.split('\n').map((l) => [...l].length));
        const wLocal = longest * fs * 0.6 + longest * styleNode.letterSpacing;
        const hLocal = lh * lines.length;
        const anchor = styleNode.textAnchor;
        const left = anchor === 'middle' ? x0 - wLocal / 2 : anchor === 'end' ? x0 - wLocal : x0;
        const top = y0 - (lh / 2 + fs * 0.35);
        let pb = placeBox(ctm, { x: left, y: top, w: wLocal, h: hLocal });
        const dc = decompose(ctm);
        if (!pb) {
            warn('текст с перекосом/отражением импортирован без трансформации');
            const p = apply(ctm, left, top);
            pb = { x: p.x, y: p.y, w: wLocal * dc.sx, h: hLocal * Math.abs(dc.sy), rotation: 0 };
        }
        const k = Math.sqrt(Math.abs(det(ctm))) || 1;
        const fillC = parseColor(styleNode.fill === 'currentColor' ? styleNode.color : styleNode.fill);
        const style = {
            ...DEFAULT_TEXT_STYLE, fontFamily: styleNode.fontFamily, fontSize: Math.round(fs * k * 1000) / 1000, fontWeight: styleNode.fontWeight,
            italic: styleNode.italic, lineHeight: 'auto', letterSpacing: styleNode.letterSpacing * k,
            align: anchor === 'middle' ? 'center' : anchor === 'end' ? 'right' : 'left', color: fillC ? toHex(fillC) : '#000000',
            decoration: styleNode.decoration,
        };
        const node = createNode({ ...base, id: genId(), type: 'text', name: base.name ?? text.slice(0, 40), ...pb, text, style, textAutoResize: 'width' });
        if (fillC && fillC.a * styleNode.fillOpacity < 1)
            node.opacity *= fillC.a * styleNode.fillOpacity;
        return { node, absX: pb.x, absY: pb.y, children: [] };
    };
    const imageNode = (el, ctm, base) => {
        const href = el.attrs.href ?? '';
        const m = /^data:(image\/(?:png|jpeg|jpg|webp));base64,(.*)$/is.exec(href);
        if (!m)
            return null;
        const x = len(el.attrs.x, W) ?? 0, y = len(el.attrs.y, H) ?? 0, w = len(el.attrs.width, W) ?? 0, h = len(el.attrs.height, H) ?? 0;
        if (w <= 0 || h <= 0)
            return null;
        const bytes = fromBase64(m[2]);
        const mime = m[1].toLowerCase().replace('jpg', 'jpeg');
        const assetId = `asset_${genId()}`;
        const dim = imageSize(bytes, mime) ?? { width: Math.round(w), height: Math.round(h) };
        assets.push({ assetId, mime, bytes, ...dim });
        let pb = placeBox(ctm, { x, y, w, h });
        if (!pb) {
            warn('картинка с перекосом импортирована без перекоса');
            const p = apply(ctm, x, y);
            pb = { x: p.x, y: p.y, w, h, rotation: 0 };
        }
        const par = el.attrs.preserveAspectRatio ?? 'xMidYMid meet';
        const node = createNode({ ...base, id: genId(), type: 'image', name: base.name ?? 'image', ...pb, assetId, fit: par.includes('slice') ? 'fill' : par === 'none' ? 'fill' : 'fit' });
        return { node, absX: pb.x, absY: pb.y, children: [] };
    };
    const walk = (el, parentIn, st0, ctm0, depth) => {
        let parent = parentIn;
        if (depth > 64)
            return;
        for (const c of el.children) {
            if (typeof c === 'string')
                continue;
            if (['defs', 'title', 'desc', 'metadata', 'symbol', 'linearGradient', 'radialGradient', 'clipPath', 'mask', 'pattern', 'filter', 'stop'].includes(c.name)) {
                if (c.name === 'filter')
                    warn('SVG-фильтры не импортируются (тени/размытие)');
                if (c.name === 'mask' || c.name === 'clipPath')
                    warn('clipPath/mask не импортируются — содержимое без обрезки');
                continue;
            }
            if (c.attrs.mask)
                warn('SVG <mask> не импортируется — содержимое без маски');
            if (c.attrs.filter)
                warn('SVG-фильтры не импортируются (тени/размытие)');
            const { st, opacity, blend, display } = inherit(st0, c);
            if (!display)
                continue;
            let ctm = multiply(ctm0, parseTransform(c.attrs.transform));
            // clip-path → узел mask (первый ребёнок — форма обрезки), как «Use as mask» в Figma
            let parentFor = parent;
            const clipRef = /url\(\s*['"]?#([^'")]+)/.exec(styleMap(c)['clip-path'] ?? '');
            if (clipRef) {
                const m = clipMask(byId.get(clipRef[1]), ctm);
                if (m) {
                    if (!push(parent, m))
                        return;
                    parentFor = m;
                }
                else
                    warn('clipPath не распознан — содержимое без обрезки');
            }
            const parentSaved = parent;
            parent = parentFor;
            try {
                const base = { visible: st.visibility, opacity, blendMode: blend };
                if (c.name === 'g' || c.name === 'svg' || c.name === 'use') {
                    let target = c;
                    if (c.name === 'svg') {
                        const x = len(c.attrs.x, W) ?? 0, y = len(c.attrs.y, H) ?? 0;
                        const v = nums(c.attrs.viewBox);
                        const w = len(c.attrs.width, W) ?? (v[2] ?? W), h = len(c.attrs.height, H) ?? (v[3] ?? H);
                        ctm = multiply(ctm, translate(x, y));
                        if (v.length === 4)
                            ctm = multiply(ctm, viewBoxMatrix(v, w, h, c.attrs.preserveAspectRatio));
                    }
                    else if (c.name === 'use') {
                        const ref = c.attrs.href?.slice(1);
                        const r = ref ? byId.get(ref) : undefined;
                        if (!r || depth > 8) {
                            warn('ссылка <use> не найдена или слишком глубокая');
                            continue;
                        }
                        ctm = multiply(ctm, translate(len(c.attrs.x, W) ?? 0, len(c.attrs.y, H) ?? 0));
                        if (r.name === 'symbol') {
                            const v = nums(r.attrs.viewBox);
                            const w = len(c.attrs.width, W) ?? len(r.attrs.width, W) ?? (v[2] ?? 0), h = len(c.attrs.height, H) ?? len(r.attrs.height, H) ?? (v[3] ?? 0);
                            if (v.length === 4 && w && h)
                                ctm = multiply(ctm, viewBoxMatrix(v, w, h, r.attrs.preserveAspectRatio));
                            target = r;
                        }
                        else
                            target = { name: 'g', attrs: {}, children: [r] };
                    }
                    const g = { node: createNode({ ...base, id: genId(), type: 'group', name: c.attrs.id ?? (c.name === 'g' ? 'group' : c.name) }), absX: 0, absY: 0, children: [] };
                    if (!push(parent, g))
                        continue;
                    walk(target, g, st, ctm, depth + 1);
                    if (!g.children.length) {
                        parent.children.pop();
                        made--;
                        continue;
                    }
                    // схлопнуть группу из одного ребёнка без собственных свойств
                    if (g.children.length === 1 && opacity === 1 && blend === 'normal' && !c.attrs.id) {
                        parent.children.pop();
                        const only = g.children[0];
                        only.node.parentId = parent.node.id;
                        parent.children.push(only);
                        made--;
                    }
                    continue;
                }
                let d = null;
                if (c.name === 'text')
                    d = textNode(c, st, ctm, base);
                else if (c.name === 'image')
                    d = imageNode(c, ctm, base);
                else
                    d = shape(c, st, ctm, base);
                if (d)
                    push(parent, d);
            }
            finally {
                if (parent !== parentSaved && parent.children.length <= 1) {
                    // в маске нет содержимого — убрать
                    parentSaved.children.splice(parentSaved.children.indexOf(parent), 1);
                    made -= parent.children.length + 1;
                }
                parent = parentSaved;
            }
        }
    };
    /** <clipPath> → Draft mask с векторной формой обрезки (clipPathUnits=userSpaceOnUse). */
    const clipMask = (cp, ctm) => {
        if (!cp || cp.name !== 'clipPath')
            return null;
        if (cp.attrs.clipPathUnits === 'objectBoundingBox') {
            warn('clipPathUnits=objectBoundingBox не поддерживается');
            return null;
        }
        const m = multiply(ctm, parseTransform(cp.attrs.transform));
        const ds = [];
        const geom = (el, mm, depth) => {
            if (depth > 8)
                return;
            const em = multiply(mm, parseTransform(el.attrs.transform));
            const drafted = el.name === 'use' ? null : shapeD(el);
            if (drafted)
                ds.push(serializePath(transformSegs(parsePath(drafted), em)));
            if (el.name === 'use') {
                const r = byId.get(el.attrs.href?.slice(1) ?? '');
                if (r)
                    geom(r, multiply(em, translate(len(el.attrs.x) ?? 0, len(el.attrs.y) ?? 0)), depth + 1);
            }
            if (el.name === 'g')
                el.children.forEach((k) => typeof k !== 'string' && geom(k, em, depth + 1));
        };
        cp.children.forEach((k) => typeof k !== 'string' && geom(k, m, 0));
        if (!ds.length)
            return null;
        const vec = vectorFrom(cp, ds.join(''), { ...INITIAL, fill: '#000000', stroke: 'none' }, [...IDENTITY], { name: 'clip' }, true);
        if (!vec)
            return null;
        const mask = { node: createNode({ id: genId(), type: 'mask', name: cp.attrs.id ?? 'mask' }), absX: 0, absY: 0, children: [] };
        made++;
        vec.node.parentId = mask.node.id;
        mask.children.push(vec);
        return mask;
    };
    /** Геометрия простой фигуры как d в её собственных координатах. */
    const shapeD = (el) => {
        const A = el.attrs;
        switch (el.name) {
            case 'rect': {
                const x = len(A.x, W) ?? 0, y = len(A.y, H) ?? 0, w = len(A.width, W) ?? 0, h = len(A.height, H) ?? 0;
                if (w <= 0 || h <= 0)
                    return null;
                const r = Math.min(len(A.rx, W) ?? len(A.ry, H) ?? 0, w / 2, h / 2);
                return roundedRectPath(x, y, w, h, [r, r, r, r]);
            }
            case 'circle': {
                const r = len(A.r) ?? 0;
                return r > 0 ? ellipsePath((len(A.cx) ?? 0) - r, (len(A.cy) ?? 0) - r, r * 2, r * 2) : null;
            }
            case 'ellipse': {
                const rx = len(A.rx) ?? 0, ry = len(A.ry) ?? 0;
                return rx > 0 && ry > 0 ? ellipsePath((len(A.cx) ?? 0) - rx, (len(A.cy) ?? 0) - ry, rx * 2, ry * 2) : null;
            }
            case 'polygon': {
                const v = nums(A.points);
                const pts = [];
                for (let i = 0; i + 1 < v.length; i += 2)
                    pts.push({ x: v[i], y: v[i + 1] });
                return pts.length > 2 ? pointsPath(pts, true) : null;
            }
            case 'path': return A.d ?? null;
        }
        return null;
    };
    walk(tree, root, inherit(INITIAL, tree).st, rootMatrix, 0);
    // ---- рамки групп и перевод координат в «относительно родителя» ----
    const finalize = (d) => {
        d.children.forEach(finalize);
        if ((d.node.type === 'group' || d.node.type === 'mask') && d !== root && d.children.length) {
            const bs = d.children.map((c) => ({ x: c.absX, y: c.absY, w: c.node.w, h: c.node.h, r: c.node.rotation }));
            const boxes = bs.map((b) => rotatedAabb(b));
            const x = Math.min(...boxes.map((b) => b.x)), y = Math.min(...boxes.map((b) => b.y));
            d.absX = x;
            d.absY = y;
            d.node.w = Math.max(...boxes.map((b) => b.x + b.w)) - x;
            d.node.h = Math.max(...boxes.map((b) => b.y + b.h)) - y;
        }
    };
    mergeSiblings(root);
    finalize(root);
    const nodes = {};
    const emit = (d, parent, key) => {
        if (parent) {
            d.node.x = round(d.absX - (parent === root ? 0 : parent.absX));
            d.node.y = round(d.absY - (parent === root ? 0 : parent.absY));
        }
        d.node.w = round(d.node.w);
        d.node.h = round(d.node.h);
        d.node.index = key;
        nodes[d.node.id] = d.node;
        const keys = indexKeys(d.children.length);
        d.children.forEach((c, j) => emit(c, d, keys[j]));
    };
    emit(root, null, indexKeys(1, o.afterIndex ?? null, o.beforeIndex ?? null)[0]);
    return { nodes, rootId, assets, sanitizedSvg, warnings };
}
const round = (v) => Math.round(v * 1000) / 1000;
const near = (a, b, eps = 0.01) => Math.abs(a - b) <= eps;
/**
 * Склейка соседних элементов одной геометрии (наш экспорт и Figma пишут заливки и обводку
 * отдельными элементами): fill+fill → fills[], fill+stroke → strokes; rect со смещённой
 * на ½ толщины обводкой → align inside/outside.
 */
function mergeSiblings(d) {
    d.children.forEach(mergeSiblings);
    const out = [];
    for (const c of d.children) {
        const prev = out[out.length - 1];
        if (prev && canMerge(prev.node, c.node)) {
            const a = prev.node, b = c.node;
            if (b.fills.length && !b.strokes.length && !a.strokes.length) {
                a.fills.push(...b.fills);
                continue;
            }
            if (!b.fills.length && b.strokes.length === 1) {
                const s = b.strokes[0];
                const k = (b.w - a.w) / 2; // >0 — наружу
                if (near(k, 0)) {
                    a.strokes.push(s);
                    continue;
                }
                if ((a.type === 'rect' || a.type === 'ellipse') && near(Math.abs(k), s.width / 2)) {
                    a.strokes.push({ ...s, align: k > 0 ? 'outside' : 'inside' });
                    continue;
                }
            }
        }
        out.push(c);
    }
    d.children = out;
}
function canMerge(a, b) {
    if (a.type !== b.type || !['rect', 'ellipse', 'vector'].includes(a.type))
        return false;
    if (a.opacity !== b.opacity || a.blendMode !== b.blendMode || a.visible !== b.visible || !near(a.rotation, b.rotation))
        return false;
    if (a.type === 'vector')
        return a.path === b.path && near(a.x, b.x) && near(a.y, b.y) && (a.fillRule ?? 'nonzero') === (b.fillRule ?? 'nonzero');
    // rect/ellipse: тот же центр, размеры равны или отличаются на толщину обводки
    const cx = (n) => n.x + n.w / 2, cy = (n) => n.y + n.h / 2;
    if (!near(cx(a), cx(b)) || !near(cy(a), cy(b)))
        return false;
    const dw = b.w - a.w, dh = b.h - a.h;
    if (!near(dw, dh))
        return false;
    if (a.type === 'rect') {
        const k = dw / 2;
        const ok = a.cornerRadius.every((r, i) => (r === 0 ? b.cornerRadius[i] === 0 : near(b.cornerRadius[i], r + k, 0.02)));
        if (!ok)
            return false;
    }
    return near(dw, 0) || (!b.fills.length && b.strokes.length === 1 && near(Math.abs(dw), b.strokes[0].width));
}
function rotatedAabb(b) {
    if (!b.r)
        return b;
    const r = (b.r * Math.PI) / 180, c = Math.abs(Math.cos(r)), s = Math.abs(Math.sin(r));
    const w = b.w * c + b.h * s, h = b.w * s + b.h * c;
    return { x: b.x + b.w / 2 - w / 2, y: b.y + b.h / 2 - h / 2, w, h };
}
function firstTspan(el) {
    return el.children.find((c) => typeof c !== 'string' && c.name === 'tspan');
}
export function viewBoxMatrix(vb, w, h, par = 'xMidYMid meet') {
    const [vx, vy, vw, vh] = vb;
    const sx = w / vw, sy = h / vh;
    if (par.trim().startsWith('none'))
        return multiply(scale(sx, sy), translate(-vx, -vy));
    const slice = par.includes('slice');
    const s = slice ? Math.max(sx, sy) : Math.min(sx, sy);
    const align = par.split(/\s+/)[0] ?? 'xMidYMid';
    const ax = align.includes('xMin') ? 0 : align.includes('xMax') ? 1 : 0.5;
    const ay = align.includes('YMin') ? 0 : align.includes('YMax') ? 1 : 0.5;
    const tx = (w - vw * s) * ax, ty = (h - vh * s) * ay;
    return multiply(translate(tx, ty), multiply(scale(s), translate(-vx, -vy)));
}
/** Размер PNG/JPEG/WebP/GIF по заголовку (без декодирования). */
export function imageSize(b, mime) {
    try {
        if (mime === 'image/png' && b.length > 24 && b[0] === 0x89) {
            const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
            return { width: v.getUint32(16), height: v.getUint32(20) };
        }
        if (mime === 'image/jpeg') {
            let i = 2;
            while (i + 9 < b.length) {
                if (b[i] !== 0xff) {
                    i++;
                    continue;
                }
                const m = b[i + 1];
                const segLen = (b[i + 2] << 8) | b[i + 3];
                if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
                    return { height: (b[i + 5] << 8) | b[i + 6], width: (b[i + 7] << 8) | b[i + 8] };
                }
                i += 2 + segLen;
            }
        }
        if (mime === 'image/webp' && b.length > 30) {
            const tag = String.fromCharCode(b[12], b[13], b[14], b[15]);
            if (tag === 'VP8X')
                return { width: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)), height: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)) };
            if (tag === 'VP8 ')
                return { width: ((b[26] | (b[27] << 8)) & 0x3fff), height: ((b[28] | (b[29] << 8)) & 0x3fff) };
            if (tag === 'VP8L') {
                const n = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
                return { width: (n & 0x3fff) + 1, height: ((n >> 14) & 0x3fff) + 1 };
            }
        }
        if (mime === 'image/gif' && b.length > 10 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) {
            return { width: b[6] | (b[7] << 8), height: b[8] | (b[9] << 8) };
        }
    }
    catch { /* ignore */ }
    return null;
}
//# sourceMappingURL=svg.js.map