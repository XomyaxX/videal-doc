import { FONT_CONTENT_TYPE, FONT_CSS_FORMAT, type FontFormat } from "./signature";
import type { FontStyleName } from "./types";

export function cssFamily(name: string): string {
  return `"${name.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

export function bytesToBase64(bytes: Uint8Array): string {
  const Buf = (globalThis as { Buffer?: { from(data: Uint8Array): { toString(enc: "base64"): string } } }).Buffer;
  if (Buf) return Buf.from(bytes).toString("base64");
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    const slice = bytes.subarray(i, i + chunk);
    for (let j = 0; j < slice.length; j++) bin += String.fromCharCode(slice[j]);
  }
  return btoa(bin);
}

export function fontFaceRule(o: {
  family: string;
  weight: number;
  style: FontStyleName;
  bytes: Uint8Array;
  format: FontFormat;
  unicodeRange?: string;
}): string {
  const range = o.unicodeRange ? `\n  unicode-range: ${o.unicodeRange};` : "";
  const b64 = bytesToBase64(o.bytes);
  return `@font-face {\n  font-family: ${cssFamily(o.family)};\n  font-style: ${o.style};\n  font-weight: ${o.weight};\n  font-display: swap;\n  src: url("data:${FONT_CONTENT_TYPE[o.format]};base64,${b64}") format("${FONT_CSS_FORMAT[o.format]}");${range}\n}`;
}

/** Вставить CSS в `<defs>` или сразу после открывающего `<svg>`. Пустой css не трогает документ. */
export function embedFontFacesInSvg(svg: string, css: string, comment = ""): string {
  const body = `${comment}${css.trim() ? `<style type="text/css"><![CDATA[\n${css.trim()}\n]]></style>` : ""}`;
  if (!body) return svg;
  if (svg.includes("<defs>")) return svg.replace("<defs>", `<defs>${body}`);
  return svg.replace(/<svg\b[^>]*>/, (m) => `${m}${body}`);
}

export function substitutionComment(requested: string, used: string): string {
  const safe = (s: string) => s.replace(/--/g, "—").replace(/[<>]/g, "");
  return `<!-- шрифт «${safe(requested)}» заменён на «${safe(used)}» -->`;
}
