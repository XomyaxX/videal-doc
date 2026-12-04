export class XmlParseError extends Error {
}
const ENT = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
export function decodeEntities(s) {
    return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (m, e) => {
        if (e[0] === '#') {
            const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
            return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
        }
        return ENT[e] ?? m;
    });
}
export function parseXml(src, limits = { maxDepth: 64, maxElements: 50000 }) {
    let i = 0;
    const len = src.length;
    const root = { name: '#root', attrs: {}, children: [] };
    const stack = [root];
    let count = 0;
    const top = () => stack[stack.length - 1];
    while (i < len) {
        const lt = src.indexOf('<', i);
        if (lt < 0) {
            const t = src.slice(i);
            if (t)
                top().children.push(decodeEntities(t));
            break;
        }
        if (lt > i)
            top().children.push(decodeEntities(src.slice(i, lt)));
        i = lt;
        if (src.startsWith('<!--', i)) {
            const e = src.indexOf('-->', i + 4);
            if (e < 0)
                throw new XmlParseError('Незакрытый комментарий');
            i = e + 3;
            continue;
        }
        if (src.startsWith('<![CDATA[', i)) {
            const e = src.indexOf(']]>', i + 9);
            if (e < 0)
                throw new XmlParseError('Незакрытый CDATA');
            top().children.push(src.slice(i + 9, e));
            i = e + 3;
            continue;
        }
        if (src.startsWith('<!', i))
            throw new XmlParseError('DOCTYPE/ENTITY запрещены');
        if (src.startsWith('<?', i)) {
            const e = src.indexOf('?>', i + 2);
            if (e < 0)
                throw new XmlParseError('Незакрытая инструкция');
            i = e + 2;
            continue;
        }
        if (src[i + 1] === '/') {
            const e = src.indexOf('>', i);
            if (e < 0)
                throw new XmlParseError('Незакрытый тег');
            const name = src.slice(i + 2, e).trim();
            const cur = stack.pop();
            if (!cur || cur === root || cur.name !== name)
                throw new XmlParseError(`Несогласованный закрывающий тег </${name}>`);
            i = e + 1;
            continue;
        }
        // открывающий тег
        const m = /^<([A-Za-z_][\w.:-]*)/.exec(src.slice(i, i + 256));
        if (!m)
            throw new XmlParseError(`Некорректный тег в позиции ${i}`);
        const el = { name: m[1], attrs: {}, children: [] };
        i += m[0].length;
        const attrRe = /\s*([A-Za-z_][\w.:-]*)\s*=\s*("([^"]*)"|'([^']*)')|\s*(\/?)>/y;
        for (;;) {
            attrRe.lastIndex = i;
            const a = attrRe.exec(src);
            if (!a)
                throw new XmlParseError(`Некорректные атрибуты у <${el.name}>`);
            i = attrRe.lastIndex;
            if (a[1]) {
                if (Object.prototype.hasOwnProperty.call(el.attrs, a[1]))
                    throw new XmlParseError(`Повтор атрибута ${a[1]}`);
                el.attrs[a[1]] = decodeEntities(a[3] ?? a[4] ?? '');
                continue;
            }
            if (++count > limits.maxElements)
                throw new XmlParseError('Слишком много элементов');
            top().children.push(el);
            if (a[5] !== '/') {
                stack.push(el);
                if (stack.length - 1 > limits.maxDepth)
                    throw new XmlParseError('Слишком глубокая вложенность');
            }
            break;
        }
    }
    if (stack.length !== 1)
        throw new XmlParseError(`Незакрытый тег <${top().name}>`);
    const els = root.children.filter((c) => typeof c !== 'string');
    if (els.length !== 1)
        throw new XmlParseError('Ожидается ровно один корневой элемент');
    return els[0];
}
import { escapeXml } from '../util/xml.js';
export function serializeXml(el) {
    const a = Object.entries(el.attrs).map(([k, v]) => ` ${k}="${escapeXml(v)}"`).join('');
    if (!el.children.length)
        return `<${el.name}${a}/>`;
    return `<${el.name}${a}>${el.children.map((c) => (typeof c === 'string' ? escapeXml(c) : serializeXml(c))).join('')}</${el.name}>`;
}
//# sourceMappingURL=xml.js.map