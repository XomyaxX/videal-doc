import { builtinFamilies, type BuiltinFamily } from "./builtin";
import { bundledFaces } from "./bundled";
import { matchFace } from "./faces";
import { categoryOfName, substituteFor } from "./fallback";
import type { FaceRec, FontCategory, FontStyleName, OrgFontDto } from "./types";

export type LoadFile = { url: string; weight: number; style: FontStyleName; unicodeRange?: string };

export type LoadPlan =
  | { kind: "bundled"; family: string; weight: number; style: FontStyleName }
  | { kind: "files"; family: string; faces: LoadFile[] }
  | { kind: "missing"; substitute: string; category: FontCategory };

export function orgFaceRecs(org: OrgFontDto[]): FaceRec[] {
  return org.map((f) => ({
    family: f.family,
    weight: f.weight,
    style: f.style === "italic" ? "italic" : "normal",
    category: asCategory(f.category, f.family),
    source: "org",
  }));
}

export function categoryFor(family: string, org: OrgFontDto[]): FontCategory {
  const n = family.trim().toLowerCase();
  const o = org.find((f) => f.family.toLowerCase() === n);
  if (o?.category) return asCategory(o.category, family);
  const b = builtinFamilies().find((f) => f.family.toLowerCase() === n);
  if (b) return b.category;
  const u = bundledFaces().find((f) => f.family.toLowerCase() === n);
  if (u) return u.category;
  return categoryOfName(family);
}

/** Организация перекрывает встроенные и пакет canvas-fonts с тем же именем. */
export function planLoad(opts: { family: string; weight: number; italic: boolean; canvasId: string; org: OrgFontDto[] }): LoadPlan {
  const family = opts.family.trim();
  const category = categoryFor(family, opts.org);
  const orgHits = opts.org.filter((f) => f.family.toLowerCase() === family.toLowerCase());
  if (orgHits.length) {
    const matched = matchFace(
      orgHits.map((f) => ({ ...f, style: (f.style === "italic" ? "italic" : "normal") as FontStyleName })),
      opts.weight,
      opts.italic,
    );
    if (!matched) return { kind: "missing", substitute: substituteFor(family, category), category };
    return {
      kind: "files",
      family: matched.family,
      faces: [{ url: orgFileUrl(opts.canvasId, matched.id), weight: matched.weight, style: matched.style === "italic" ? "italic" : "normal" }],
    };
  }
  const builtin = builtinFamilies().find((f) => f.family.toLowerCase() === family.toLowerCase());
  if (builtin) {
    const files = builtinFiles(builtin, opts.weight, opts.italic, opts.canvasId);
    if (files) return { kind: "files", family: builtin.family, faces: files };
  }
  const bundled = bundledFaces().filter((f) => f.family.toLowerCase() === family.toLowerCase());
  if (bundled.length) {
    const matched = matchFace(bundled, opts.weight, opts.italic);
    if (matched) return { kind: "bundled", family: matched.family, weight: matched.weight, style: matched.style };
  }
  return { kind: "missing", substitute: substituteFor(family, category), category };
}

export function availableFaces(family: string, org: OrgFontDto[]): { weight: number; style: FontStyleName }[] {
  const n = family.trim().toLowerCase();
  const orgHits = org.filter((f) => f.family.toLowerCase() === n);
  if (orgHits.length) return orgHits.map((f) => ({ weight: f.weight, style: f.style === "italic" ? "italic" : "normal" }));
  const builtin = builtinFamilies().find((f) => f.family.toLowerCase() === n);
  if (builtin) return builtin.faces.map((f) => ({ weight: f.weight, style: f.style }));
  return bundledFaces()
    .filter((f) => f.family.toLowerCase() === n)
    .map((f) => ({ weight: f.weight, style: f.style }));
}

export function orgFileUrl(canvasId: string, fontId: string): string {
  return `/api/canvas/fonts/${encodeURIComponent(fontId)}?fileId=${encodeURIComponent(canvasId)}`;
}

export function builtinFileUrl(canvasId: string, slug: string, file: string): string {
  return `/api/canvas/fonts/builtin/${encodeURIComponent(slug)}/${encodeURIComponent(file)}?fileId=${encodeURIComponent(canvasId)}`;
}

function builtinFiles(fam: BuiltinFamily, weight: number, italic: boolean, canvasId: string): LoadFile[] | null {
  const matched = matchFace(fam.faces, weight, italic);
  if (!matched) return null;
  return matched.files.map((file) => ({
    url: builtinFileUrl(canvasId, fam.slug, file.file),
    weight: matched.weight,
    style: matched.style,
    unicodeRange: file.unicodeRange,
  }));
}

function asCategory(value: string, family: string): FontCategory {
  if (value === "sans" || value === "serif" || value === "mono" || value === "display") return value;
  return categoryOfName(family);
}
