/**
 * Контраст текста и фона по WCAG 2.1 (AA/AAA).
 * Отношение считает culori (та же формула относительной яркости, что в WCAG).
 * Ближайший проходящий цвет — минимальный сдвиг яркости к чёрному или к белому в Oklab.
 */
import { converter, formatHex, interpolate, wcagContrast, type CuloriColor } from "culori";
import { ancestors, DEFAULT_TEXT_STYLE, type NodeData, type NodeIndex, type TextStyle } from "@/lib/canvas-ydoc";
import { collectTextTargets } from "./content";

export type WcagLevel = "AA" | "AAA";

const toRgb = converter("rgb");
const CANVAS_WHITE = "#ffffff";

export type Rgb = { r: number; g: number; b: number; alpha?: number };

export function parseRgb(input: string): Rgb | null {
  const c = toRgb(input);
  if (!c || !Number.isFinite(c.r) || !Number.isFinite(c.g) || !Number.isFinite(c.b)) return null;
  return { r: c.r, g: c.g, b: c.b, alpha: typeof c.alpha === "number" ? c.alpha : 1 };
}

export function rgbToHex(rgb: { r: number; g: number; b: number }): string {
  return formatHex({ mode: "rgb", r: rgb.r, g: rgb.g, b: rgb.b }) ?? CANVAS_WHITE;
}

/** Отношение контраста 1…21. Прозрачный текст сначала кладётся на фон, как в вёрстке. */
export function contrastRatio(fg: string, bg: string): number | null {
  const a = parseRgb(fg);
  const b = parseRgb(bg);
  if (!a || !b) return null;
  const alpha = Math.max(0, Math.min(1, a.alpha ?? 1));
  const blended: CuloriColor = {
    mode: "rgb",
    r: a.r * alpha + b.r * (1 - alpha),
    g: a.g * alpha + b.g * (1 - alpha),
    b: a.b * alpha + b.b * (1 - alpha),
  };
  const back: CuloriColor = { mode: "rgb", r: b.r, g: b.g, b: b.b };
  const ratio = wcagContrast(blended, back);
  return Number.isFinite(ratio) ? ratio : null;
}

/** Крупный текст WCAG: от 18pt (24px) или от 14pt жирный (≈18.67px и вес ≥ 700). */
export function isLargeText(fontSize: number, fontWeight: number): boolean {
  if (!Number.isFinite(fontSize) || fontSize <= 0) return false;
  if (fontSize >= 24) return true;
  return fontSize >= 18.67 && fontWeight >= 700;
}

export function contrastTarget(large: boolean, level: WcagLevel): number {
  if (level === "AAA") return large ? 4.5 : 7;
  return large ? 3 : 4.5;
}

export type ContrastVerdict = { ratio: number; large: boolean; aa: boolean; aaa: boolean };

export function judgeContrast(fg: string, bg: string, fontSize: number, fontWeight: number): ContrastVerdict | null {
  const ratio = contrastRatio(fg, bg);
  if (ratio == null) return null;
  const large = isLargeText(fontSize, fontWeight);
  return {
    ratio,
    large,
    aa: ratio + 1e-6 >= contrastTarget(large, "AA"),
    aaa: ratio + 1e-6 >= contrastTarget(large, "AAA"),
  };
}

function passes(color: string, bg: string, target: number): boolean {
  const ratio = contrastRatio(color, bg);
  return ratio != null && ratio + 1e-6 >= target;
}

/**
 * Ближайший цвет переднего плана, который набирает target.
 * Уже проходящий цвет возвращается как есть (только нормализация в #rrggbb).
 */
export function nearestPassing(fg: string, bg: string, target: number): string | null {
  const fgHex = formatHex(fg);
  if (!fgHex || !parseRgb(bg) || contrastRatio(fgHex, bg) == null) return null;
  if (passes(fgHex, bg, target)) return fgHex;

  const toward = (end: string): { t: number; color: string } | null => {
    if (!passes(end, bg, target)) return null;
    const mix = interpolate([fgHex, end], "oklab");
    const at = (t: number) => {
      const color = formatHex(mix(Math.max(0, Math.min(1, t))));
      if (!color || !passes(color, bg, target)) return null;
      return color;
    };
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (at(mid)) hi = mid;
      else lo = mid;
    }
    let color = at(hi);
    let t = hi;
    if (!color) {
      for (let step = hi; step <= 1.0001; step += 0.01) {
        const clamped = Math.min(1, step);
        const hit = at(clamped);
        if (hit) {
          color = hit;
          t = clamped;
          break;
        }
      }
    }
    return color ? { t, color } : null;
  };

  const dark = toward("#000000");
  const light = toward("#ffffff");
  if (!dark && !light) return null;
  if (!dark) return light!.color;
  if (!light) return dark.color;
  return dark.t <= light.t ? dark.color : light.color;
}

export type BackgroundHit = { color: string; nonSolid: boolean };

function composite(over: Rgb, color: string, opacity: number): Rgb | null {
  const fg = parseRgb(color);
  if (!fg) return null;
  const a = Math.max(0, Math.min(1, opacity)) * Math.max(0, Math.min(1, fg.alpha ?? 1));
  return {
    r: fg.r * a + over.r * (1 - a),
    g: fg.g * a + over.g * (1 - a),
    b: fg.b * a + over.b * (1 - a),
  };
}

/**
 * Фон под текстом: сплошные заливки предков снизу вверх, холст под ними белый.
 * Стикер сам является фоном своей надписи. Градиент и картинка не считаются сплошным фоном.
 */
export function backgroundBehind(ix: NodeIndex, id: string): BackgroundHit {
  const self = ix.byId[id];
  const chain = self?.type === "sticky" ? [id, ...ancestors(ix, id)] : ancestors(ix, id);
  let rgb = parseRgb(CANVAS_WHITE)!;
  let nonSolid = false;
  for (const aid of [...chain].reverse()) {
    const n = ix.byId[aid];
    if (!n || n.visible === false) continue;
    for (const paint of n.fills ?? []) {
      if (!paint || paint.visible === false) continue;
      const opacity = paint.opacity ?? 1;
      if (opacity <= 0) continue;
      if (paint.type !== "solid") {
        nonSolid = true;
        continue;
      }
      const next = composite(rgb, paint.color, opacity);
      if (!next) continue;
      rgb = next;
      if (opacity >= 0.999) nonSolid = false;
    }
  }
  return { color: rgbToHex(rgb), nonSolid };
}

export type ContrastRow = {
  id: string;
  name: string;
  fg: string;
  bg: string;
  ratio: number | null;
  large: boolean;
  aa: boolean;
  aaa: boolean;
  nonSolid: boolean;
  suggestion: string | null;
};

function styleOf(n: NodeData): TextStyle {
  return { ...DEFAULT_TEXT_STYLE, ...(n.style ?? {}) };
}

export function contrastRows(ix: NodeIndex, selected: string[]): ContrastRow[] {
  const { ids } = collectTextTargets(ix, selected);
  return ids.map((id) => {
    const n = ix.byId[id];
    const st = styleOf(n);
    const bg = backgroundBehind(ix, id);
    const verdict = judgeContrast(st.color, bg.color, st.fontSize, st.fontWeight);
    return {
      id,
      name: n?.name || "Текст",
      fg: st.color,
      bg: bg.color,
      ratio: verdict?.ratio ?? null,
      large: verdict?.large ?? false,
      aa: verdict?.aa ?? false,
      aaa: verdict?.aaa ?? false,
      nonSolid: bg.nonSolid,
      suggestion: verdict ? nearestPassing(st.color, bg.color, contrastTarget(verdict.large, "AA")) : null,
    };
  });
}

/** Патч цвета текста до ближайшего, который проходит выбранный уровень. Уже годные слои не трогаем. */
export function passingColorPatches(ix: NodeIndex, selected: string[], level: WcagLevel): Record<string, { style: TextStyle }> {
  const out: Record<string, { style: TextStyle }> = {};
  for (const id of collectTextTargets(ix, selected).ids) {
    const n = ix.byId[id];
    if (!n) continue;
    const st = styleOf(n);
    const bg = backgroundBehind(ix, id);
    const large = isLargeText(st.fontSize, st.fontWeight);
    const next = nearestPassing(st.color, bg.color, contrastTarget(large, level));
    if (!next) continue;
    const cur = formatHex(st.color);
    if (cur && cur.toLowerCase() === next.toLowerCase()) continue;
    out[id] = { style: { ...st, color: next } };
  }
  return out;
}
