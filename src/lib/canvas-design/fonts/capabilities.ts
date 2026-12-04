import { create, type FontkitFace } from "fontkit";

export type FontAxis = { tag: string; name: string; min: number; max: number; default: number };

export type FontCapabilities = { features: string[]; axes: FontAxis[] };

type RichFace = FontkitFace & {
  availableFeatures?: string[];
  variationAxes?: Record<string, { name?: string; min?: number; max?: number; default?: number }>;
};

/** Фичи GSUB/GPOS и оси fvar. null — файл не прочитался. Пустой список — шрифт без таких фич. */
export function readFontCapabilities(bytes: Uint8Array): FontCapabilities | null {
  try {
    const font = create(Buffer.from(bytes)) as RichFace;
    if (typeof font.numGlyphs !== "number" || font.numGlyphs <= 0) return null;
    const raw = Array.isArray(font.availableFeatures) ? font.availableFeatures : [];
    const features = [...new Set(raw.filter((tag) => typeof tag === "string" && /^[A-Za-z0-9]{4}$/.test(tag)))].sort();
    const axes: FontAxis[] = [];
    for (const [tag, axis] of Object.entries(font.variationAxes ?? {})) {
      if (!axis) continue;
      const min = Number(axis.min);
      const max = Number(axis.max);
      const def = Number(axis.default);
      if (!Number.isFinite(min) || !Number.isFinite(max) || !Number.isFinite(def)) continue;
      axes.push({ tag: tag.trim(), name: String(axis.name || tag).slice(0, 80), min, max, default: def });
    }
    return { features, axes };
  } catch {
    return null;
  }
}

export function unionCapabilities(parts: FontCapabilities[]): FontCapabilities {
  const features = new Set<string>();
  const axes = new Map<string, FontAxis>();
  for (const part of parts) {
    for (const tag of part.features) features.add(tag);
    for (const axis of part.axes) if (!axes.has(axis.tag)) axes.set(axis.tag, axis);
  }
  return { features: [...features].sort(), axes: [...axes.values()] };
}

export function featureAvailable(known: boolean, features: string[], tag: string): boolean {
  return known && features.includes(tag);
}
