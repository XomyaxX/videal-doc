/**
 * Санитайзер SVG по белому списку (PLAN §5, этап 6).
 * Удаляет: script, foreignObject, style-элементы, анимации, on*-атрибуты, внешние ссылки (href/url()
 * вне '#id'), javascript:/vbscript:, data: кроме image/png|jpeg|webp; DOCTYPE/ENTITY — ошибка.
 * Изоморфный: свой XML-парсер, без DOM.
 */
import { XmlParseError, parseXml, serializeXml } from './xml.js';
export class SvgSanitizeError extends Error {
}
/** Канонические имена разрешённых элементов (сравнение — без учёта регистра). */
const ELEMENTS = [
    'svg', 'g', 'defs', 'title', 'desc', 'symbol', 'use', 'path', 'rect', 'circle', 'ellipse', 'line',
    'polyline', 'polygon', 'text', 'tspan', 'image', 'linearGradient', 'radialGradient', 'stop',
    'clipPath', 'mask', 'pattern', 'filter', 'feGaussianBlur', 'feOffset', 'feFlood', 'feComposite',
    'feMerge', 'feMergeNode', 'feBlend', 'feColorMatrix', 'feMorphology', 'feComponentTransfer',
    'feFuncA', 'feFuncR', 'feFuncG', 'feFuncB', 'feDropShadow', 'metadata',
];
const ELEMENT_MAP = new Map(ELEMENTS.map((e) => [e.toLowerCase(), e]));
/** Удаляются вместе с содержимым. Прочие неизвестные — тоже удаляются целиком. */
const UNWRAP = new Set(['a', 'switch']);
const ATTRS = new Set([
    'id', 'class', 'transform', 'viewbox', 'preserveaspectratio', 'width', 'height', 'x', 'y', 'x1', 'y1',
    'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'fx', 'fy', 'd', 'points', 'pathlength', 'fill', 'fill-opacity',
    'fill-rule', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-linecap', 'stroke-linejoin',
    'stroke-miterlimit', 'stroke-dasharray', 'stroke-dashoffset', 'opacity', 'color', 'display',
    'visibility', 'clip-path', 'clip-rule', 'mask', 'filter', 'style', 'offset', 'stop-color',
    'stop-opacity', 'gradientunits', 'gradienttransform', 'spreadmethod', 'patternunits',
    'patterncontentunits', 'patterntransform', 'clippathunits', 'maskunits', 'maskcontentunits',
    'filterunits', 'primitiveunits', 'stddeviation', 'dx', 'dy', 'in', 'in2', 'result', 'operator',
    'k1', 'k2', 'k3', 'k4', 'mode', 'values', 'type', 'tablevalues', 'slope', 'intercept', 'amplitude',
    'exponent', 'radius', 'flood-color', 'flood-opacity', 'font-family', 'font-size', 'font-weight',
    'font-style', 'text-anchor', 'dominant-baseline', 'letter-spacing', 'text-decoration',
    'xml:space', 'href', 'xlink:href', 'xmlns', 'xmlns:xlink', 'version', 'mix-blend-mode', 'isolation',
    'mask-type', 'color-interpolation-filters', 'vector-effect', 'shape-rendering', 'paint-order',
    'textlength', 'lengthadjust', 'rotate', 'baseline-shift', 'overflow', 'data-node-id',
]);
const STYLE_PROPS = new Set([
    'fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-linecap',
    'stroke-linejoin', 'stroke-miterlimit', 'stroke-dasharray', 'stroke-dashoffset', 'opacity', 'color',
    'display', 'visibility', 'clip-path', 'clip-rule', 'mask', 'filter', 'stop-color', 'stop-opacity',
    'font-family', 'font-size', 'font-weight', 'font-style', 'text-anchor', 'letter-spacing',
    'text-decoration', 'mix-blend-mode', 'isolation', 'mask-type', 'dominant-baseline', 'flood-color',
    'flood-opacity', 'paint-order', 'vector-effect', 'line-height', 'white-space',
]);
const DATA_IMAGE = /^data:image\/(png|jpeg|jpg|webp);base64,[a-z0-9+/=\s]*$/i;
/** Убираем управляющие/пробельные символы, чтобы ловить «java\tscript:», «&#x0A;javascript:». */
const squash = (v) => v.replace(/[\u0000-\u0020\u007f-\u009f\u00ad\u200b-\u200f\u2028\u2029\ufeff]/g, '').toLowerCase();
const DANGEROUS = /(javascript|vbscript|livescript|mocha):|expression\(|@import|behavior:|-moz-binding|<\s*script/;
function urlsSafe(v) {
    const re = /url\s*\(\s*(['"]?)(.*?)\1\s*\)/gi;
    let m;
    while ((m = re.exec(v))) {
        if (!/^#[\w.:-]+$/.test(m[2].trim()))
            return false;
    }
    // «url» без скобок, экранированный CSS (\75 rl) и прочее — подозрительно
    if (/\\[0-9a-f]{1,6}|\\u/i.test(v))
        return false;
    return true;
}
export function sanitizeSvg(input, opts = {}) {
    const maxBytes = opts.maxBytes ?? 2 * 1024 * 1024;
    const maxData = opts.maxDataUriBytes ?? 5 * 1024 * 1024;
    const byteLen = typeof input === 'string' ? new TextEncoder().encode(input).length : input.length;
    if (byteLen > maxBytes)
        throw new SvgSanitizeError(`SVG больше лимита ${maxBytes} байт`);
    let src = typeof input === 'string' ? input : new TextDecoder('utf-8', { fatal: false }).decode(input);
    src = src.replace(/^\uFEFF/, '');
    let tree;
    try {
        tree = parseXml(src, { maxDepth: opts.maxDepth ?? 64, maxElements: opts.maxElements ?? 20000 });
    }
    catch (e) {
        throw new SvgSanitizeError(e instanceof XmlParseError ? `Некорректный SVG: ${e.message}` : 'Некорректный SVG');
    }
    if (tree.name.toLowerCase().replace(/^svg:/, '') !== 'svg')
        throw new SvgSanitizeError('Корневой элемент должен быть <svg>');
    const removed = [];
    const cleanAttrs = (el, canonical) => {
        const out = {};
        for (const [rawK, v] of Object.entries(el.attrs)) {
            const k = rawK.toLowerCase();
            const sq = squash(v);
            if (k.startsWith('on')) {
                removed.push(`@${rawK} на <${canonical}>`);
                continue;
            }
            if (!ATTRS.has(k)) {
                removed.push(`@${rawK}`);
                continue;
            }
            if (k === 'xmlns' && v !== 'http://www.w3.org/2000/svg')
                continue;
            if (k === 'xmlns:xlink' && v !== 'http://www.w3.org/1999/xlink')
                continue;
            if (DANGEROUS.test(sq)) {
                removed.push(`@${rawK}=опасное значение`);
                continue;
            }
            if (k === 'href' || k === 'xlink:href') {
                const t = v.trim();
                const ok = canonical === 'image'
                    ? (DATA_IMAGE.test(t) && t.length <= maxData) || /^#[\w.:-]+$/.test(t)
                    : /^#[\w.:-]+$/.test(t);
                if (!ok) {
                    removed.push(`@${rawK} (внешняя/недопустимая ссылка)`);
                    continue;
                }
                out.href = t; // xlink:href → href
                continue;
            }
            if (sq.includes('url(') || /\\/.test(v)) {
                if (!urlsSafe(v)) {
                    removed.push(`@${rawK} (внешний url)`);
                    continue;
                }
            }
            if (k === 'style') {
                const s = cleanStyle(v);
                if (s)
                    out.style = s;
                continue;
            }
            out[k === rawK ? rawK : canonicalAttr(rawK)] = v;
        }
        return out;
    };
    const cleanStyle = (v) => {
        const decls = [];
        for (const part of v.split(';')) {
            const idx = part.indexOf(':');
            if (idx < 0)
                continue;
            const prop = part.slice(0, idx).trim().toLowerCase();
            const val = part.slice(idx + 1).trim();
            if (!STYLE_PROPS.has(prop)) {
                if (prop)
                    removed.push(`style:${prop}`);
                continue;
            }
            const sq = squash(val);
            if (DANGEROUS.test(sq) || ((sq.includes('url(') || val.includes('\\')) && !urlsSafe(val))) {
                removed.push(`style:${prop} (опасное значение)`);
                continue;
            }
            decls.push(`${prop}:${val}`);
        }
        return decls.join(';');
    };
    const walk = (el) => {
        const local = el.name.replace(/^svg:/i, '');
        const lname = local.toLowerCase();
        if (UNWRAP.has(lname)) {
            removed.push(`<${el.name}> (развёрнут)`);
            return el.children.flatMap((c) => (typeof c === 'string' ? [c] : walk(c)));
        }
        const canonical = ELEMENT_MAP.get(lname);
        if (!canonical) {
            removed.push(`<${el.name}>`);
            return [];
        }
        const out = { name: canonical, attrs: cleanAttrs(el, canonical), children: [] };
        for (const c of el.children) {
            if (typeof c === 'string') {
                if (canonical === 'text' || canonical === 'tspan' || canonical === 'title' || canonical === 'desc')
                    out.children.push(c);
            }
            else
                out.children.push(...walk(c));
        }
        return [out];
    };
    const [clean] = walk(tree);
    if (!clean)
        throw new SvgSanitizeError('Пустой SVG');
    clean.attrs.xmlns = 'http://www.w3.org/2000/svg';
    return { svg: serializeXml(clean), tree: clean, removed };
}
const CAMEL = Object.fromEntries(['viewBox', 'preserveAspectRatio', 'gradientUnits', 'gradientTransform', 'spreadMethod', 'patternUnits',
    'patternContentUnits', 'patternTransform', 'clipPathUnits', 'maskUnits', 'maskContentUnits', 'filterUnits',
    'primitiveUnits', 'stdDeviation', 'tableValues', 'pathLength', 'textLength', 'lengthAdjust'].map((a) => [a.toLowerCase(), a]));
function canonicalAttr(k) {
    return CAMEL[k.toLowerCase()] ?? k.toLowerCase();
}
//# sourceMappingURL=sanitize.js.map