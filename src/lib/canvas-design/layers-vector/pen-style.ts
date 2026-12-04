/** Волна 1, п.5: стиль пера и карандаша (цвет и толщина обводки), выбирается в панели инструмента. */
import type { NodeData, NodeIndex } from "@/lib/canvas-ydoc";

export type PenStyle = { color: "auto" | string; width: number };

export const PEN_WIDTH_MIN = 1;
export const PEN_WIDTH_MAX = 16;
export const DEFAULT_PEN_STYLE: PenStyle = { color: "auto", width: 2 };
/** Палитра панели. "auto" — контрастно к фону под первой точкой. */
export const PEN_COLORS = ["auto", "#111111", "#FFFFFF", "#FF3B30", "#FF9500", "#34C759", "#0A84FF", "#AF52DE"] as const;

const DARK_STROKE = "#111111";
const LIGHT_STROKE = "#FFFFFF";

function hex6(color: string | undefined | null) {
  const m = /^#?([0-9a-f]{6})$/i.exec((color ?? "").trim());
  return m ? `#${m[1].toUpperCase()}` : null;
}

/** Относительная яркость (WCAG) ниже 0.35 — фон тёмный. Мусор — не тёмный. */
export function isDarkColor(color: string): boolean {
  const hex = hex6(color);
  if (!hex) return false;
  const ch = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  const lum = 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  return lum < 0.35;
}

/** P2-04: любая целая толщина 1..16; дробная — округляется, мусор — по умолчанию. */
export function clampPenWidth(w: number): number {
  if (!Number.isFinite(w)) return DEFAULT_PEN_STYLE.width;
  return Math.min(PEN_WIDTH_MAX, Math.max(PEN_WIDTH_MIN, Math.round(w)));
}

/**
 * B2: итоговое значение поля толщины (применяется на blur/Enter, не на каждом символе).
 * Запятая — десятичный разделитель; дробное округляется, итог ограничивается 1..16; пустое/мусор — прежнее значение.
 */
export function parsePenWidthInput(raw: string, prev: number): number {
  const t = raw.trim().replace(",", ".");
  if (!/^[-+]?(\d+\.?\d*|\.\d+)$/.test(t)) return clampPenWidth(prev);
  return clampPenWidth(Number(t));
}

export function resolvePenStroke(style: PenStyle, bg: string): { color: string; width: number } {
  const color = style.color === "auto" ? (isDarkColor(bg) ? LIGHT_STROKE : DARK_STROKE) : style.color;
  return { color, width: style.width };
}

/** Фон под контейнером: первая видимая сплошная заливка вверх по предкам (включая страницу), иначе фон темы. */
export function backgroundAt(opts: { ix: NodeIndex; containerId: string; themeBg: string }): string {
  let cur: NodeData | undefined = opts.ix.byId[opts.containerId];
  while (cur) {
    for (const f of cur.fills ?? []) {
      if (f.visible === false || f.type !== "solid") continue;
      const c = hex6(f.color);
      if (c) return c;
    }
    cur = cur.parentId ? opts.ix.byId[cur.parentId] : undefined;
  }
  return opts.themeBg;
}

/** Разбор сохранённого (localStorage) стиля: всё подозрительное — стиль по умолчанию. */
export function parsePenStyle(raw: string | null): PenStyle {
  if (!raw) return DEFAULT_PEN_STYLE;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return DEFAULT_PEN_STYLE;
  }
  if (typeof v !== "object" || v === null) return DEFAULT_PEN_STYLE;
  const color = "color" in v ? v.color : undefined;
  const width = "width" in v ? v.width : undefined;
  const okColor = color === "auto" ? "auto" : typeof color === "string" ? hex6(color) : null;
  const okWidth = typeof width === "number" && Number.isInteger(width) && width >= PEN_WIDTH_MIN && width <= PEN_WIDTH_MAX ? width : null;
  if (!okColor || okWidth === null) return DEFAULT_PEN_STYLE;
  return { color: okColor, width: okWidth };
}

// Общее состояние для панели и useVectorDraw (один редактор на вкладке).
const KEY = "cv-pen-style";
let current: PenStyle | null = null;
const subs = new Set<() => void>();

export function getPenStyle(): PenStyle {
  if (current) return current;
  try {
    current = parsePenStyle(typeof localStorage === "undefined" ? null : localStorage.getItem(KEY));
  } catch {
    current = DEFAULT_PEN_STYLE;
  }
  return current;
}

export function setPenStyle(next: PenStyle) {
  current = { color: next.color, width: clampPenWidth(next.width) };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // приватный режим — стиль живёт до перезагрузки
  }
  subs.forEach((f) => f());
}

export function subscribePenStyle(f: () => void) {
  subs.add(f);
  return () => {
    subs.delete(f);
  };
}
