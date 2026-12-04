/**
 * Inspect (Dev mode): CSS-сниппет узла, форматы цвета, расстояния между узлами.
 */
import { normalizeDoc } from '../adapter.js';
import { absoluteBox } from '../geometry.js';
import { cssColor, parseColor, rgbToHsl, toHex } from '../util/color.js';
import { fmt } from '../util/xml.js';
import { resolvedLineHeight } from '../export/svg.js';
const MAIN = { start: 'flex-start', center: 'center', end: 'flex-end', 'space-between': 'space-between' };
const CROSS = { start: 'flex-start', center: 'center', end: 'flex-end', stretch: 'stretch', baseline: 'baseline' };
export function nodeToCss(node, raw, o = {}) {
    const doc = normalizeDoc(raw);
    const n = typeof node === 'string' ? doc.nodes[node] : doc.nodes[node.id] ?? normalizeDoc({ [node.id]: node }).nodes[node.id];
    if (!n)
        throw new Error('Узел не найден');
    const base = o.remBase ?? 16;
    const u = (v) => (v === 0 ? '0' : o.units === 'rem' ? `${fmt(v / base, 4)}rem` : `${fmt(v)}px`);
    const p = {};
    const parent = n.parentId ? doc.nodes[n.parentId] : undefined;
    const inFlow = !!parent && parent.layout.mode !== 'none' && !n.layout.absolute;
    const parentDir = parent?.layout.mode;
    if (o.includePosition && parent && parent.type !== 'page' && !inFlow) {
        p.position = 'absolute';
        p.left = u(n.x);
        p.top = u(n.y);
    }
    // размеры с учётом hug/fill
    const axis = (dim, sizing, value, isMain) => {
        if (sizing === 'hug')
            p[dim] = 'fit-content';
        else if (sizing === 'fill' && inFlow) {
            if (isMain) {
                p.flex = '1 1 0';
                p[dim === 'width' ? 'min-width' : 'min-height'] = '0';
            }
            else
                p['align-self'] = 'stretch';
        }
        else if (sizing === 'fill')
            p[dim] = '100%';
        else
            p[dim] = u(value);
    };
    if (n.type !== 'text' || n.textAutoResize !== 'width')
        axis('width', n.layout.sizing.h, n.w, parentDir === 'horizontal');
    else
        p.width = 'fit-content';
    if (n.type !== 'text' || n.textAutoResize === 'fixed')
        axis('height', n.layout.sizing.v, n.h, parentDir === 'vertical');
    // auto layout → flex
    const L = n.layout;
    if (L.mode !== 'none') {
        p.display = 'flex';
        p['flex-direction'] = L.mode === 'horizontal' ? 'row' : 'column';
        if (L.wrap)
            p['flex-wrap'] = 'wrap';
        if (L.align.main !== 'start')
            p['justify-content'] = MAIN[L.align.main];
        p['align-items'] = CROSS[L.align.cross];
        if (L.align.main !== 'space-between' && L.gap)
            p.gap = u(L.gap);
        const [t, r, b, l] = L.padding;
        if (t || r || b || l)
            p.padding = t === b && r === l ? (t === r ? u(t) : `${u(t)} ${u(r)}`) : `${u(t)} ${u(r)} ${u(b)} ${u(l)}`;
        p['box-sizing'] = 'border-box';
    }
    if (inFlow)
        p['flex-shrink'] = p.flex ? p['flex-shrink'] ?? '1' : '0';
    if (p.flex)
        delete p['flex-shrink'];
    // скругления
    const [tl, tr, br, bl] = n.cornerRadius;
    if (n.type === 'ellipse')
        p['border-radius'] = '50%';
    else if (tl || tr || br || bl)
        p['border-radius'] = tl === tr && tr === br && br === bl ? u(tl) : `${u(tl)} ${u(tr)} ${u(br)} ${u(bl)}`;
    // фон
    if (n.type !== 'text') {
        const fills = n.fills.filter((f) => f.visible !== false);
        if (fills.length === 1 && fills[0].type === 'solid')
            p.background = cssColor(fills[0].color, fills[0].opacity ?? 1);
        else if (fills.length)
            p.background = [...fills].reverse().map((f, i) => paintCss(f, o, i === fills.length - 1)).join(', ');
    }
    // обводка
    const s = n.strokes.find((x) => x.visible !== false && x.width > 0);
    if (s)
        strokeCss(s, n, p, u);
    // эффекты
    const shadows = n.effects.filter((e) => e.visible !== false && (e.type === 'drop-shadow' || e.type === 'inner-shadow'));
    if (shadows.length)
        p['box-shadow'] = shadows.map((e) => `${e.type === 'inner-shadow' ? 'inset ' : ''}${u(e.x)} ${u(e.y)} ${u(e.blur)} ${u(e.spread)} ${cssColor(e.color, e.opacity ?? 1)}`).join(', ');
    const lb = n.effects.filter((e) => e.visible !== false && e.type === 'layer-blur').reduce((a, e) => a + e.blur, 0);
    if (lb)
        p.filter = `blur(${u(lb / 2)})`;
    const bb = n.effects.filter((e) => e.visible !== false && e.type === 'background-blur').reduce((a, e) => a + e.blur, 0);
    if (bb)
        p['backdrop-filter'] = `blur(${u(bb / 2)})`;
    if (n.opacity < 1)
        p.opacity = fmt(n.opacity, 3);
    if (n.blendMode !== 'normal')
        p['mix-blend-mode'] = n.blendMode;
    if (n.rotation)
        p.transform = `rotate(${fmt(n.rotation, 2)}deg)`;
    if (n.clipContent && ['frame', 'component', 'instance'].includes(n.type))
        p.overflow = 'hidden';
    // типографика
    if ((n.type === 'text' || n.type === 'sticky') && n.style) {
        const t = n.style;
        p.color = cssColor(t.color);
        p['font-family'] = /\s/.test(t.fontFamily) ? `'${t.fontFamily}'` : t.fontFamily;
        p['font-size'] = u(t.fontSize);
        p['font-weight'] = String(t.fontWeight);
        if (t.italic)
            p['font-style'] = 'italic';
        p['line-height'] = t.lineHeight === 'auto' ? 'normal' : u(resolvedLineHeight(t));
        if (t.letterSpacing)
            p['letter-spacing'] = u(t.letterSpacing);
        if (t.align !== 'left')
            p['text-align'] = t.align;
        if (t.textCase !== 'none')
            p['text-transform'] = t.textCase === 'upper' ? 'uppercase' : t.textCase === 'lower' ? 'lowercase' : 'capitalize';
        if (t.decoration !== 'none')
            p['text-decoration'] = t.decoration;
        if (n.textAutoResize !== 'width')
            p['white-space'] = 'pre-wrap';
        else
            p['white-space'] = 'pre';
        if (t.verticalAlign !== 'top') {
            p.display = 'flex';
            p['flex-direction'] = 'column';
            p['justify-content'] = t.verticalAlign === 'middle' ? 'center' : 'flex-end';
        }
    }
    const css = Object.entries(p).map(([k, v]) => `${k}: ${v};`).join('\n');
    return { css, props: p };
}
function paintCss(f, o, isBottom) {
    if (f.type === 'solid') {
        const c = cssColor(f.color, f.opacity ?? 1);
        return isBottom ? c : `linear-gradient(${c}, ${c})`;
    }
    if (f.type === 'image') {
        const url = o.assetUrl ? o.assetUrl(f.assetId) : `asset:${f.assetId}`;
        const size = f.fit === 'fit' ? 'contain' : f.fit === 'tile' ? 'auto' : 'cover';
        return `url("${url.replace(/["\\\n]/g, '')}") center / ${size} ${f.fit === 'tile' ? 'repeat' : 'no-repeat'}`;
    }
    const stops = f.stops.map((s) => `${cssColor(s.color, (s.opacity ?? 1) * (f.opacity ?? 1))} ${fmt(s.offset * 100, 2)}%`).join(', ');
    if (f.type === 'linear')
        return `linear-gradient(${fmt(f.angle ?? 180, 2)}deg, ${stops})`;
    if (!f.center && !f.radius)
        return `radial-gradient(closest-side, ${stops})`;
    const c = f.center ?? { x: 0.5, y: 0.5 }, r = f.radius ?? { x: 0.5, y: 0.5 };
    // CSS: проценты размера эллипса — от ширины/высоты box, как доли radius в схеме
    return `radial-gradient(ellipse ${fmt(r.x * 100, 2)}% ${fmt(r.y * 100, 2)}% at ${fmt(c.x * 100, 2)}% ${fmt(c.y * 100, 2)}%, ${stops})`;
}
function strokeCss(s, n, p, u) {
    const style = s.dash?.length ? (s.dash[0] <= s.width ? 'dotted' : 'dashed') : 'solid';
    const v = `${u(s.width)} ${style} ${cssColor(s.color, s.opacity ?? 1)}`;
    if (n.type === 'line' || n.type === 'arrow' || n.type === 'vector' || n.type === 'connector') {
        p.border = v;
        return;
    }
    if (s.align === 'inside') {
        p.border = v;
        p['box-sizing'] = 'border-box';
    }
    else if (s.align === 'outside') {
        p.outline = v;
        p['outline-offset'] = '0';
    }
    else {
        p.outline = v;
        p['outline-offset'] = u(-s.width / 2);
    }
}
/** HEX / RGB / HSL для панели Inspect. */
export function colorFormats(color, opacity = 1) {
    const c = parseColor(color);
    if (!c)
        throw new Error(`Некорректный цвет: ${color}`);
    const a = Math.round(c.a * opacity * 1000) / 1000;
    const [h, s, l] = rgbToHsl(c.r, c.g, c.b);
    const hex = toHex(c);
    return {
        hex, rgb: `rgb(${c.r}, ${c.g}, ${c.b})`, hsl: `hsl(${h}, ${s}%, ${l}%)`,
        hexa: hex + Math.round(a * 255).toString(16).padStart(2, '0').toUpperCase(),
        rgba: `rgba(${c.r}, ${c.g}, ${c.b}, ${a})`, hsla: `hsla(${h}, ${s}%, ${l}%, ${a})`,
        r: c.r, g: c.g, b: c.b, a, h, s, l,
    };
}
/** Расстояния между узлами (Alt-наведение в Figma) в абсолютных координатах (AABB). */
export function distanceBetween(raw, aId, bId) {
    const doc = normalizeDoc(raw);
    if (!doc.nodes[aId] || !doc.nodes[bId])
        throw new Error('Узел не найден');
    const A = absoluteBox(doc, aId), B = absoluteBox(doc, bId);
    const r = (v) => Math.round(v * 1000) / 1000;
    const contains = (o, i) => i.x >= o.x && i.y >= o.y && i.x + i.w <= o.x + o.w && i.y + i.h <= o.y + o.h;
    const centerDx = r(B.x + B.w / 2 - (A.x + A.w / 2)), centerDy = r(B.y + B.h / 2 - (A.y + A.h / 2));
    const outer = contains(A, B) ? A : contains(B, A) ? B : null;
    if (outer) {
        const inner = outer === A ? B : A;
        return { horizontal: null, vertical: null, centerDx, centerDy, inside: { top: r(inner.y - outer.y), right: r(outer.x + outer.w - inner.x - inner.w), bottom: r(outer.y + outer.h - inner.y - inner.h), left: r(inner.x - outer.x) } };
    }
    const gap = (a0, a1, b0, b1) => (b0 >= a1 ? b0 - a1 : a0 >= b1 ? a0 - b1 : 0);
    return { horizontal: r(gap(A.x, A.x + A.w, B.x, B.x + B.w)), vertical: r(gap(A.y, A.y + A.h, B.y, B.y + B.h)), inside: null, centerDx, centerDy };
}
//# sourceMappingURL=css.js.map