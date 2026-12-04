import { IDENTITY, apply, multiply, rotate, translate } from './util/matrix.js';
import { parsePath, segsBBox, transformSegs } from './util/path.js';
import { fmt } from './util/xml.js';
/** Матрица узла в системе родителя: translate(x,y) · rotate(rotation вокруг центра). */
export function localMatrix(n) {
    const t = translate(n.x, n.y);
    return n.rotation ? multiply(t, rotate(n.rotation, n.w / 2, n.h / 2)) : t;
}
/** Абсолютная матрица (в координатах холста). page не смещает. */
export function absoluteMatrix(doc, id) {
    const chain = [];
    const seen = new Set();
    let cur = doc.nodes[id];
    while (cur && !seen.has(cur.id)) {
        seen.add(cur.id);
        if (cur.type !== 'page')
            chain.unshift(cur);
        cur = cur.parentId ? doc.nodes[cur.parentId] : undefined;
    }
    return chain.reduce((m, n) => multiply(m, localMatrix(n)), [...IDENTITY]);
}
export function parentMatrix(doc, n) {
    return n.parentId && doc.nodes[n.parentId] ? absoluteMatrix(doc, n.parentId) : [...IDENTITY];
}
export function transformBox(m, b) {
    const ps = [apply(m, b.x, b.y), apply(m, b.x + b.w, b.y), apply(m, b.x, b.y + b.h), apply(m, b.x + b.w, b.y + b.h)];
    const xs = ps.map((p) => p.x), ys = ps.map((p) => p.y);
    const x = Math.min(...xs), y = Math.min(...ys);
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}
/** Абсолютная габаритная рамка узла (AABB с учётом поворотов), без эффектов. */
export function absoluteBox(doc, id) {
    const n = doc.nodes[id];
    if (!n)
        return { x: 0, y: 0, w: 0, h: 0 };
    return transformBox(absoluteMatrix(doc, id), { x: 0, y: 0, w: n.w, h: n.h });
}
export function unionBoxes(bs) {
    if (!bs.length)
        return null;
    const x = Math.min(...bs.map((b) => b.x)), y = Math.min(...bs.map((b) => b.y));
    const r = Math.max(...bs.map((b) => b.x + b.w)), btm = Math.max(...bs.map((b) => b.y + b.h));
    return { x, y, w: r - x, h: btm - y };
}
const p = (x, y) => `${fmt(x)} ${fmt(y)}`;
/** Прямоугольник со скруглениями [tl,tr,br,bl] как path d (радиусы ограничиваются как в CSS). */
export function roundedRectPath(x, y, w, h, r) {
    let [tl, tr, br, bl] = r.map((v) => Math.max(0, v));
    const f = Math.min(1, w / (tl + tr || 1), w / (bl + br || 1), h / (tl + bl || 1), h / (tr + br || 1));
    if (f < 1) {
        tl *= f;
        tr *= f;
        br *= f;
        bl *= f;
    }
    if (!tl && !tr && !br && !bl)
        return `M${p(x, y)}H${fmt(x + w)}V${fmt(y + h)}H${fmt(x)}Z`;
    return [
        `M${p(x + tl, y)}`, `H${fmt(x + w - tr)}`, tr ? `A${p(tr, tr)} 0 0 1 ${p(x + w, y + tr)}` : '',
        `V${fmt(y + h - br)}`, br ? `A${p(br, br)} 0 0 1 ${p(x + w - br, y + h)}` : '',
        `H${fmt(x + bl)}`, bl ? `A${p(bl, bl)} 0 0 1 ${p(x, y + h - bl)}` : '',
        `V${fmt(y + tl)}`, tl ? `A${p(tl, tl)} 0 0 1 ${p(x + tl, y)}` : '', 'Z',
    ].join('');
}
export function ellipsePath(x, y, w, h) {
    const rx = w / 2, ry = h / 2, cx = x + rx, cy = y + ry;
    return `M${p(cx - rx, cy)}A${p(rx, ry)} 0 1 0 ${p(cx + rx, cy)}A${p(rx, ry)} 0 1 0 ${p(cx - rx, cy)}Z`;
}
/** Вершины правильного многоугольника/звезды, вписанного в w×h (первая вершина — сверху). */
export function polygonPoints(n) {
    const cx = n.w / 2, cy = n.h / 2;
    if (n.type === 'star') {
        const k = n.starPoints ?? 5, ir = n.innerRadius ?? 0.382;
        const out = [];
        for (let i = 0; i < k * 2; i++) {
            const a = -Math.PI / 2 + (i * Math.PI) / k, f = i % 2 ? ir : 1;
            out.push({ x: cx + Math.cos(a) * cx * f, y: cy + Math.sin(a) * cy * f });
        }
        return out;
    }
    const k = n.sides ?? 3;
    return Array.from({ length: k }, (_, i) => {
        const a = -Math.PI / 2 + (i * 2 * Math.PI) / k;
        return { x: cx + Math.cos(a) * cx, y: cy + Math.sin(a) * cy };
    });
}
export function pointsPath(pts, closed) {
    if (!pts.length)
        return '';
    return pts.map((q, i) => `${i ? 'L' : 'M'}${p(q.x, q.y)}`).join('') + (closed ? 'Z' : '');
}
/**
 * Геометрия «фигуры» узла в его локальных координатах (для fills/strokes, булевых, масок, inspect).
 * Возвращает null, если у узла нет собственной формы (group, text, connector…).
 */
export function shapePath(n) {
    switch (n.type) {
        case 'rect':
        case 'frame':
        case 'component':
        case 'instance':
        case 'section':
        case 'sticky':
        case 'image':
            return roundedRectPath(0, 0, n.w, n.h, n.cornerRadius);
        case 'ellipse': return ellipsePath(0, 0, n.w, n.h);
        case 'polygon':
            if (n.points && n.points.length >= 3)
                return pointsPath(n.points, true);
            return pointsPath(polygonPoints(n), true);
        case 'star': return pointsPath(polygonPoints(n), true);
        case 'vector':
            if (n.path)
                return n.path;
            if (n.points)
                return pointsPath(n.points, n.closed ?? false);
            return null;
        case 'line':
        case 'arrow':
            return pointsPath(n.points && n.points.length >= 2 ? n.points : [{ x: 0, y: 0 }, { x: n.w, y: n.h }], false);
        default: return null;
    }
}
/** Точная рамка геометрии пути (для иконок/вектора). */
export function pathBox(d, m = IDENTITY) {
    return segsBBox(transformSegs(parsePath(d), m));
}
//# sourceMappingURL=geometry.js.map