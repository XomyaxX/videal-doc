import "server-only";
import { createHash } from "crypto";
import { access, mkdir, readFile, writeFile } from "fs/promises";
import path from "path";
import { prisma } from "@/lib/prisma";
import { readStoredFile } from "@/lib/files";
import { builtinFamilies, loadBuiltinCatalog, type BuiltinFamily } from "./builtin";
import { bundledFaces, substituteFace, substitutionWarning } from "./bundled";
import { collectUsedFaces, type UsedFace } from "./collect";
import { embedFontFacesInSvg, fontFaceRule, substitutionComment } from "./css";
import { matchFace } from "./faces";
import { categoryOfName, FALLBACK_SANS, substituteFor } from "./fallback";
import { canvasFontsRoot, fontsourceAbs } from "./io";
import { pdfDescriptor, type PdfFaceStyle } from "./pdf-face";
import { injectSvgTextExtras } from "./details";
import { toSfnt } from "./woff";
import { buildTtf, isCffSfnt } from "./sfnt-build";
import type { FontCategory, FontStyleName } from "./types";
import type { FontFormat } from "./signature";

type PdfLocal = { family: string; style: PdfFaceStyle; weight?: number; file: string };

type OrgRow = { id: string; family: string; style: string; weight: number; format: string; storedFileId: string; category: string };

/** SVG: @font-face data: только для использованных лиц. Ошибка таблицы или диска не ломает экспорт. */
export async function decorateDesignSvg(svg: string, nodes: Record<string, unknown>): Promise<string> {
  const built = await buildUsed(nodes);
  return embedFontFacesInSvg(injectSvgTextExtras(svg, nodes), built.css, built.comment);
}

/** Дополнительные ttf/otf для resvg (PNG). Пакетные семейства уже в FONT_FILES. */
export async function extraFontFiles(nodes: Record<string, unknown>): Promise<string[]> {
  const built = await buildUsed(nodes);
  return built.pdf.map((f) => f.file);
}

/** PDF: начертания + предупреждения о замене шрифта (QA P1-3: честный фолбэк вместо мусора). */
export async function extraPdf(nodes: Record<string, unknown>): Promise<{ local: PdfLocal[]; warnings: string[] }> {
  const built = await buildUsed(nodes);
  return { local: built.pdf, warnings: built.warnings };
}

async function buildUsed(nodes: Record<string, unknown>): Promise<{ css: string; comment: string; pdf: PdfLocal[]; warnings: string[] }> {
  const used = collectUsedFaces(nodes);
  if (!used.length) return { css: "", comment: "", pdf: [], warnings: [] };
  await loadBuiltinCatalog();
  const org = await loadOrg().catch(() => [] as OrgRow[]);
  const rules: string[] = [];
  const comments: string[] = [];
  const pdf: PdfLocal[] = [];
  const warnings: string[] = [];
  for (const face of used) {
    const piece = await pieceFor(face, org).catch(() => null);
    if (!piece) continue;
    rules.push(...piece.rules);
    if (piece.comment) comments.push(piece.comment);
    pdf.push(...piece.pdf);
    if ("warning" in piece && piece.warning) warnings.push(piece.warning);
  }
  return { css: rules.join("\n"), comment: comments.join(""), pdf, warnings: [...new Set(warnings)] };
}

async function loadOrg(): Promise<OrgRow[]> {
  return prisma.canvasFont.findMany({
    where: { deletedAt: null },
    select: { id: true, family: true, style: true, weight: true, format: true, storedFileId: true, category: true },
  });
}

async function pieceFor(face: UsedFace, org: OrgRow[]): Promise<{ rules: string[]; comment: string; pdf: PdfLocal[]; warning?: string }> {
  const orgHits = org.filter((r) => r.family.toLowerCase() === face.family.toLowerCase());
  if (orgHits.length) return embedOrg(face, orgHits);
  const builtin = builtinFamilies().find((f) => f.family.toLowerCase() === face.family.toLowerCase());
  if (builtin) return embedBuiltin(face, builtin);
  const bundled = bundledFaces().filter((f) => f.family.toLowerCase() === face.family.toLowerCase());
  if (bundled.length) return embedBundled(face, bundled);
  return embedSubstitute(face, categoryOfName(face.family));
}

async function embedOrg(face: UsedFace, rows: OrgRow[]) {
  const matched = matchFace(
    rows.map((r) => ({ ...r, style: (r.style === "italic" ? "italic" : "normal") as FontStyleName })),
    face.weight,
    face.style === "italic",
  );
  if (!matched) return embedSubstitute(face, categoryOfRow(rows[0]));
  const stored = await readStoredFile(matched.storedFileId);
  if (!stored) return embedSubstitute(face, categoryOfRow(matched));
  const format = (matched.format || "ttf") as FontFormat;
  const rules = [fontFaceRule({ family: matched.family, weight: matched.weight, style: matched.style, bytes: stored.buffer, format })];
  const sfnt = toSfnt(format, stored.buffer);
  if (!sfnt) return { rules, comment: "", pdf: [] as PdfLocal[] };
  let ttf: Buffer = sfnt;
  if (isCffSfnt(sfnt)) {
    // jsPDF встраивает только TrueType: CFF-контуры OTF переводим в glyf через fontkit (QA P1-3)
    try {
      ttf = await cachedBuild(`org:${matched.storedFileId}`, () => buildTtf([sfnt], { family: matched.family, weight: matched.weight, italic: matched.style === "italic" }));
    } catch {
      const sub = await embedSubstitute(face, categoryOfRow(matched));
      const subName = substituteFor(face.family, categoryOfRow(matched));
      return { rules, comment: "", pdf: sub.pdf, warning: `Шрифт «${matched.family}» (OTF) не удалось встроить в PDF — текст набран шрифтом «${subName}»` };
    }
  }
  const pdf = [pdfDescriptor({ family: matched.family, weight: matched.weight, style: matched.style, file: await cacheSfnt(ttf) })];
  return { rules, comment: "", pdf };
}

async function embedBuiltin(face: UsedFace, fam: BuiltinFamily) {
  const matched = matchFace(fam.faces, face.weight, face.style === "italic");
  if (!matched) return embedSubstitute(face, fam.category);
  const rules: string[] = [];
  for (const file of matched.files) {
    const bytes = await readFile(fontsourceAbs(fam.slug, file.file));
    rules.push(fontFaceRule({ family: fam.family, weight: matched.weight, style: matched.style, bytes, format: "woff2", unicodeRange: file.unicodeRange }));
  }
  // QA P1-2: @fontsource режет семейство на подмножества (latin, latin-ext, cyrillic…), а jsPDF берёт одно
  // начертание — раньше в PDF уходил только latin и кириллица пропадала. Склеиваем подмножества в один TTF.
  const key = `builtin:${fam.slug}:${matched.woff.map((f) => `${f.file}/${f.bytes}`).join(",")}`;
  try {
    const ttf = await cachedBuild(key, async () => {
      const subsets: Buffer[] = [];
      for (const file of matched.woff) {
        const sfnt = toSfnt("woff", await readFile(fontsourceAbs(fam.slug, file.file)));
        if (sfnt) subsets.push(sfnt);
      }
      return buildTtf(subsets, { family: fam.family, weight: matched.weight, italic: matched.style === "italic" });
    });
    return { rules, comment: "", pdf: [pdfDescriptor({ family: fam.family, weight: matched.weight, style: matched.style, file: await cacheSfnt(ttf) })] };
  } catch {
    const sub = await embedSubstitute(face, fam.category);
    return { rules, comment: "", pdf: sub.pdf, warning: `Шрифт «${fam.family}» не удалось встроить в PDF — текст набран шрифтом «${substituteFor(face.family, fam.category)}»` };
  }
}

async function embedBundled(face: UsedFace, faces: ReturnType<typeof bundledFaces>) {
  const matched = matchFace(faces, face.weight, face.style === "italic");
  if (!matched) return embedSubstitute(face, faces[0]?.category || "sans");
  const bytes = await readFile(path.join(canvasFontsRoot(), matched.woff2Rel));
  const rules = [fontFaceRule({ family: matched.family, weight: matched.weight, style: matched.style, bytes, format: "woff2" })];
  // PDF этих семейств воркер берёт сам (useBundled).
  return { rules, comment: "", pdf: [] as PdfLocal[] };
}

async function embedSubstitute(face: UsedFace, category: FontCategory) {
  const subName = substituteFor(face.family, category);
  // QA C-8: замена того же веса (700 → DejaVu Sans Bold) и предупреждение клиенту
  const sub = substituteFace(subName, face.weight, face.style === "italic") ?? substituteFace(FALLBACK_SANS, face.weight, false);
  if (!sub) return { rules: [] as string[], comment: substitutionComment(face.family, subName), pdf: [] as PdfLocal[] };
  const woff2 = await readFile(path.join(canvasFontsRoot(), sub.woff2Rel));
  const ttf = path.join(canvasFontsRoot(), sub.ttfRel);
  await access(ttf);
  const rules = [fontFaceRule({ family: face.family, weight: face.weight, style: face.style, bytes: woff2, format: "woff2" })];
  // Под именем запрошенного шрифта и его весом (как раньше), но файл — замена того же веса
  const pdf = [pdfDescriptor({ family: face.family, weight: face.weight === 700 ? 700 : 400, style: face.style === "italic" ? "normal" : face.style, file: ttf })];
  // Курсив запасного DejaVu/PT в пакете не у всех весов: в PDF кладём прямое начертание под именем запрошенного.
  if (face.style === "italic") pdf[0] = pdfDescriptor({ family: face.family, weight: 400, style: "normal", file: ttf });
  return { rules, comment: substitutionComment(face.family, sub.family), pdf, warning: substitutionWarning(face.family, sub) };
}

function categoryOfRow(row: { category: string; family: string }): FontCategory {
  if (row.category === "serif" || row.category === "mono" || row.category === "display" || row.category === "sans") return row.category;
  return categoryOfName(row.family);
}

/** Собранный TTF кэшируется на диске по ключу (версия сборщика + исходники): второй экспорт не пересобирает. */
const BUILD_VERSION = "ttf1";
const built = new Map<string, Promise<Buffer>>();
async function cachedBuild(key: string, make: () => Buffer | Promise<Buffer>): Promise<Buffer> {
  const sha = createHash("sha256").update(`${BUILD_VERSION}|${key}`).digest("hex");
  const abs = path.join(process.cwd(), ".tmp", "canvas-font-sfnt", `b-${sha}.ttf`);
  let p = built.get(sha);
  if (!p) {
    p = readFile(abs).catch(async () => {
      const out = await make();
      await mkdir(path.dirname(abs), { recursive: true });
      await writeFile(abs, out);
      return out;
    });
    built.set(sha, p);
    p.catch(() => built.delete(sha));
    if (built.size > 200) built.delete(built.keys().next().value as string);
  }
  return p;
}

async function cacheSfnt(bytes: Buffer): Promise<string> {
  const sha = createHash("sha256").update(bytes).digest("hex");
  const dir = path.join(process.cwd(), ".tmp", "canvas-font-sfnt");
  await mkdir(dir, { recursive: true });
  const abs = path.join(dir, `${sha}.ttf`);
  try {
    await access(abs);
  } catch {
    await writeFile(abs, bytes);
  }
  return abs;
}
