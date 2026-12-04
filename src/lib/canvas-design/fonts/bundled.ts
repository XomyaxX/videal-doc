import manifest from "../../../../vendor/canvas-fonts/fonts.json";
import { categoryOfName, FALLBACK_SANS as SUBSTITUTE_SANS } from "./fallback";
import { matchFace } from "./faces";
import type { FontCategory, FontStyleName } from "./types";

type RawFont = { family: string; weight: number; style: string; woff2: string; ttf: string };

export type BundledFace = {
  family: string;
  weight: number;
  style: FontStyleName;
  category: FontCategory;
  /** URL страницы: /fonts/<папка>/<файл>.woff2 */
  url: string;
  woff2Rel: string;
  ttfRel: string;
};

function categoryOfBundled(family: string): FontCategory {
  const n = family.toLowerCase();
  if (n === "pt serif") return "serif";
  if (n === "dejavu sans" || n === "inter" || n === "montserrat" || n === "pt sans" || n === "roboto") return "sans";
  return categoryOfName(family);
}

export function bundledFaces(): BundledFace[] {
  return (manifest.fonts as RawFont[]).map((f) => ({
    family: f.family,
    weight: f.weight,
    style: f.style === "italic" ? "italic" : "normal",
    category: categoryOfBundled(f.family),
    url: bundledPublicUrl(f.woff2),
    woff2Rel: f.woff2,
    ttfRel: f.ttf,
  }));
}

export function bundledFamilies(): { family: string; category: FontCategory }[] {
  const seen = new Set<string>();
  const out: { family: string; category: FontCategory }[] = [];
  for (const face of bundledFaces()) {
    const key = face.family.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ family: face.family, category: face.category });
  }
  return out;
}

/** woff2/Inter/Inter-Regular.woff2 → /fonts/Inter/Inter-Regular.woff2 */
export function bundledPublicUrl(woff2Rel: string): string {
  const parts = woff2Rel.split("/");
  return `/fonts/${parts.slice(1).join("/")}`;
}

/**
 * QA C-8: замена отсутствующего шрифта — того же веса (700 → DejaVu Sans Bold), а не всегда Regular.
 * Семейства замены нет в пакете — DejaVu Sans. Курсив берётся, если есть.
 */
export function substituteFace(subName: string, weight: number, italic: boolean, faces: BundledFace[] = bundledFaces()): BundledFace | null {
  const of = (family: string) => faces.filter((f) => f.family === family);
  const pool = of(subName).length ? of(subName) : of(SUBSTITUTE_SANS);
  return matchFace(pool, weight, italic);
}

/** «DejaVu Sans Bold» — для текста предупреждения. */
export function faceLabel(face: { family: string; weight: number; style: string }): string {
  const w = face.weight >= 700 ? " Bold" : face.weight >= 600 ? " SemiBold" : face.weight >= 500 ? " Medium" : face.weight <= 300 ? " Light" : "";
  return `${face.family}${w}${face.style === "italic" ? " Italic" : ""}`;
}

/** Предупреждение о замене (клиент и сервер пишут одинаково). */
export function substitutionWarning(requested: string, face: { family: string; weight: number; style: string }): string {
  return `Шрифт «${requested}» не найден — текст набран шрифтом «${faceLabel(face)}»`;
}
