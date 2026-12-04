import { create, type FontkitFace } from "fontkit";
import type { FontCategory } from "./types";

export type FontMeta = {
  family: string;
  style: "normal" | "italic";
  weight: number;
  postscript: string;
  fullName: string;
  category: FontCategory;
  hasCyrillic: boolean;
};

export function readFontMeta(bytes: Uint8Array): FontMeta {
  try {
    const font = create(Buffer.from(bytes));
    // У битого sfnt/OTTO fontkit создаёт объект, но чтение таблиц бросает.
    const glyphs = font.numGlyphs;
    const family = String(font.familyName || "").trim();
    if (!family || !(typeof glyphs === "number" && glyphs > 0)) throw new Error("empty");
    const os2 = font["OS/2"];
    const sub = String(font.subfamilyName || "");
    const style = italicOf(sub, font.italicAngle, os2?.fsSelection) ? "italic" : "normal";
    const weight = weightOf(sub, os2?.usWeightClass);
    return {
      family: family.slice(0, 200),
      style,
      weight,
      postscript: String(font.postscriptName || "").slice(0, 200),
      fullName: String(font.fullName || family).slice(0, 200),
      category: categoryOf(family, sub, os2?.sFamilyClass),
      hasCyrillic: hasCp(font, 0x0410) && hasCp(font, 0x044f),
    };
  } catch {
    throw new Error("Файл шрифта повреждён");
  }
}

function hasCp(font: FontkitFace, cp: number): boolean {
  try {
    return Boolean(font.hasGlyphForCodePoint?.(cp));
  } catch {
    return false;
  }
}

function italicOf(sub: string, angle: number | undefined, sel?: { italic?: boolean; oblique?: boolean }): boolean {
  if (sel?.italic || sel?.oblique) return true;
  if (/italic|oblique/i.test(sub)) return true;
  return typeof angle === "number" && angle !== 0;
}

function weightOf(sub: string, os2w: number | undefined): number {
  const w = Number(os2w);
  if (w >= 1 && w <= 1000) return Math.round(w);
  const s = sub.toLowerCase();
  if (/black|heavy/.test(s)) return 900;
  if (/extra.?bold|ultra.?bold/.test(s)) return 800;
  if (/semi.?bold|demi.?bold/.test(s)) return 600;
  if (/bold/.test(s)) return 700;
  if (/medium/.test(s)) return 500;
  if (/extra.?light|ultra.?light/.test(s)) return 200;
  if (/light/.test(s)) return 300;
  if (/thin|hairline/.test(s)) return 100;
  return 400;
}

/** Категория для подстановки: сначала имя, затем класс OS/2 (старший байт). */
export function categoryOf(family: string, sub: string, sFamilyClass: number | undefined): FontCategory {
  const name = `${family} ${sub}`.toLowerCase();
  if (/mono|typewriter|console/.test(name)) return "mono";
  if (/serif/.test(name) && !/sans/.test(name)) return "serif";
  if (/script|handwrit|calligraphy|display/.test(name)) return "display";
  const high = Math.floor((Number(sFamilyClass) || 0) / 256);
  if (high === 10 || high === 12 || high === 9) return "display";
  if ([1, 2, 3, 4, 5, 7].includes(high)) return "serif";
  return "sans";
}
