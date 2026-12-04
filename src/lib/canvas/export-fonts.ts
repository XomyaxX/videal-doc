/**
 * Шрифты экспорта (0.1.4): регистрируем все начертания, что лежат локально в src/fonts, с числовым весом.
 * Имя файла → семейство/вес/курсив: DejaVuSans.ttf → «DejaVu Sans» 400, -Bold → 700, -Oblique/-Italic → курсив,
 * -ExtraLight/-Light/-Medium/-SemiBold/-ExtraBold/-Black → 200/300/500/600/800/900. Чего нет — пакет сводит к ближайшему.
 */
import { readdirSync } from "fs";
import path from "path";

export type LocalFontFace = { file: string; family: string; weight: number; italic: boolean };

const WEIGHTS: [RegExp, number][] = [
  [/^(thin|hairline)$/i, 100],
  [/^(extralight|ultralight)$/i, 200],
  [/^light$/i, 300],
  [/^(regular|normal|book|roman)$/i, 400],
  [/^medium$/i, 500],
  [/^(semibold|demibold)$/i, 600],
  [/^bold$/i, 700],
  [/^(extrabold|ultrabold)$/i, 800],
  [/^(black|heavy)$/i, 900],
];
const FAMILY_NAMES: Record<string, string> = { DejaVuSans: "DejaVu Sans", DejaVuSerif: "DejaVu Serif", DejaVuSansMono: "DejaVu Sans Mono", DejaVuSansCondensed: "DejaVu Sans Condensed" };

export function parseFontFile(file: string): LocalFontFace | null {
  const base = path.basename(file).replace(/\.(ttf|otf)$/i, "");
  if (base === path.basename(file)) return null;
  const [fam, ...rest] = base.split("-");
  let suffix = rest.join("");
  let italic = false;
  if (/(oblique|italic)$/i.test(suffix)) {
    italic = true;
    suffix = suffix.replace(/(oblique|italic)$/i, "");
  }
  let weight = 400;
  if (suffix) {
    const hit = WEIGHTS.find(([re]) => re.test(suffix));
    if (!hit) return null; // неизвестное начертание (Condensed и т.п. в суффиксе) — не регистрируем, чтобы не спутать
    weight = hit[1];
  }
  const family = FAMILY_NAMES[fam] ?? fam.replace(/([a-z])([A-Z])/g, "$1 $2");
  return { file, family, weight, italic };
}

export function scanFontDir(dir: string): LocalFontFace[] {
  let names: string[] = [];
  try {
    names = readdirSync(/* turbopackIgnore: true */ dir);
  } catch {
    return [];
  }
  return names
    .map((n) => parseFontFile(path.join(dir, n)))
    .filter((x): x is LocalFontFace => !!x)
    .sort((a, b) => a.family.localeCompare(b.family) || a.weight - b.weight || Number(a.italic) - Number(b.italic));
}

/** style для PdfFont: 400/700 ± курсив — штатные стили jsPDF; промежуточные веса — через weight (пакет 0.1.4). */
export function pdfStyleOf(f: LocalFontFace): "normal" | "bold" | "italic" | "bolditalic" {
  const bold = f.weight >= 700;
  return f.italic ? (bold ? "bolditalic" : "italic") : bold ? "bold" : "normal";
}
