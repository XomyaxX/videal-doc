import { createDecipheriv } from "crypto";
import { createReadStream } from "fs";
import { Readable, Transform } from "stream";

/**
 * Потоковая расшифровка вложений чата (AES-256-GCM, iv 12 байт + tag 16 байт в base64, как encryptFileDisk).
 * Целиком — GCM с проверкой тега в конце потока (подмена → обрыв ответа). Диапазон (Range) — тот же ключевой поток через AES-256-CTR:
 * у GCM с 96-битным IV блок k шифруется счётчиком IV‖(2+k), поэтому кусок файла расшифровывается без чтения начала (тег для Range не проверяется).
 */
function unpack(ivB64: string) {
  const packed = Buffer.from(ivB64, "base64");
  return { iv: packed.subarray(0, 12), tag: packed.subarray(12, 28) };
}

export function decryptBlobStream(dek: Buffer, ivB64: string, abs: string): Readable {
  const { iv, tag } = unpack(ivB64);
  const d = createDecipheriv("aes-256-gcm", dek, iv);
  d.setAuthTag(tag);
  const src = createReadStream(/* turbopackIgnore: true */ abs);
  src.on("error", (e) => d.destroy(e));
  return src.pipe(d);
}

export function decryptBlobRange(dek: Buffer, ivB64: string, abs: string, start: number, end: number): Readable {
  const { iv } = unpack(ivB64);
  const block = Math.floor(start / 16);
  const counter = Buffer.alloc(16);
  iv.copy(counter, 0, 0, 12);
  counter.writeUInt32BE((2 + block) >>> 0, 12);
  const d = createDecipheriv("aes-256-ctr", dek, counter);
  let skip = start - block * 16;
  const trim = new Transform({
    transform(chunk: Buffer, _e, cb) {
      if (skip > 0) {
        const n = Math.min(skip, chunk.length);
        skip -= n;
        chunk = chunk.subarray(n);
      }
      cb(null, chunk);
    },
  });
  const src = createReadStream(/* turbopackIgnore: true */ abs, { start: block * 16, end });
  src.on("error", (e) => trim.destroy(e));
  return src.pipe(d).pipe(trim);
}

/** Разбор одного диапазона Range (как stream-file.ts). null — без Range; "bad" — 416. */
export function parseRange(range: string | null, size: number): { start: number; end: number } | null | "bad" {
  const m = range ? /^bytes=(\d*)-(\d*)$/.exec(range.trim()) : null;
  if (!m || !(m[1] || m[2])) return null;
  let start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  let end = m[1] && m[2] ? Number(m[2]) : size - 1;
  if (!m[1]) end = size - 1;
  if (start >= size || start > end) return "bad";
  end = Math.min(end, size - 1);
  start = Math.max(0, start);
  return { start, end };
}

export function toWeb(r: Readable) {
  return Readable.toWeb(r) as ReadableStream;
}
