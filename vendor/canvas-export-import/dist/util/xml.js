// eslint-disable-next-line no-control-regex
const INVALID_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;
/** Экранирование текста/атрибута для XML (и удаление недопустимых в XML символов). */
export function escapeXml(s) {
    return String(s)
        .replace(INVALID_XML, '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
}
/** Компактная запись числа для SVG/CSS: до 3 знаков, без -0 и экспоненты (|n| ≤ 1e9). */
export function fmt(n, digits = 3) {
    if (!Number.isFinite(n))
        return '0';
    n = Math.max(-1e9, Math.min(1e9, n)); // разумные координаты холста, без экспоненты
    const p = Math.pow(10, digits);
    let r = Math.round(n * p) / p;
    if (Object.is(r, -0) || Math.abs(r) < 1 / p)
        r = 0;
    let s = r.toFixed(digits);
    if (s.includes('.'))
        s = s.replace(/0+$/, '').replace(/\.$/, '');
    return s;
}
export function attrs(a) {
    let out = '';
    for (const [k, v] of Object.entries(a)) {
        if (v === undefined || v === null || v === false)
            continue;
        out += ` ${k}="${escapeXml(typeof v === 'number' ? fmt(v) : v)}"`;
    }
    return out;
}
//# sourceMappingURL=xml.js.map