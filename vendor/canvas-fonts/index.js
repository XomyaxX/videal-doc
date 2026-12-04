// @videal-doc/canvas-fonts — помощники для export-import (resvg PNG и PDF) и для раздачи WOFF2.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const fontsRoot = path.dirname(fileURLToPath(import.meta.url));
let cached = null;
/** Содержимое fonts.json. */
export function manifest() {
  cached ??= JSON.parse(readFileSync(path.join(fontsRoot, 'fonts.json'), 'utf8'));
  return cached;
}
export const FALLBACK_FAMILY = 'DejaVu Sans';
const norm = (s) => String(s ?? '').trim().replace(/^['"]|['"]$/g, '').toLowerCase();
const pick = (families) => {
  const want = families?.length ? new Set(families.map(norm)) : null;
  return manifest().fonts.filter((f) => !want || want.has(norm(f.family)));
};
/** Семейства набора. */
export function families() { return manifest().families.map((f) => f.family); }
/** Каноническое имя семейства из набора или null. */
export function findFamily(name) { return manifest().families.find((f) => norm(f.family) === norm(name))?.family ?? null; }
/** Для инспектора (PLAN §9.6): шрифт не из набора → DejaVu Sans + предупреждение. */
export function resolveFamily(name) {
  const f = findFamily(name);
  return f ? { family: f, fallback: false, warning: null } : { family: FALLBACK_FAMILY, fallback: true, warning: `Шрифта «${name}» нет в наборе — показан ${FALLBACK_FAMILY}` };
}
/** Абсолютные пути TTF — для exportPng({ fontFiles }) пакета export-import (resvg). */
export function ttfFiles({ families: fams } = {}) {
  // DejaVu Sans первым: resvg при отсутствии семейства берёт первый шрифт базы — пусть это будет запасной шрифт CRM.
  const list = pick(fams).slice().sort((a, b) => (a.family === FALLBACK_FAMILY ? -1 : 0) - (b.family === FALLBACK_FAMILY ? -1 : 0));
  return list.map((f) => path.join(fontsRoot, f.ttf));
}
/** Ключ начертания jsPDF/svg2pdf (jsPDF ≥ 2.4): 400 → normal/italic, 700 → bold/bolditalic, иначе «500normal», «600italic». */
export function jsPdfStyleKey(weight, italic) {
  if (weight === 400) return italic ? 'italic' : 'normal';
  if (weight === 700) return italic ? 'bolditalic' : 'bold';
  return `${weight}${italic ? 'italic' : 'normal'}`;
}
/** Подбор начертания по правилам CSS Fonts (§5.2): точный вес; для 400–500 — сначала вниз; для < 400 — вниз, для > 500 — вверх. */
export function matchFace(faces, weight, italic) {
  const pool = faces.filter((f) => f.style === (italic ? 'italic' : 'normal'));
  const set = pool.length ? pool : faces; // нет курсива — прямое начертание
  const ws = [...new Set(set.map((f) => f.weight))].sort((a, b) => a - b);
  let w;
  if (ws.includes(weight)) w = weight;
  else if (weight >= 400 && weight <= 500) w = ws.filter((x) => x >= weight && x <= 500)[0] ?? ws.filter((x) => x < weight).pop() ?? ws.find((x) => x > 500);
  else if (weight < 400) w = ws.filter((x) => x < weight).pop() ?? ws.find((x) => x > weight);
  else w = ws.find((x) => x > weight) ?? ws.filter((x) => x < weight).pop();
  return set.find((f) => f.weight === w) ?? null;
}
/**
 * Шрифты для exportPdf({ fonts }) export-import ≥ 0.1.4 (jsPDF + svg2pdf): по одному элементу на настоящее
 * начертание — { family, style: normal|italic|bold|bolditalic, weight, data }. Промежуточные веса (500/600) идут
 * с полем weight: export-import 0.1.4 регистрирует их отдельным семейством и сам подбирает ближайшее начертание
 * (pickPdfFace, CSS font matching), так что 500/600 больше не уходят в Times без кириллицы.
 * Передавайте только семейства документа — каждый файл кодируется в base64 при сборке PDF.
 */
export function pdfFonts({ families: fams } = {}) {
  const out = [];
  for (const fam of manifest().families) {
    if (fams?.length && !fams.map(norm).includes(norm(fam.family))) continue;
    for (const f of manifest().fonts.filter((x) => x.family === fam.family)) {
      const italic = f.style === 'italic';
      const style = f.weight >= 700 ? (italic ? 'bolditalic' : 'bold') : italic ? 'italic' : 'normal';
      out.push({ family: fam.family, style, weight: f.weight, data: new Uint8Array(readFileSync(path.join(fontsRoot, f.ttf))), fileName: path.basename(f.ttf), face: { weight: f.weight, style: f.style } });
    }
  }
  // Первым — запасной DejaVu Sans (export-import берёт fonts[0] как фоллбэк).
  out.sort((a, b) => (a.family === FALLBACK_FAMILY ? -1 : 0) - (b.family === FALLBACK_FAMILY ? -1 : 0));
  return out;
}
/** Папка WOFF2 — копируется в public/fonts/ (URL /fonts/<папка>/<файл>.woff2, CSP font-src 'self'). */
export const woff2Dir = path.join(fontsRoot, 'woff2');
export const cssFile = path.join(fontsRoot, 'fonts.css');
