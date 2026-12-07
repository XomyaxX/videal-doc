/** Content-Disposition по RFC 6266 / RFC 5987: ASCII-фолбэк + filename*=UTF-8''percent-encoded.
 *  Нужен, потому что undici/Next бросает TypeError (ByteString), если в значении заголовка есть кириллица.
 */
const RU: Record<string, string> = {
  а: "a",
  б: "b",
  в: "v",
  г: "g",
  д: "d",
  е: "e",
  ё: "yo",
  ж: "zh",
  з: "z",
  и: "i",
  й: "y",
  к: "k",
  л: "l",
  м: "m",
  н: "n",
  о: "o",
  п: "p",
  р: "r",
  с: "s",
  т: "t",
  у: "u",
  ф: "f",
  х: "h",
  ц: "ts",
  ч: "ch",
  ш: "sh",
  щ: "shch",
  ъ: "",
  ы: "y",
  ь: "",
  э: "e",
  ю: "yu",
  я: "ya",
};

export function transliterateRu(input: string): string {
  let out = "";
  for (const ch of input) {
    const lower = ch.toLowerCase();
    const rep = RU[lower];
    if (rep === undefined) {
      out += ch;
      continue;
    }
    if (ch !== lower && rep.length) out += rep[0].toUpperCase() + rep.slice(1);
    else out += rep;
  }
  return out;
}

/** Имя для параметра filename="…": только ASCII, без кавычек и обратных слэшей. */
export function asciiFilename(name: string): string {
  const cleaned = transliterateRu(name)
    .replace(/["\\]/g, "_")
    .replace(/[^\x20-\x7E]/g, "_")
    .replace(/[ _]+/g, "_")
    .replace(/^[ ._]+|[ ._]+$/g, "");
  return cleaned || "download";
}

function encodeRfc5987(value: string): string {
  return encodeURIComponent(value).replace(/['()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
}

/** Значение заголовка Content-Disposition: всегда ByteString-safe (коды ≤ 127). */
export function contentDisposition(filename: string, type: "attachment" | "inline" = "attachment"): string {
  const ascii = asciiFilename(filename);
  return `${type}; filename="${ascii}"; filename*=UTF-8''${encodeRfc5987(filename)}`;
}

export function isHeaderByteString(value: string): boolean {
  for (let i = 0; i < value.length; i++) if (value.charCodeAt(i) > 255) return false;
  return true;
}
