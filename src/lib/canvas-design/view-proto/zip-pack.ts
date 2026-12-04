/**
 * ZIP без сжатия (метод store) и с CRC32. Обычный unzip его открывает.
 * Отдельную зависимость не тянем: в задании fflate разрешён, но не обязателен.
 */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function u16(n: number): number[] {
  return [n & 255, (n >> 8) & 255];
}
function u32(n: number): number[] {
  return [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
}

function concat(parts: Uint8Array[]): Uint8Array {
  let n = 0;
  for (const p of parts) n += p.length;
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

export type ZipEntry = { name: string; data: Uint8Array };

/** Собирает архив. Имена — UTF-8 (флаг 11). Пустое имя заменяется на file. */
export function zipFiles(files: ZipEntry[]): Uint8Array {
  const encoder = new TextEncoder();
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  files.forEach((file, index) => {
    const name = encoder.encode(file.name || `file-${index + 1}`);
    const data = file.data;
    const crc = crc32(data);
    const local = new Uint8Array([
      ...u32(0x04034b50),
      ...u16(20),
      ...u16(0x0800),
      ...u16(0),
      ...u16(0),
      ...u16(0),
      ...u32(crc),
      ...u32(data.length),
      ...u32(data.length),
      ...u16(name.length),
      ...u16(0),
    ]);
    const localAll = concat([local, name, data]);
    locals.push(localAll);
    const central = new Uint8Array([
      ...u32(0x02014b50),
      ...u16(20),
      ...u16(20),
      ...u16(0x0800),
      ...u16(0),
      ...u16(0),
      ...u16(0),
      ...u32(crc),
      ...u32(data.length),
      ...u32(data.length),
      ...u16(name.length),
      ...u16(0),
      ...u16(0),
      ...u16(0),
      ...u16(0),
      ...u32(0),
      ...u32(offset),
    ]);
    centrals.push(concat([central, name]));
    offset += localAll.length;
  });
  const centralAll = concat(centrals);
  const eocd = new Uint8Array([
    ...u32(0x06054b50),
    ...u16(0),
    ...u16(0),
    ...u16(files.length),
    ...u16(files.length),
    ...u32(centralAll.length),
    ...u32(offset),
    ...u16(0),
  ]);
  return concat([...locals, centralAll, eocd]);
}

function findEocd(b: Uint8Array): number {
  const min = Math.max(0, b.length - 22 - 65535);
  for (let i = b.length - 22; i >= min; i--) {
    if (b[i] === 0x50 && b[i + 1] === 0x4b && b[i + 2] === 0x05 && b[i + 3] === 0x06) return i;
  }
  throw new Error("ZIP: нет конца каталога");
}

function readU16(b: Uint8Array, o: number) {
  return b[o] | (b[o + 1] << 8);
}
function readU32(b: Uint8Array, o: number) {
  return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
}

/** Читает архив метода store. Нужен тестам и не тянет распаковщик. */
export function unzipStored(zip: Uint8Array): ZipEntry[] {
  const eocd = findEocd(zip);
  const count = readU16(zip, eocd + 10);
  let p = readU32(zip, eocd + 16);
  const decoder = new TextDecoder();
  const out: ZipEntry[] = [];
  for (let i = 0; i < count; i++) {
    if (readU32(zip, p) !== 0x02014b50) throw new Error("ZIP: битый каталог");
    const method = readU16(zip, p + 10);
    const crc = readU32(zip, p + 16);
    const size = readU32(zip, p + 24);
    const nameLen = readU16(zip, p + 28);
    const extraLen = readU16(zip, p + 30);
    const commentLen = readU16(zip, p + 32);
    const localOff = readU32(zip, p + 42);
    const name = decoder.decode(zip.subarray(p + 46, p + 46 + nameLen));
    if (method !== 0) throw new Error("ZIP: ожидался метод store");
    if (readU32(zip, localOff) !== 0x04034b50) throw new Error("ZIP: битый локальный заголовок");
    const ln = readU16(zip, localOff + 26);
    const le = readU16(zip, localOff + 28);
    const start = localOff + 30 + ln + le;
    const data = zip.subarray(start, start + size);
    if (crc32(data) !== crc) throw new Error(`ZIP: CRC не сошёлся у ${name}`);
    out.push({ name, data });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}
