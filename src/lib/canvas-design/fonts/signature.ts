/** Распознавание шрифта по сигнатуре, не по расширению. */

export const FONT_MAX_BYTES = 15 * 1024 * 1024;

export type FontFormat = "ttf" | "otf" | "woff" | "woff2";

export const FONT_CONTENT_TYPE: Record<FontFormat, string> = {
  ttf: "font/ttf",
  otf: "font/otf",
  woff: "font/woff",
  woff2: "font/woff2",
};

export const FONT_CSS_FORMAT: Record<FontFormat, string> = {
  ttf: "truetype",
  otf: "opentype",
  woff: "woff",
  woff2: "woff2",
};

export type FontInspect = { ok: true; format: FontFormat } | { ok: false; error: string; status: 400 | 413 };

/** `byteLength` можно передать больше длины буфера — так тест проверяет лимит без 15 МБ в памяти. */
export function inspectFont(bytes: Uint8Array, byteLength = bytes.byteLength): FontInspect {
  if (byteLength <= 0) return { ok: false, error: "Пустой файл", status: 400 };
  if (byteLength > FONT_MAX_BYTES) return { ok: false, error: "Файл больше 15 МБ", status: 413 };
  const format = detectFontFormat(bytes);
  if (!format) return { ok: false, error: "Это не файл шрифта", status: 400 };
  return { ok: true, format };
}

export function detectFontFormat(bytes: Uint8Array): FontFormat | null {
  if (bytes.length < 4) return null;
  const s = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  if (bytes[0] === 0x00 && bytes[1] === 0x01 && bytes[2] === 0x00 && bytes[3] === 0x00) return "ttf";
  if (s === "true") return "ttf";
  if (s === "OTTO") return "otf";
  if (s === "wOFF") return "woff";
  if (s === "wOF2") return "woff2";
  return null;
}
