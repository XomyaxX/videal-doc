export const IDENTITY = [1, 0, 0, 1, 0, 0];
export function multiply(m, n) {
    return [
        m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
        m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
        m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
    ];
}
export const translate = (x, y) => [1, 0, 0, 1, x, y];
export const scale = (sx, sy = sx) => [sx, 0, 0, sy, 0, 0];
export function rotate(deg, cx = 0, cy = 0) {
    const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
    return multiply(multiply(translate(cx, cy), [c, s, -s, c, 0, 0]), translate(-cx, -cy));
}
export function skewX(deg) { return [1, 0, Math.tan((deg * Math.PI) / 180), 1, 0, 0]; }
export function skewY(deg) { return [1, Math.tan((deg * Math.PI) / 180), 0, 1, 0, 0]; }
export function invert(m) {
    const det = m[0] * m[3] - m[1] * m[2];
    if (!det)
        return [...IDENTITY];
    return [
        m[3] / det, -m[1] / det, -m[2] / det, m[0] / det,
        (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det,
    ];
}
export function apply(m, x, y) {
    return { x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] };
}
export const det = (m) => m[0] * m[3] - m[1] * m[2];
export const isAxisAligned = (m, eps = 1e-9) => Math.abs(m[1]) < eps && Math.abs(m[2]) < eps;
/** Разбор атрибута transform SVG. */
export function parseTransform(s) {
    let m = [...IDENTITY];
    if (!s)
        return m;
    const re = /(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g;
    let t;
    while ((t = re.exec(s))) {
        const a = t[2].split(/[\s,]+/).filter(Boolean).map(Number);
        if (a.some((v) => !Number.isFinite(v)))
            continue;
        let n = [...IDENTITY];
        switch (t[1]) {
            case 'matrix':
                if (a.length === 6)
                    n = a;
                break;
            case 'translate':
                n = translate(a[0] ?? 0, a[1] ?? 0);
                break;
            case 'scale':
                n = scale(a[0] ?? 1, a[1] ?? a[0] ?? 1);
                break;
            case 'rotate':
                n = rotate(a[0] ?? 0, a[1] ?? 0, a[2] ?? 0);
                break;
            case 'skewX':
                n = skewX(a[0] ?? 0);
                break;
            case 'skewY':
                n = skewY(a[0] ?? 0);
                break;
        }
        m = multiply(m, n);
    }
    return m;
}
/** Разложение на translate·rotate·scale (без skew) — для текста при импорте. */
export function decompose(m) {
    const sx = Math.hypot(m[0], m[1]);
    const rotation = (Math.atan2(m[1], m[0]) * 180) / Math.PI;
    const sy = det(m) / (sx || 1);
    return { tx: m[4], ty: m[5], rotation, sx, sy };
}
//# sourceMappingURL=matrix.js.map