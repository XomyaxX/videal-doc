/**
 * Сборка TrueType (glyf) для PDF из готовых шрифтов через fontkit (QA T-KA1B P1-2, P1-3).
 *  - Подмножества @fontsource (latin, latin-ext, cyrillic, cyrillic-ext) → один TTF: jsPDF берёт одно
 *    начертание на семейство, и раньше в PDF уходил только латинский кусок — кириллица пропадала.
 *  - OTF с CFF-контурами → TTF: jsPDF умеет встраивать только glyf, CFF превращался в мусор.
 *    Кубические кривые приближаются квадратичными с ошибкой ≤ 1 ед. em.
 * Хинтинг, кернинг и OpenType-фичи не переносятся (PDF-текст рисуется по advance, как и раньше).
 */
import { create as fontkitCreate } from "fontkit";

type Cmd = { command: string; args: number[] };
type KGlyph = { id: number; advanceWidth: number; path: { commands: Cmd[] } };
type KFont = {
  unitsPerEm: number;
  ascent: number;
  descent: number;
  lineGap: number;
  capHeight?: number;
  xHeight?: number;
  italicAngle?: number;
  underlinePosition?: number;
  underlineThickness?: number;
  characterSet: number[];
  glyphForCodePoint(cp: number): KGlyph;
  getGlyph(id: number): KGlyph;
  "OS/2"?: { usWeightClass?: number; fsSelection?: { italic?: boolean; bold?: boolean } };
  post?: { isFixedPitch?: number };
};

export type SfntBuildMeta = { family: string; weight: number; italic: boolean };

type Pt = { x: number; y: number; on: boolean };
type Outline = { contours: Pt[][]; advance: number };

const r = (v: number) => Math.round(v);

/** Кубическая Безье → квадратичные куски (по ошибке приближения). */
function cubicToQuads(p0: [number, number], c1: [number, number], c2: [number, number], p3: [number, number]): Array<[[number, number], [number, number]]> {
  const ex = p3[0] - 3 * c2[0] + 3 * c1[0] - p0[0];
  const ey = p3[1] - 3 * c2[1] + 3 * c1[1] - p0[1];
  const err = (Math.sqrt(3) / 36) * Math.hypot(ex, ey);
  const n = Math.max(1, Math.min(16, Math.ceil(Math.cbrt(err / 0.5))));
  const at = (t: number): [number, number] => {
    const u = 1 - t;
    return [
      u * u * u * p0[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * p3[0],
      u * u * u * p0[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * p3[1],
    ];
  };
  const d = (t: number): [number, number] => {
    const u = 1 - t;
    return [
      3 * u * u * (c1[0] - p0[0]) + 6 * u * t * (c2[0] - c1[0]) + 3 * t * t * (p3[0] - c2[0]),
      3 * u * u * (c1[1] - p0[1]) + 6 * u * t * (c2[1] - c1[1]) + 3 * t * t * (p3[1] - c2[1]),
    ];
  };
  const out: Array<[[number, number], [number, number]]> = [];
  for (let i = 0; i < n; i++) {
    const t0 = i / n;
    const t1 = (i + 1) / n;
    const a = at(t0);
    const b = at(t1);
    const da = d(t0).map((v) => v / n) as [number, number];
    const db = d(t1).map((v) => v / n) as [number, number];
    // контрольная точка: пересечение касательных ≈ среднее двух оценок (устойчиво при параллельных касательных)
    const q: [number, number] = [(a[0] + da[0] / 2 + b[0] - db[0] / 2) / 2, (a[1] + da[1] / 2 + b[1] - db[1] / 2) / 2];
    out.push([q, b]);
  }
  return out;
}

export function outlineOf(g: KGlyph): Outline {
  const contours: Pt[][] = [];
  let cur: Pt[] | null = null;
  let last: [number, number] = [0, 0];
  const push = (p: Pt) => {
    if (!cur) return;
    const prev = cur[cur.length - 1];
    if (prev && prev.x === p.x && prev.y === p.y && prev.on === p.on) return;
    cur.push(p);
  };
  const close = () => {
    if (cur && cur.length) {
      const f = cur[0];
      const l = cur[cur.length - 1];
      if (cur.length > 1 && l.on && f.on && l.x === f.x && l.y === f.y) cur.pop();
      if (cur.length >= 2) contours.push(cur);
    }
    cur = null;
  };
  for (const c of g.path?.commands ?? []) {
    const a = c.args;
    switch (c.command) {
      case "moveTo":
        close();
        cur = [];
        push({ x: r(a[0]), y: r(a[1]), on: true });
        last = [a[0], a[1]];
        break;
      case "lineTo":
        push({ x: r(a[0]), y: r(a[1]), on: true });
        last = [a[0], a[1]];
        break;
      case "quadraticCurveTo":
        push({ x: r(a[0]), y: r(a[1]), on: false });
        push({ x: r(a[2]), y: r(a[3]), on: true });
        last = [a[2], a[3]];
        break;
      case "bezierCurveTo":
        for (const [q, p] of cubicToQuads(last, [a[0], a[1]], [a[2], a[3]], [a[4], a[5]])) {
          push({ x: r(q[0]), y: r(q[1]), on: false });
          push({ x: r(p[0]), y: r(p[1]), on: true });
        }
        last = [a[4], a[5]];
        break;
      case "closePath":
        close();
        break;
    }
  }
  close();
  return { contours, advance: Math.max(0, r(g.advanceWidth || 0)) };
}

function encodeGlyph(o: Outline): { data: Buffer; xMin: number; yMin: number; xMax: number; yMax: number; points: number } {
  const pts = o.contours.flat();
  if (!pts.length) return { data: Buffer.alloc(0), xMin: 0, yMin: 0, xMax: 0, yMax: 0, points: 0 };
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const xMin = Math.min(...xs), xMax = Math.max(...xs), yMin = Math.min(...ys), yMax = Math.max(...ys);
  const n = pts.length;
  const len = 10 + o.contours.length * 2 + 2 + n + n * 4;
  const b = Buffer.alloc(len + (len % 2));
  let p = 0;
  b.writeInt16BE(o.contours.length, p); p += 2;
  b.writeInt16BE(xMin, p); p += 2;
  b.writeInt16BE(yMin, p); p += 2;
  b.writeInt16BE(xMax, p); p += 2;
  b.writeInt16BE(yMax, p); p += 2;
  let end = -1;
  for (const c of o.contours) {
    end += c.length;
    b.writeUInt16BE(end, p); p += 2;
  }
  b.writeUInt16BE(0, p); p += 2; // instructionLength
  for (const pt of pts) b.writeUInt8(pt.on ? 1 : 0, p++); // x/y — int16-дельты без сжатия
  let px = 0;
  for (const pt of pts) { b.writeInt16BE(pt.x - px, p); p += 2; px = pt.x; }
  let py = 0;
  for (const pt of pts) { b.writeInt16BE(pt.y - py, p); p += 2; py = pt.y; }
  return { data: b, xMin, yMin, xMax, yMax, points: n };
}

function utf16be(s: string) {
  const b = Buffer.alloc(s.length * 2);
  for (let i = 0; i < s.length; i++) b.writeUInt16BE(s.charCodeAt(i), i * 2);
  return b;
}

function nameTable(meta: SfntBuildMeta) {
  const sub = meta.weight >= 700 ? (meta.italic ? "Bold Italic" : "Bold") : meta.italic ? "Italic" : "Regular";
  const ps = `${meta.family}-${meta.weight}${meta.italic ? "i" : ""}`.replace(/[^A-Za-z0-9-]/g, "").slice(0, 60) || "VidealFont";
  const recs: Array<[number, string]> = [[1, meta.family], [2, sub], [3, `${ps};videal-pdf`], [4, `${meta.family} ${sub}`], [6, ps]];
  const strs = recs.map(([, s]) => utf16be(s));
  const head = Buffer.alloc(6 + recs.length * 12);
  head.writeUInt16BE(0, 0);
  head.writeUInt16BE(recs.length, 2);
  head.writeUInt16BE(6 + recs.length * 12, 4);
  let off = 0;
  recs.forEach(([id], i) => {
    const o = 6 + i * 12;
    head.writeUInt16BE(3, o);
    head.writeUInt16BE(1, o + 2);
    head.writeUInt16BE(0x409, o + 4);
    head.writeUInt16BE(id, o + 6);
    head.writeUInt16BE(strs[i].length, o + 8);
    head.writeUInt16BE(off, o + 10);
    off += strs[i].length;
  });
  return Buffer.concat([head, ...strs]);
}

function cmapTable(map: Array<[number, number]>) {
  const bmp = map.filter(([cp]) => cp <= 0xfffe);
  // формат 4: сегменты с постоянной дельтой
  const segs: Array<{ start: number; end: number; delta: number }> = [];
  for (const [cp, gid] of bmp) {
    const s = segs[segs.length - 1];
    if (s && s.end === cp - 1 && gid - cp === s.delta) s.end = cp;
    else segs.push({ start: cp, end: cp, delta: gid - cp });
  }
  segs.push({ start: 0xffff, end: 0xffff, delta: 1 });
  const segX2 = segs.length * 2;
  let sr = 1, es = 0;
  while (sr * 2 <= segs.length) { sr *= 2; es++; }
  const f4 = Buffer.alloc(16 + segs.length * 8);
  f4.writeUInt16BE(4, 0);
  f4.writeUInt16BE(f4.length, 2);
  f4.writeUInt16BE(0, 4);
  f4.writeUInt16BE(segX2, 6);
  f4.writeUInt16BE(sr * 2, 8);
  f4.writeUInt16BE(es, 10);
  f4.writeUInt16BE(segX2 - sr * 2, 12);
  segs.forEach((s, i) => {
    f4.writeUInt16BE(s.end, 14 + i * 2);
    f4.writeUInt16BE(s.start, 16 + segX2 + i * 2);
    f4.writeUInt16BE((s.delta + 0x10000) & 0xffff, 16 + segX2 * 2 + i * 2);
    f4.writeUInt16BE(0, 16 + segX2 * 3 + i * 2);
  });
  const astral = map.filter(([cp]) => cp > 0xffff);
  const groups: Array<[number, number, number]> = [];
  for (const [cp, gid] of map) {
    const g = groups[groups.length - 1];
    if (g && g[1] === cp - 1 && g[2] + (cp - g[0]) === gid) g[1] = cp;
    else groups.push([cp, cp, gid]);
  }
  const f12 = astral.length ? Buffer.alloc(16 + groups.length * 12) : null;
  if (f12) {
    f12.writeUInt16BE(12, 0);
    f12.writeUInt32BE(f12.length, 4);
    f12.writeUInt32BE(groups.length, 12);
    groups.forEach(([s, e, g], i) => {
      f12.writeUInt32BE(s, 16 + i * 12);
      f12.writeUInt32BE(e, 20 + i * 12);
      f12.writeUInt32BE(g, 24 + i * 12);
    });
  }
  const n = f12 ? 2 : 1;
  const head = Buffer.alloc(4 + n * 8);
  head.writeUInt16BE(0, 0);
  head.writeUInt16BE(n, 2);
  head.writeUInt16BE(3, 4);
  head.writeUInt16BE(1, 6);
  head.writeUInt32BE(head.length, 8);
  if (f12) {
    head.writeUInt16BE(3, 12);
    head.writeUInt16BE(10, 14);
    head.writeUInt32BE(head.length + f4.length, 16);
  }
  return Buffer.concat(f12 ? [head, f4, f12] : [head, f4]);
}

function checksum(b: Buffer) {
  const p = Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)]);
  let s = 0;
  for (let i = 0; i < p.length; i += 4) s = (s + p.readUInt32BE(i)) >>> 0;
  return s;
}

function assemble(tables: Record<string, Buffer>) {
  const tags = Object.keys(tables).sort();
  const n = tags.length;
  let sr = 1, es = 0;
  while (sr * 2 <= n) { sr *= 2; es++; }
  const dir = Buffer.alloc(12 + n * 16);
  dir.writeUInt32BE(0x00010000, 0);
  dir.writeUInt16BE(n, 4);
  dir.writeUInt16BE(sr * 16, 6);
  dir.writeUInt16BE(es, 8);
  dir.writeUInt16BE(n * 16 - sr * 16, 10);
  let off = dir.length;
  const bodies: Buffer[] = [];
  tags.forEach((tag, i) => {
    const t = tables[tag];
    const o = 12 + i * 16;
    dir.write(tag, o, 4, "latin1");
    dir.writeUInt32BE(checksum(t), o + 4);
    dir.writeUInt32BE(off, o + 8);
    dir.writeUInt32BE(t.length, o + 12);
    const padded = Buffer.concat([t, Buffer.alloc((4 - (t.length % 4)) % 4)]);
    bodies.push(padded);
    off += padded.length;
  });
  const font = Buffer.concat([dir, ...bodies]);
  const headIdx = tags.indexOf("head");
  const headOff = dir.readUInt32BE(12 + headIdx * 16 + 8);
  font.writeUInt32BE((0xb1b0afba - checksum(font)) >>> 0, headOff + 8);
  return font;
}

/**
 * Один TTF из нескольких шрифтов (подмножества одного семейства или один CFF-шрифт).
 * Символ берётся из первого шрифта, где он есть. Бросает, если ни одного глифа не вышло.
 */
export function buildTtf(sources: Buffer[], meta: SfntBuildMeta): Buffer {
  const fonts = sources.map((b) => fontkitCreate(b) as unknown as KFont);
  if (!fonts.length) throw new Error("нет шрифтов");
  const base = fonts[0];
  const upm = base.unitsPerEm || 1000;
  const scaleOf = (f: KFont) => upm / (f.unitsPerEm || upm);
  const glyphs: Array<{ enc: ReturnType<typeof encodeGlyph>; advance: number }> = [];
  const notdef = outlineOf(base.getGlyph(0));
  glyphs.push({ enc: encodeGlyph(notdef), advance: notdef.advance || Math.round(upm / 2) });
  const seen = new Map<string, number>();
  const cmap = new Map<number, number>();
  fonts.forEach((f, fi) => {
    const k = scaleOf(f);
    for (const cp of [...f.characterSet].sort((a, b) => a - b)) {
      if (cmap.has(cp) || cp < 0x20 || (cp >= 0xd800 && cp <= 0xdfff)) continue;
      const g = f.glyphForCodePoint(cp);
      if (!g || g.id === 0) continue;
      const key = `${fi}:${g.id}`;
      let gid = seen.get(key);
      if (gid == null) {
        const o = outlineOf(g);
        if (k !== 1) for (const c of o.contours) for (const p of c) { p.x = r(p.x * k); p.y = r(p.y * k); }
        gid = glyphs.length;
        glyphs.push({ enc: encodeGlyph(o), advance: r(o.advance * k) });
        seen.set(key, gid);
      }
      cmap.set(cp, gid);
    }
  });
  if (glyphs.length < 2 || !cmap.size) throw new Error("в шрифте нет символов");
  if (glyphs.length > 65535) throw new Error("слишком много глифов");

  const glyfParts: Buffer[] = [];
  const loca = Buffer.alloc((glyphs.length + 1) * 4);
  let off = 0;
  let maxPoints = 0, maxContours = 0;
  let xMin = 0, yMin = 0, xMax = 0, yMax = 0, anyBox = false;
  let advMax = 0, minLsb = 0, minRsb = 0, maxExt = 0;
  const hmtx = Buffer.alloc(glyphs.length * 4);
  glyphs.forEach((g, i) => {
    loca.writeUInt32BE(off, i * 4);
    glyfParts.push(g.enc.data);
    off += g.enc.data.length;
    maxPoints = Math.max(maxPoints, g.enc.points);
    maxContours = Math.max(maxContours, g.enc.data.length ? g.enc.data.readInt16BE(0) : 0);
    hmtx.writeUInt16BE(Math.min(65535, g.advance), i * 4);
    hmtx.writeInt16BE(g.enc.data.length ? g.enc.xMin : 0, i * 4 + 2);
    advMax = Math.max(advMax, g.advance);
    if (g.enc.data.length) {
      if (!anyBox) { xMin = g.enc.xMin; yMin = g.enc.yMin; xMax = g.enc.xMax; yMax = g.enc.yMax; minLsb = g.enc.xMin; minRsb = g.advance - g.enc.xMax; anyBox = true; }
      xMin = Math.min(xMin, g.enc.xMin); yMin = Math.min(yMin, g.enc.yMin); xMax = Math.max(xMax, g.enc.xMax); yMax = Math.max(yMax, g.enc.yMax);
      minLsb = Math.min(minLsb, g.enc.xMin); minRsb = Math.min(minRsb, g.advance - g.enc.xMax); maxExt = Math.max(maxExt, g.enc.xMax);
    }
  });
  loca.writeUInt32BE(off, glyphs.length * 4);
  const bold = meta.weight >= 700;

  const head = Buffer.alloc(54);
  head.writeUInt32BE(0x00010000, 0);
  head.writeUInt32BE(0x00010000, 4);
  head.writeUInt32BE(0x5f0f3cf5, 12);
  head.writeUInt16BE(0x000b, 16);
  head.writeUInt16BE(upm, 18);
  head.writeInt16BE(xMin, 36); head.writeInt16BE(yMin, 38); head.writeInt16BE(xMax, 40); head.writeInt16BE(yMax, 42);
  head.writeUInt16BE((bold ? 1 : 0) | (meta.italic ? 2 : 0), 44);
  head.writeUInt16BE(8, 46);
  head.writeInt16BE(2, 48);
  head.writeInt16BE(1, 50); // indexToLocFormat: long
  head.writeInt16BE(0, 52);

  const asc = r(base.ascent * scaleOf(base)), desc = r(base.descent * scaleOf(base)), gap = r((base.lineGap || 0) * scaleOf(base));
  const hhea = Buffer.alloc(36);
  hhea.writeUInt32BE(0x00010000, 0);
  hhea.writeInt16BE(asc, 4); hhea.writeInt16BE(desc, 6); hhea.writeInt16BE(gap, 8);
  hhea.writeUInt16BE(advMax, 10); hhea.writeInt16BE(minLsb, 12); hhea.writeInt16BE(minRsb, 14); hhea.writeInt16BE(maxExt, 16);
  hhea.writeInt16BE(1, 18);
  hhea.writeUInt16BE(glyphs.length, 34);

  const maxp = Buffer.alloc(32);
  maxp.writeUInt32BE(0x00010000, 0);
  maxp.writeUInt16BE(glyphs.length, 4);
  maxp.writeUInt16BE(maxPoints, 6);
  maxp.writeUInt16BE(maxContours, 8);
  maxp.writeUInt16BE(2, 14); // maxZones

  const cps = [...cmap.keys()].sort((a, b) => a - b);
  const os2 = Buffer.alloc(96);
  const avg = r(glyphs.reduce((s, g) => s + g.advance, 0) / glyphs.length);
  os2.writeUInt16BE(4, 0);
  os2.writeInt16BE(avg, 2);
  os2.writeUInt16BE(Math.max(1, Math.min(1000, meta.weight || 400)), 4);
  os2.writeUInt16BE(5, 6);
  os2.writeUInt16BE(0, 8); // fsType: встраивание разрешено
  const sub = r(upm * 0.65), off2 = r(upm * 0.14);
  os2.writeInt16BE(sub, 10); os2.writeInt16BE(sub, 12); os2.writeInt16BE(0, 14); os2.writeInt16BE(off2, 16);
  os2.writeInt16BE(sub, 18); os2.writeInt16BE(sub, 20); os2.writeInt16BE(0, 22); os2.writeInt16BE(r(upm * 0.48), 24);
  os2.writeInt16BE(r(upm * 0.05), 26); os2.writeInt16BE(r(upm * 0.26), 28);
  os2.writeUInt32BE(0x00000203, 42); // Basic Latin, Latin-1, Cyrillic (бит 9)
  os2.writeUInt32BE(0, 46); os2.writeUInt32BE(0, 50); os2.writeUInt32BE(0, 54);
  os2.write("VDLD", 58, 4, "latin1");
  os2.writeUInt16BE((meta.italic ? 0x01 : 0) | (bold ? 0x20 : 0) | (!meta.italic && !bold ? 0x40 : 0), 62);
  os2.writeUInt16BE(Math.min(0xffff, cps[0]), 64);
  os2.writeUInt16BE(Math.min(0xffff, cps[cps.length - 1]), 66);
  os2.writeInt16BE(asc, 68); os2.writeInt16BE(desc, 70); os2.writeInt16BE(gap, 72);
  os2.writeUInt16BE(Math.max(0, Math.max(asc, yMax)), 74); os2.writeUInt16BE(Math.max(0, Math.max(-desc, -yMin)), 76);
  os2.writeUInt32BE((1 << 0) | (1 << 2), 78); // cp1252 + cp1251
  os2.writeInt16BE(r((base.xHeight || upm * 0.5) * scaleOf(base)), 86);
  os2.writeInt16BE(r((base.capHeight || upm * 0.7) * scaleOf(base)), 88);
  os2.writeUInt16BE(32, 92);

  const post = Buffer.alloc(32);
  post.writeUInt32BE(0x00030000, 0);
  post.writeInt32BE(Math.round((base.italicAngle || 0) * 65536), 4);
  post.writeInt16BE(r((base.underlinePosition ?? -upm * 0.1) * scaleOf(base)), 8);
  post.writeInt16BE(r((base.underlineThickness ?? upm * 0.05) * scaleOf(base)), 10);
  post.writeUInt32BE(base.post?.isFixedPitch ? 1 : 0, 12);

  return assemble({
    "OS/2": os2,
    cmap: cmapTable(cps.map((cp) => [cp, cmap.get(cp)!])),
    glyf: Buffer.concat(glyfParts),
    head,
    hhea,
    hmtx,
    loca,
    maxp,
    name: nameTable(meta),
    post,
  });
}

/** Шрифт с CFF-контурами (sfnt 'OTTO'). */
export function isCffSfnt(b: Buffer) {
  return b.length >= 4 && b.toString("latin1", 0, 4) === "OTTO";
}
