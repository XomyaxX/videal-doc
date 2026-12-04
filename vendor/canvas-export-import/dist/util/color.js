const NAMED = {
    black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', blue: '#0000ff',
    yellow: '#ffff00', cyan: '#00ffff', aqua: '#00ffff', magenta: '#ff00ff', fuchsia: '#ff00ff',
    gray: '#808080', grey: '#808080', silver: '#c0c0c0', maroon: '#800000', olive: '#808000',
    lime: '#00ff00', teal: '#008080', navy: '#000080', purple: '#800080', orange: '#ffa500',
    pink: '#ffc0cb', brown: '#a52a2a', gold: '#ffd700', indigo: '#4b0082', violet: '#ee82ee',
    coral: '#ff7f50', crimson: '#dc143c', tomato: '#ff6347', salmon: '#fa8072', khaki: '#f0e68c',
    darkgray: '#a9a9a9', darkgrey: '#a9a9a9', lightgray: '#d3d3d3', lightgrey: '#d3d3d3',
    dimgray: '#696969', whitesmoke: '#f5f5f5', gainsboro: '#dcdcdc', darkblue: '#00008b',
    darkred: '#8b0000', darkgreen: '#006400', skyblue: '#87ceeb', steelblue: '#4682b4',
    royalblue: '#4169e1', dodgerblue: '#1e90ff', deepskyblue: '#00bfff', limegreen: '#32cd32',
    seagreen: '#2e8b57', forestgreen: '#228b22', orangered: '#ff4500', hotpink: '#ff69b4',
    slategray: '#708090', beige: '#f5f5dc', ivory: '#fffff0', lavender: '#e6e6fa', tan: '#d2b48c',
    chocolate: '#d2691e', firebrick: '#b22222', turquoise: '#40e0d0', plum: '#dda0dd',
};
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
/** Разбор CSS-цвета: #rgb, #rgba, #rrggbb, #rrggbbaa, rgb()/rgba(), hsl()/hsla(), имена. */
export function parseColor(input) {
    if (!input)
        return null;
    let s = String(input).trim().toLowerCase();
    if (s === 'transparent')
        return { r: 0, g: 0, b: 0, a: 0 };
    if (NAMED[s])
        s = NAMED[s];
    let m = /^#([0-9a-f]{3,8})$/.exec(s);
    if (m) {
        let h = m[1];
        if (h.length === 3 || h.length === 4)
            h = h.split('').map((c) => c + c).join('');
        if (h.length !== 6 && h.length !== 8)
            return null;
        return {
            r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16),
            a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1,
        };
    }
    m = /^rgba?\(([^)]*)\)$/.exec(s);
    if (m) {
        const p = m[1].split(/[\s,/]+/).filter(Boolean);
        if (p.length < 3)
            return null;
        const ch = (v) => (v.endsWith('%') ? (parseFloat(v) * 255) / 100 : parseFloat(v));
        const a = p[3] === undefined ? 1 : p[3].endsWith('%') ? parseFloat(p[3]) / 100 : parseFloat(p[3]);
        const r = { r: clamp(Math.round(ch(p[0])), 0, 255), g: clamp(Math.round(ch(p[1])), 0, 255), b: clamp(Math.round(ch(p[2])), 0, 255), a: clamp(a, 0, 1) };
        return [r.r, r.g, r.b, r.a].some(Number.isNaN) ? null : r;
    }
    m = /^hsla?\(([^)]*)\)$/.exec(s);
    if (m) {
        const p = m[1].split(/[\s,/]+/).filter(Boolean);
        if (p.length < 3)
            return null;
        const [r, g, b] = hslToRgb(parseFloat(p[0]), parseFloat(p[1]), parseFloat(p[2]));
        const a = p[3] === undefined ? 1 : p[3].endsWith('%') ? parseFloat(p[3]) / 100 : parseFloat(p[3]);
        return { r, g, b, a: clamp(a, 0, 1) };
    }
    return null;
}
const hex2 = (n) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
export function toHex(c) {
    return `#${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}`.toUpperCase();
}
/** Нормализует любой цвет в '#RRGGBB' (альфа отбрасывается) или возвращает fallback. */
export function normalizeHex(input, fallback = '#000000') {
    const c = parseColor(typeof input === 'string' ? input : undefined);
    return c ? toHex(c) : fallback;
}
export function rgbToHsl(r, g, b) {
    r /= 255;
    g /= 255;
    b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const l = (max + min) / 2;
    let h = 0, s = 0;
    if (max !== min) {
        const d = max - min;
        s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
        if (max === r)
            h = (g - b) / d + (g < b ? 6 : 0);
        else if (max === g)
            h = (b - r) / d + 2;
        else
            h = (r - g) / d + 4;
        h *= 60;
    }
    return [Math.round(h), Math.round(s * 100), Math.round(l * 100)];
}
export function hslToRgb(h, s, l) {
    h = ((h % 360) + 360) % 360;
    s = clamp(s, 0, 100) / 100;
    l = clamp(l, 0, 100) / 100;
    const k = (n) => (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    return [Math.round(f(0) * 255), Math.round(f(8) * 255), Math.round(f(4) * 255)];
}
/** CSS-строка цвета с учётом прозрачности: #RRGGBB или rgba(). */
export function cssColor(hex, opacity = 1) {
    const c = parseColor(hex) ?? { r: 0, g: 0, b: 0, a: 1 };
    const a = clamp(c.a * opacity, 0, 1);
    if (a >= 1)
        return toHex(c);
    return `rgba(${c.r}, ${c.g}, ${c.b}, ${Math.round(a * 1000) / 1000})`;
}
//# sourceMappingURL=color.js.map