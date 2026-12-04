const EXT = {
    'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif',
    'image/heic': '.heic', 'image/heif': '.heif', 'image/svg+xml': '.svg', 'video/mp4': '.mp4',
    'video/webm': '.webm', 'video/quicktime': '.mov', 'image/avif': '.avif', 'video/x-matroska': '.mkv',
};
const EXT_ALIASES = {
    'image/jpeg': ['.jpg', '.jpeg', '.jpe', '.jfif'],
    'image/heic': ['.heic', '.heif', '.hif'],
    'image/heif': ['.heic', '.heif', '.hif'],
    'video/mp4': ['.mp4', '.m4v'],
};
const ascii = (b, s, e) => {
    let out = '';
    for (let i = s; i < Math.min(e, b.length); i++)
        out += String.fromCharCode(b[i]);
    return out;
};
const startsWith = (b, sig, at = 0) => sig.every((v, i) => b[at + i] === v);
const HEIC_BRANDS = new Set(['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'hevm', 'hevs']);
const MP4_BRANDS = /^(isom|iso[2-9]|mp41|mp42|mp71|avc1|dash|M4V |M4VH|M4VP|f4v |MSNV|NDAS|3gp[4-9]|3g2[a-c]|mmp4)$/;
function ftyp(b) {
    if (b.length < 16 || ascii(b, 4, 8) !== 'ftyp')
        return null;
    const size = ((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0;
    const end = Math.min(b.length, size >= 16 && size <= 4096 ? size : 64);
    const compat = [];
    for (let i = 16; i + 4 <= end; i += 4)
        compat.push(ascii(b, i, i + 4));
    return { major: ascii(b, 8, 12), compat };
}
/** EBML: DocType «webm» или «matroska» в первых байтах. */
function ebmlDocType(b) {
    if (!startsWith(b, [0x1a, 0x45, 0xdf, 0xa3]))
        return null;
    const head = ascii(b, 0, Math.min(b.length, 64));
    if (head.includes('webm'))
        return 'webm';
    if (head.includes('matroska'))
        return 'matroska';
    return 'ebml';
}
/** Текст SVG: BOM (UTF-8/UTF-16), пробелы, <?xml ?>, комментарии, DOCTYPE — затем <svg. */
export function looksLikeSvg(b) {
    const text = decodeHead(b, 4096);
    if (text === null)
        return false;
    let s = text.replace(/^\uFEFF/, '');
    for (let guard = 0; guard < 64; guard++) {
        s = s.replace(/^\s+/, '');
        if (s.startsWith('<?')) {
            const i = s.indexOf('?>');
            if (i < 0)
                return false;
            s = s.slice(i + 2);
            continue;
        }
        if (s.startsWith('<!--')) {
            const i = s.indexOf('-->');
            if (i < 0)
                return false;
            s = s.slice(i + 3);
            continue;
        }
        if (/^<!DOCTYPE/i.test(s)) {
            // внутренний DTD может быть длинным (entity bomb) — достаточно увидеть начало
            const i = s.search(/\]\s*>|^<!DOCTYPE[^[>]*>/i);
            if (i < 0)
                return /^<!DOCTYPE\s+svg/i.test(s);
            s = s.slice(s.indexOf('>', i) + 1);
            continue;
        }
        break;
    }
    return /^<(svg:)?svg[\s>/]/i.test(s);
}
function decodeHead(b, n) {
    const head = b.subarray(0, n);
    try {
        if (startsWith(head, [0xff, 0xfe]))
            return new TextDecoder('utf-16le').decode(head);
        if (startsWith(head, [0xfe, 0xff]))
            return new TextDecoder('utf-16be').decode(head);
        return new TextDecoder('utf-8', { fatal: false }).decode(head);
    }
    catch {
        return null;
    }
}
function contentMime(b) {
    if (b.length >= 3 && startsWith(b, [0xff, 0xd8, 0xff]))
        return { mime: 'image/jpeg', kind: 'image' };
    if (startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
        return { mime: 'image/png', kind: 'image' };
    if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP')
        return { mime: 'image/webp', kind: 'image' };
    const g = ascii(b, 0, 6);
    if (g === 'GIF87a' || g === 'GIF89a')
        return { mime: 'image/gif', kind: 'gif' };
    const f = ftyp(b);
    if (f) {
        const brands = [f.major, ...f.compat];
        if (HEIC_BRANDS.has(f.major))
            return { mime: 'image/heic', kind: 'heic' };
        if (f.major === 'avif' || f.major === 'avis')
            return { mime: 'image/avif', kind: null };
        if (f.major === 'mif1' || f.major === 'msf1') {
            if (brands.some((x) => x === 'avif' || x === 'avis'))
                return { mime: 'image/avif', kind: null };
            return { mime: 'image/heif', kind: 'heic' }; // mif1 без avif — HEIF (обычно HEVC), BRIEF: ftypheic|heix|mif1
        }
        // QuickTime / .mov (часто H.264). Раньше kind:null — конвейер отвергал бренд qt  даже при H.264.
        if (f.major === 'qt  ')
            return { mime: 'video/quicktime', kind: 'video' };
        if (MP4_BRANDS.test(f.major) || brands.some((x) => MP4_BRANDS.test(x)))
            return { mime: 'video/mp4', kind: 'video' };
        return null;
    }
    const e = ebmlDocType(b);
    if (e === 'webm')
        return { mime: 'video/webm', kind: 'video' };
    if (e)
        return { mime: 'video/x-matroska', kind: null };
    if (looksLikeSvg(b))
        return { mime: 'image/svg+xml', kind: 'svg' };
    return null;
}
function extOf(name) {
    const base = (name || '').split(/[\\/]/).pop() ?? '';
    const i = base.lastIndexOf('.');
    return i > 0 ? base.slice(i).toLowerCase() : '';
}
/**
 * sniffMedia(buf, name) — тип по магическим байтам. SVG определяется по тексту и окончательно
 * принимается только после sanitizeSvg (BRIEF).
 */
export function sniffMedia(buf, name = '') {
    const c = contentMime(buf);
    const ext = extOf(name);
    if (!c)
        return { mime: null, kind: null, ext: null, extMismatch: false };
    const ok = EXT_ALIASES[c.mime] ?? [EXT[c.mime]];
    return { mime: c.mime, kind: c.kind, ext: EXT[c.mime] ?? null, extMismatch: !!ext && !ok.includes(ext) };
}
/** Безопасное имя файла с каноническим расширением по содержимому: «photo.png» (JPEG) → «photo.jpg». */
export function canonicalName(name, mime, fallback = 'file') {
    const base = (name || '').split(/[\\/]/).pop() ?? '';
    const stem = base.replace(/\.[^.]+$/, '').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/\.\./g, '_').replace(/^\.+/, '').trim().slice(0, 80) || fallback;
    return `${stem}${EXT[mime] ?? ''}`;
}
//# sourceMappingURL=sniff.js.map