/**
 * Серверный санитайзер SVG (PLAN §9.5, BRIEF): DOMPurify + jsdom, белый список профиля svg/svgFilters
 * плюс собственные правила поверх. Результат отдаётся CRM с
 * `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'` и `X-Content-Type-Options: nosniff`.
 *
 * Удаляется: <script>, <foreignObject>, анимации (<animate>/<set>/… — могут подменить href), on*-атрибуты,
 * внешние href/xlink:href (разрешены только «#id» и data:image/png|jpeg|webp|gif у <image>), url(…) кроме
 * url(#id), <!DOCTYPE>/<!ENTITY> (entity bomb), <style> с @import или внешним url(), javascript:/vbscript:.
 * Лимиты: размер ≤ CANVAS_MAX_IMAGE_MB (25 МБ), глубина ≤ 64, элементов ≤ 50 000 (сверх — ошибка 422, а не обрезка).
 */
import { JSDOM } from 'jsdom';
import createDOMPurify from 'dompurify';
import { AssetError } from '../core/errors.js';
import { DEFAULT_LIMITS, assertSize } from '../core/limits.js';
const SVG_NS = 'http://www.w3.org/2000/svg';
const LOCAL_REF = /^#[\w.:-]+$/;
const DATA_IMAGE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[a-z0-9+/=\s]*$/i;
const DANGEROUS = /(javascript|vbscript|livescript|mocha|data\s*:\s*text\/html):|expression\(|behavior\s*:|-moz-binding|@import/;
const squash = (v) => v.replace(/[\u0000-\u0020\u007f-\u009f\u00ad\u200b-\u200f\u2028\u2029\ufeff]/g, '').toLowerCase();
const FORBID_TAGS = [
    'script', 'foreignObject', 'foreignobject', 'animate', 'animateMotion', 'animateTransform', 'animateColor', 'set',
    'discard', 'handler', 'listener', 'iframe', 'embed', 'object', 'audio', 'video', 'canvas', 'meta', 'link', 'base',
];
/** Все url(...) в значении безопасны (только #id) и нет CSS-экранирования (\75 rl и т.п.). */
function urlsSafe(v) {
    const re = /url\s*\(\s*(['"]?)(.*?)\1\s*\)/gi;
    let m;
    while ((m = re.exec(v)))
        if (!LOCAL_REF.test(m[2].trim()))
            return false;
    if (/\\[0-9a-f]{1,6}|\\u/i.test(v))
        return false;
    return true;
}
function cleanCss(v, removed, where) {
    const out = [];
    for (const part of v.split(';')) {
        const i = part.indexOf(':');
        if (i < 0)
            continue;
        const prop = part.slice(0, i).trim().toLowerCase();
        const val = part.slice(i + 1).trim();
        const sq = squash(val);
        if (!prop || DANGEROUS.test(sq) || DANGEROUS.test(prop) || ((sq.includes('url(') || val.includes('\\')) && !urlsSafe(val))) {
            removed.push(`style:${prop || '?'} на <${where}> (внешний url/опасное значение)`);
            continue;
        }
        out.push(`${prop}:${val}`);
    }
    return out.join(';');
}
let purifier = null;
let win = null;
/** Список удалённого для текущего вызова (DOMPurify синхронен — гонок нет). */
let current = { removed: [], maxDataUri: 0 };
function getPurifier() {
    if (purifier && win)
        return { P: purifier, w: win };
    win = new JSDOM('').window;
    const P = createDOMPurify(win);
    P.addHook('uponSanitizeAttribute', (node, data) => {
        const el = node;
        const tag = el.localName || el.nodeName.toLowerCase();
        const name = data.attrName.toLowerCase();
        const v = data.attrValue ?? '';
        const sq = squash(v);
        if (name === 'href' || name === 'xlink:href') {
            const t = v.trim();
            const ok = LOCAL_REF.test(t) || (tag === 'image' && DATA_IMAGE.test(t) && t.length <= current.maxDataUri);
            if (!ok) {
                data.keepAttr = false;
                current.removed.push(`@${data.attrName} на <${tag}> (внешняя/недопустимая ссылка)`);
            }
            data.forceKeepAttr = ok ? true : undefined;
            return;
        }
        if (name === 'style') {
            const c = cleanCss(v, current.removed, tag);
            if (!c) {
                data.keepAttr = false;
                return;
            }
            data.attrValue = c;
            return;
        }
        if (DANGEROUS.test(sq) || ((sq.includes('url(') || v.includes('\\')) && !urlsSafe(v))) {
            data.keepAttr = false;
            current.removed.push(`@${data.attrName} на <${tag}> (внешний url/опасное значение)`);
        }
    });
    P.addHook('afterSanitizeElements', (node) => {
        const el = node;
        if (el.nodeType !== 1 || (el.localName || '').toLowerCase() !== 'style')
            return;
        const css = el.textContent ?? '';
        const sq = squash(css);
        if (DANGEROUS.test(sq) || ((sq.includes('url(') || css.includes('\\')) && !urlsSafe(css)) || /<\s*\/?\s*[a-z]/i.test(css)) {
            current.removed.push('<style> (@import/внешний url/опасное содержимое)');
            el.parentNode?.removeChild(el);
        }
    });
    purifier = P;
    return { P, w: win };
}
function decodeText(input) {
    if (typeof input === 'string')
        return input.replace(/^\uFEFF/, '');
    const b = input;
    if (b[0] === 0xff && b[1] === 0xfe)
        return new TextDecoder('utf-16le').decode(b.subarray(2));
    if (b[0] === 0xfe && b[1] === 0xff)
        return new TextDecoder('utf-16be').decode(b.subarray(2));
    return new TextDecoder('utf-8', { fatal: false }).decode(b).replace(/^\uFEFF/, '');
}
/** Убирает пролог до корня: <?xml?>, комментарии, DOCTYPE с внутренним DTD. Возвращает имена объявленных ENTITY. */
function stripProlog(src, removed) {
    let s = src;
    const entities = [];
    const doctype = /<!DOCTYPE/i;
    // DOCTYPE может стоять и не в начале (после комментариев) — сканируем все вхождения до корня <svg
    for (let guard = 0; guard < 16; guard++) {
        const i = s.search(doctype);
        const root = s.search(/<(svg:)?svg[\s>/]/i);
        if (i < 0 || (root >= 0 && root < i))
            break;
        let j = i + 9, depth = 0, q = null;
        for (; j < s.length; j++) {
            const c = s[j];
            if (q) {
                if (c === q)
                    q = null;
                continue;
            }
            if (c === '"' || c === "'")
                q = c;
            else if (c === '[')
                depth++;
            else if (c === ']')
                depth--;
            else if (c === '>' && depth <= 0)
                break;
        }
        const decl = s.slice(i, j + 1);
        for (const m of decl.matchAll(/<!ENTITY\s+%?\s*([\w.:-]+)/gi))
            entities.push(m[1]);
        removed.push(entities.length ? `<!DOCTYPE> с <!ENTITY> (${entities.length})` : '<!DOCTYPE>');
        s = s.slice(0, i) + s.slice(j + 1);
    }
    const root = s.search(/<(svg:)?svg[\s>/]/i);
    if (root < 0)
        throw new AssetError('SVG_INVALID', 'Это не SVG: нет корневого элемента <svg>');
    const before = s.slice(0, root).replace(/<\?[\s\S]*?\?>/g, '').replace(/<!--[\s\S]*?-->/g, '').trim();
    if (before)
        throw new AssetError('SVG_INVALID', 'Это не SVG: перед <svg> есть посторонний текст');
    return { body: s.slice(root), entities };
}
/** Быстрый подсчёт глубины и числа элементов по тексту (до DOM — защита от «огромной вложенности»). */
export function measureSvgStructure(src) {
    let depth = 0, maxDepth = 0, nodes = 0, i = 0;
    const n = src.length;
    while (i < n) {
        const lt = src.indexOf('<', i);
        if (lt < 0)
            break;
        if (src.startsWith('<!--', lt)) {
            const e = src.indexOf('-->', lt + 4);
            i = e < 0 ? n : e + 3;
            continue;
        }
        if (src.startsWith('<![CDATA[', lt)) {
            const e = src.indexOf(']]>', lt + 9);
            i = e < 0 ? n : e + 3;
            continue;
        }
        if (src[lt + 1] === '?' || src[lt + 1] === '!') {
            const e = src.indexOf('>', lt + 2);
            i = e < 0 ? n : e + 1;
            continue;
        }
        if (src[lt + 1] === '/') {
            depth = Math.max(0, depth - 1);
            const e = src.indexOf('>', lt + 2);
            i = e < 0 ? n : e + 1;
            continue;
        }
        if (!/[A-Za-z_:]/.test(src[lt + 1] ?? '')) {
            i = lt + 1;
            continue;
        }
        // открывающий тег: до '>' с учётом кавычек
        let j = lt + 1, q = null;
        for (; j < n; j++) {
            const c = src[j];
            if (q) {
                if (c === q)
                    q = null;
                continue;
            }
            if (c === '"' || c === "'")
                q = c;
            else if (c === '>')
                break;
        }
        nodes++;
        if (src[j - 1] !== '/') {
            depth++;
            if (depth > maxDepth)
                maxDepth = depth;
        }
        i = j + 1;
    }
    return { depth: maxDepth, nodes };
}
const UNIT = { '': 1, px: 1, pt: 4 / 3, pc: 16, mm: 96 / 25.4, cm: 96 / 2.54, in: 96 };
function lengthPx(v) {
    if (!v)
        return 0;
    const m = /^\s*([0-9]*\.?[0-9]+(?:e[-+]?\d+)?)\s*(px|pt|pc|mm|cm|in)?\s*$/i.exec(v);
    return m ? Math.round(Number(m[1]) * (UNIT[(m[2] ?? '').toLowerCase()] ?? 1) * 100) / 100 : 0;
}
export function sanitizeSvg(input, o = {}) {
    const maxBytes = o.maxBytes ?? DEFAULT_LIMITS.svgBytes;
    const byteLen = typeof input === 'string' ? Buffer.byteLength(input, 'utf8') : input.length;
    assertSize(byteLen, maxBytes, 'svg');
    const removed = [];
    const text = decodeText(input);
    let { body, entities } = stripProlog(text, removed);
    if (entities.length) {
        const re = new RegExp(`&(?:${entities.map((e) => e.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')});`, 'g');
        body = body.replace(re, '');
    }
    const st = measureSvgStructure(body);
    const maxDepth = o.maxDepth ?? DEFAULT_LIMITS.svgMaxDepth;
    const maxNodes = o.maxNodes ?? DEFAULT_LIMITS.svgMaxNodes;
    if (st.depth > maxDepth)
        throw new AssetError('SVG_TOO_COMPLEX', `SVG слишком сложный: вложенность больше ${maxDepth}`, { depth: st.depth, limit: maxDepth });
    if (st.nodes > maxNodes)
        throw new AssetError('SVG_TOO_COMPLEX', `SVG слишком сложный: больше ${maxNodes.toLocaleString('ru-RU')} элементов`, { nodes: st.nodes, limit: maxNodes });
    const { P, w } = getPurifier();
    current = { removed, maxDataUri: o.maxDataUri ?? 10 * 1024 * 1024 };
    let frag;
    try {
        frag = P.sanitize(body, {
            USE_PROFILES: { svg: true, svgFilters: true },
            ADD_TAGS: ['use'],
            FORBID_TAGS,
            FORBID_ATTR: ['attributeName', 'begin', 'end', 'dur', 'repeatCount', 'to', 'from', 'by', 'onbegin', 'onend', 'onrepeat'],
            ALLOW_DATA_ATTR: false,
            ALLOW_UNKNOWN_PROTOCOLS: false,
            RETURN_DOM_FRAGMENT: true,
        });
    }
    finally {
        for (const r of P.removed) {
            if (r.element) {
                const nm = r.element.localName ?? r.element.nodeName.toLowerCase();
                if (nm && !['body', 'html', 'head', 'template', '#text'].includes(nm))
                    removed.push(nm.startsWith('#') ? nm : `<${nm}>`);
            }
            else if (r.attribute) {
                const from = r.from?.localName ?? '?';
                const tag = `@${r.attribute.name} на <${from}>`;
                if (!removed.some((x) => x.startsWith(tag)))
                    removed.push(tag);
            }
        }
        current = { removed: [], maxDataUri: 0 };
    }
    const root = Array.from(frag.childNodes).find((n) => n.nodeType === 1);
    if (!root || root.localName !== 'svg' || root.namespaceURI !== SVG_NS)
        throw new AssetError('SVG_INVALID', 'Это не SVG или он повреждён');
    const svg = new w.XMLSerializer().serializeToString(root);
    // Контроль: результат — корректный XML и без запрещённого (защита от регрессий DOMPurify).
    const check = new w.DOMParser().parseFromString(svg, 'image/svg+xml');
    if (check.getElementsByTagName('parsererror').length || check.documentElement?.localName !== 'svg') {
        throw new AssetError('SVG_INVALID', 'SVG повреждён: не удалось собрать безопасную копию');
    }
    if (/<\s*(script|foreignObject)\b|\son[a-z]+\s*=|javascript:/i.test(svg)) {
        throw new AssetError('SVG_INVALID', 'SVG содержит опасные элементы, которые не удалось удалить');
    }
    let width = lengthPx(root.getAttribute('width'));
    let height = lengthPx(root.getAttribute('height'));
    const vb = (root.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number);
    if ((!width || !height) && vb.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0) {
        if (!width && !height) {
            width = vb[2];
            height = vb[3];
        }
        else if (!width)
            width = Math.round((height * vb[2]) / vb[3] * 100) / 100;
        else
            height = Math.round((width * vb[3]) / vb[2] * 100) / 100;
    }
    return { svg, removed: [...new Set(removed)], width, height };
}
/** Заголовки для отдачи санитизированного SVG (PLAN §9.5). */
export const SVG_RESPONSE_HEADERS = Object.freeze({
    'Content-Type': 'image/svg+xml; charset=utf-8',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin',
});
//# sourceMappingURL=svg.js.map