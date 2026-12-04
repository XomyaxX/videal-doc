// P0 XSS: только эти типы можно показывать в браузере (inline). SVG/HTML/XML и прочее — только скачивание.
export function normalizeMime(mime?: string | null): string {
  return String(mime || "").split(";")[0].trim().toLowerCase();
}

export function isInlineSafeMime(mime?: string | null): boolean {
  const m = normalizeMime(mime);
  if (!m) return false;
  if (m === "image/svg+xml" || m.includes("svg") || m.includes("xml") || m.includes("html")) return false;
  if (m === "application/pdf") return true;
  return /^(image|video|audio)\/[a-z0-9.+-]+$/.test(m);
}

export function isSvgName(name?: string | null): boolean {
  return /\.svgz?$/i.test(String(name || ""));
}

export function isPdfName(name?: string | null): boolean {
  return /\.pdf$/i.test(String(name || ""));
}

/** Валидный PDF: сигнатура %PDF- в первых 1024 байтах (допускается мусор/BOM перед ней). */
export function looksLikePdf(buf: Uint8Array | Buffer): boolean {
  const head = Buffer.from(buf.subarray(0, 1024)).toString("latin1");
  return head.includes("%PDF-");
}

/**
 * PDF определяется по MIME (application/pdf, application/x-pdf) ИЛИ по расширению .pdf
 * (клиентский MIME бывает пустым/octet-stream), но только если содержимое реально PDF.
 */
export function isValidPdf(mime: string | null | undefined, name: string | null | undefined, buf: Uint8Array | Buffer): boolean {
  const m = normalizeMime(mime);
  const claimed = m === "application/pdf" || m === "application/x-pdf" || isPdfName(name);
  return claimed && looksLikePdf(buf);
}
