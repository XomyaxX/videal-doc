import { apply } from './matrix.js';
import { fmt } from './xml.js';
const ARGC = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };
function tokenize(d) {
    const out = [];
    const re = /([MmLlHhVvCcSsQqTtAaZz])|([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)/g;
    let m;
    while ((m = re.exec(d)))
        out.push(m[1] ? m[1] : { n: Number(m[2]), raw: m[2] });
    return out;
}
/** Аргументы дуги; флаги могут быть слитны с числами («a1 1 0 011 1»). Мутирует tokens. */
function readArcArgs(tokens, i) {
    const args = [];
    let j = i;
    while (args.length < 7 && j < tokens.length) {
        const t = tokens[j];
        if (t === undefined || typeof t === 'string')
            break;
        const k = args.length;
        if ((k === 3 || k === 4) && (t.raw[0] === '0' || t.raw[0] === '1')) {
            args.push(Number(t.raw[0]));
            const rest = t.raw.slice(1);
            if (rest.length && rest !== '.')
                tokens[j] = { n: Number(rest), raw: rest };
            else
                j++;
            continue;
        }
        args.push(t.n);
        j++;
    }
    if (args.length < 7)
        return null;
    return { args, next: j };
}
function arcToCubics(x1, y1, rx, ry, phiDeg, fa, fs, x2, y2) {
    if (rx === 0 || ry === 0)
        return [{ c: 'L', x: x2, y: y2 }];
    const phi = (phiDeg * Math.PI) / 180, cos = Math.cos(phi), sin = Math.sin(phi);
    const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
    const x1p = cos * dx + sin * dy, y1p = -sin * dx + cos * dy;
    rx = Math.abs(rx);
    ry = Math.abs(ry);
    const lam = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
    if (lam > 1) {
        rx *= Math.sqrt(lam);
        ry *= Math.sqrt(lam);
    }
    const sign = fa === fs ? -1 : 1;
    const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
    const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
    const coef = sign * Math.sqrt(Math.max(0, num / (den || 1)));
    const cxp = (coef * rx * y1p) / ry, cyp = (-coef * ry * x1p) / rx;
    const cx = cos * cxp - sin * cyp + (x1 + x2) / 2, cy = sin * cxp + cos * cyp + (y1 + y2) / 2;
    const ang = (ux, uy, vx, vy) => {
        const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
        return a;
    };
    const t1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
    let dt = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
    if (!fs && dt > 0)
        dt -= 2 * Math.PI;
    else if (fs && dt < 0)
        dt += 2 * Math.PI;
    const n = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2)));
    const step = dt / n;
    const out = [];
    const k = (4 / 3) * Math.tan(step / 4);
    let t = t1;
    for (let i = 0; i < n; i++) {
        const c1 = Math.cos(t), s1 = Math.sin(t), c2 = Math.cos(t + step), s2 = Math.sin(t + step);
        const p = (px, py) => ({ x: cos * rx * px - sin * ry * py + cx, y: sin * rx * px + cos * ry * py + cy });
        const a = p(c1 - k * s1, s1 + k * c1), b = p(c2 + k * s2, s2 - k * c2), e = p(c2, s2);
        out.push({ c: 'C', x1: a.x, y1: a.y, x2: b.x, y2: b.y, x: e.x, y: e.y });
        t += step;
    }
    const last = out[out.length - 1];
    if (last && last.c === 'C') {
        last.x = x2;
        last.y = y2;
    }
    return out;
}
/** Разбор SVG path d → нормализованные абсолютные сегменты (M/L/C/Q/Z). */
export function parsePath(d) {
    const tk = tokenize(d || '');
    const out = [];
    let i = 0, cmd = '', cx = 0, cy = 0, sx = 0, sy = 0;
    let lastC = null, lastQ = null;
    while (i < tk.length) {
        const t = tk[i];
        if (typeof t === 'string') {
            cmd = t;
            i++;
            if (cmd === 'z' || cmd === 'Z') {
                out.push({ c: 'Z' });
                cx = sx;
                cy = sy;
                lastC = lastQ = null;
            }
            continue;
        }
        if (!cmd) {
            i++;
            continue;
        }
        const lc = cmd.toLowerCase();
        const rel = cmd !== cmd.toUpperCase();
        const n = ARGC[lc] ?? 0;
        if (n === 0) {
            i++;
            continue;
        }
        let a;
        if (lc === 'a') {
            const r = readArcArgs(tk, i);
            if (!r)
                break;
            a = r.args;
            i = r.next;
        }
        else {
            a = [];
            for (let k = 0; k < n; k++) {
                const v = tk[i + k];
                if (v === undefined || typeof v === 'string') {
                    a = [];
                    break;
                }
                a.push(v.n);
            }
            if (a.length < n)
                break;
            i += n;
        }
        const ox = rel ? cx : 0, oy = rel ? cy : 0;
        switch (lc) {
            case 'm':
                cx = a[0] + ox;
                cy = a[1] + oy;
                sx = cx;
                sy = cy;
                out.push({ c: 'M', x: cx, y: cy });
                cmd = rel ? 'l' : 'L';
                lastC = lastQ = null;
                break;
            case 'l':
                cx = a[0] + ox;
                cy = a[1] + oy;
                out.push({ c: 'L', x: cx, y: cy });
                lastC = lastQ = null;
                break;
            case 'h':
                cx = a[0] + (rel ? cx : 0);
                out.push({ c: 'L', x: cx, y: cy });
                lastC = lastQ = null;
                break;
            case 'v':
                cy = a[0] + (rel ? cy : 0);
                out.push({ c: 'L', x: cx, y: cy });
                lastC = lastQ = null;
                break;
            case 'c': {
                const s = { c: 'C', x1: a[0] + ox, y1: a[1] + oy, x2: a[2] + ox, y2: a[3] + oy, x: a[4] + ox, y: a[5] + oy };
                out.push(s);
                lastC = { x: s.x2, y: s.y2 };
                lastQ = null;
                cx = s.x;
                cy = s.y;
                break;
            }
            case 's': {
                const x1 = lastC ? 2 * cx - lastC.x : cx, y1 = lastC ? 2 * cy - lastC.y : cy;
                const s = { c: 'C', x1, y1, x2: a[0] + ox, y2: a[1] + oy, x: a[2] + ox, y: a[3] + oy };
                out.push(s);
                lastC = { x: s.x2, y: s.y2 };
                lastQ = null;
                cx = s.x;
                cy = s.y;
                break;
            }
            case 'q': {
                const s = { c: 'Q', x1: a[0] + ox, y1: a[1] + oy, x: a[2] + ox, y: a[3] + oy };
                out.push(s);
                lastQ = { x: s.x1, y: s.y1 };
                lastC = null;
                cx = s.x;
                cy = s.y;
                break;
            }
            case 't': {
                const x1 = lastQ ? 2 * cx - lastQ.x : cx, y1 = lastQ ? 2 * cy - lastQ.y : cy;
                const s = { c: 'Q', x1, y1, x: a[0] + ox, y: a[1] + oy };
                out.push(s);
                lastQ = { x: x1, y: y1 };
                lastC = null;
                cx = s.x;
                cy = s.y;
                break;
            }
            case 'a': {
                const x = a[5] + ox, y = a[6] + oy;
                out.push(...arcToCubics(cx, cy, a[0], a[1], a[2], a[3], a[4], x, y));
                cx = x;
                cy = y;
                lastC = lastQ = null;
                break;
            }
        }
    }
    return out;
}
export function transformSegs(segs, m) {
    return segs.map((s) => {
        switch (s.c) {
            case 'Z': return s;
            case 'M':
            case 'L': {
                const p = apply(m, s.x, s.y);
                return { c: s.c, x: p.x, y: p.y };
            }
            case 'C': {
                const p1 = apply(m, s.x1, s.y1), p2 = apply(m, s.x2, s.y2), p = apply(m, s.x, s.y);
                return { c: 'C', x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, x: p.x, y: p.y };
            }
            case 'Q': {
                const p1 = apply(m, s.x1, s.y1), p = apply(m, s.x, s.y);
                return { c: 'Q', x1: p1.x, y1: p1.y, x: p.x, y: p.y };
            }
        }
    });
}
export function serializePath(segs, digits = 3) {
    const f = (n) => fmt(n, digits);
    return segs
        .map((s) => {
        switch (s.c) {
            case 'Z': return 'Z';
            case 'M':
            case 'L': return `${s.c}${f(s.x)} ${f(s.y)}`;
            case 'C': return `C${f(s.x1)} ${f(s.y1)} ${f(s.x2)} ${f(s.y2)} ${f(s.x)} ${f(s.y)}`;
            case 'Q': return `Q${f(s.x1)} ${f(s.y1)} ${f(s.x)} ${f(s.y)}`;
        }
    })
        .join('');
}
function extrema(p0, p1, p2, p3) {
    // корни производной кубической Безье
    const a = -p0 + 3 * p1 - 3 * p2 + p3, b = 2 * (p0 - 2 * p1 + p2), c = p1 - p0;
    const ts = [];
    if (Math.abs(a) < 1e-12) {
        if (Math.abs(b) > 1e-12)
            ts.push(-c / b);
    }
    else {
        const disc = b * b - 4 * a * c;
        if (disc >= 0) {
            const sq = Math.sqrt(disc);
            ts.push((-b + sq) / (2 * a), (-b - sq) / (2 * a));
        }
    }
    return ts.filter((t) => t > 0 && t < 1);
}
/** Точная габаритная рамка нормализованного пути. */
export function segsBBox(segs) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const add = (x, y) => { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); };
    let cx = 0, cy = 0;
    for (const s of segs) {
        if (s.c === 'Z')
            continue;
        if (s.c === 'M' || s.c === 'L') {
            add(s.x, s.y);
        }
        else if (s.c === 'C') {
            add(s.x, s.y);
            const bez = (t, a, b, c, d) => { const u = 1 - t; return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d; };
            for (const t of extrema(cx, s.x1, s.x2, s.x))
                add(bez(t, cx, s.x1, s.x2, s.x), bez(t, cy, s.y1, s.y2, s.y));
            for (const t of extrema(cy, s.y1, s.y2, s.y))
                add(bez(t, cx, s.x1, s.x2, s.x), bez(t, cy, s.y1, s.y2, s.y));
        }
        else if (s.c === 'Q') {
            add(s.x, s.y);
            const q = (t, a, b, c) => { const u = 1 - t; return u * u * a + 2 * u * t * b + t * t * c; };
            for (const [p0, p1, p2] of [[cx, s.x1, s.x], [cy, s.y1, s.y]]) {
                const den = p0 - 2 * p1 + p2;
                if (Math.abs(den) > 1e-12) {
                    const t = (p0 - p1) / den;
                    if (t > 0 && t < 1)
                        add(q(t, cx, s.x1, s.x), q(t, cy, s.y1, s.y));
                }
            }
        }
        cx = s.x;
        cy = s.y;
    }
    if (!Number.isFinite(minX))
        return null;
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}
/** Удобство: transform произвольного d матрицей → новый d (дуги → кубики). */
export function transformPathD(d, m) {
    return serializePath(transformSegs(parsePath(d), m));
}
//# sourceMappingURL=path.js.map