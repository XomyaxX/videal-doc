import { inflateSync } from "zlib";
import type { FontFormat } from "./signature";

/**
 * WOFF (zlib) → sfnt. Таблицы name/cmap сохраняются: fontkit subset так не умеет.
 * WOFF2 (brotli + преобразование glyf) здесь не распаковывается — для PDF берём соседний .woff из @fontsource.
 */
export function unpackWoff(buf: Buffer): Buffer {
  if (buf.length < 44 || buf.toString("latin1", 0, 4) !== "wOFF") throw new Error("Файл шрифта повреждён");
  const flavor = buf.readUInt32BE(4);
  const numTables = buf.readUInt16BE(12);
  if (numTables < 1 || 44 + numTables * 20 > buf.length) throw new Error("Файл шрифта повреждён");
  const tables: { tag: number; checksum: number; data: Buffer }[] = [];
  for (let i = 0; i < numTables; i++) {
    const o = 44 + i * 20;
    const tag = buf.readUInt32BE(o);
    const offset = buf.readUInt32BE(o + 4);
    const comp = buf.readUInt32BE(o + 8);
    const orig = buf.readUInt32BE(o + 12);
    const checksum = buf.readUInt32BE(o + 16);
    if (comp > buf.length || offset > buf.length || offset + comp > buf.length || orig > 32 * 1024 * 1024) {
      throw new Error("Файл шрифта повреждён");
    }
    const slice = buf.subarray(offset, offset + comp);
    let data: Buffer;
    if (comp === orig) data = Buffer.from(slice);
    else if (comp < orig) {
      data = inflateSync(slice);
      if (data.length !== orig) throw new Error("Файл шрифта повреждён");
    } else throw new Error("Файл шрифта повреждён");
    tables.push({ tag, checksum, data });
  }
  tables.sort((a, b) => (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0));
  const n = tables.length;
  let entrySelector = 0;
  let searchRange = 1;
  while (searchRange * 2 <= n) {
    searchRange *= 2;
    entrySelector++;
  }
  searchRange *= 16;
  const rangeShift = n * 16 - searchRange;
  let body = 12 + n * 16;
  const placed = tables.map((t) => {
    const at = body;
    body += (t.data.length + 3) & ~3;
    return { ...t, offset: at };
  });
  const out = Buffer.alloc(body);
  out.writeUInt32BE(flavor >>> 0, 0);
  out.writeUInt16BE(n, 4);
  out.writeUInt16BE(searchRange, 6);
  out.writeUInt16BE(entrySelector, 8);
  out.writeUInt16BE(rangeShift, 10);
  placed.forEach((t, i) => {
    const o = 12 + i * 16;
    out.writeUInt32BE(t.tag >>> 0, o);
    out.writeUInt32BE(t.checksum >>> 0, o + 4);
    out.writeUInt32BE(t.offset, o + 8);
    out.writeUInt32BE(t.data.length, o + 12);
    t.data.copy(out, t.offset);
  });
  return out;
}

/** ttf/otf как есть, woff распаковать, woff2 — null (в PDF этот файл не встраиваем). */
export function toSfnt(format: FontFormat | string, bytes: Buffer): Buffer | null {
  if (format === "ttf" || format === "otf") return bytes;
  if (format === "woff") {
    try {
      return unpackWoff(bytes);
    } catch {
      return null;
    }
  }
  return null;
}
