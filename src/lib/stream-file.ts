import { createReadStream } from "fs";
import { Readable } from "stream";
import { NextResponse } from "next/server";

/** Отдать файл с диска потоком (без чтения в память), с поддержкой одного Range (перемотка видео до 5 ГБ). */
export function streamFileResponse(abs: string, size: number, headers: Record<string, string>, range: string | null) {
  const base: Record<string, string> = { ...headers, "Accept-Ranges": "bytes" };
  const m = range ? /^bytes=(\d*)-(\d*)$/.exec(range.trim()) : null;
  if (m && (m[1] || m[2])) {
    let start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
    let end = m[1] && m[2] ? Number(m[2]) : size - 1;
    if (!m[1]) end = size - 1;
    if (start >= size || start > end) {
      return new NextResponse(null, { status: 416, headers: { ...base, "Content-Range": `bytes */${size}` } });
    }
    end = Math.min(end, size - 1);
    const body = Readable.toWeb(createReadStream(/* turbopackIgnore: true */ abs, { start, end })) as ReadableStream;
    return new NextResponse(body, { status: 206, headers: { ...base, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(end - start + 1) } });
  }
  const body = Readable.toWeb(createReadStream(/* turbopackIgnore: true */ abs)) as ReadableStream;
  return new NextResponse(body, { status: 200, headers: { ...base, "Content-Length": String(size) } });
}
