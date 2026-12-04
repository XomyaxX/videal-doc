import type { FontCategory } from "./types";

export const FALLBACK_SANS = "DejaVu Sans";
export const FALLBACK_SERIF = "PT Serif";

/** Имя семейства → категория, если файла нет в каталоге. */
export function categoryOfName(family: string): FontCategory {
  const n = family.toLowerCase();
  if (/mono|typewriter|console/.test(n)) return "mono";
  if (/serif/.test(n) && !/sans/.test(n)) return "serif";
  if (/display|script|handwrit|calligraphy/.test(n)) return "display";
  return "sans";
}

/**
 * Замена, если файл соавтора не загрузился. Документ не меняется.
 * Serif → PT Serif (уже в CSS пакета), иначе DejaVu Sans. Курсив без файла — не замена семейства.
 * Mono во встроенном пакете canvas-fonts нет, поэтому тоже DejaVu Sans (кириллица точно есть).
 */
export function substituteFor(requested: string, category: FontCategory): string {
  const name = requested.trim().toLowerCase();
  if (category === "serif" && name !== FALLBACK_SERIF.toLowerCase()) return FALLBACK_SERIF;
  return FALLBACK_SANS;
}
