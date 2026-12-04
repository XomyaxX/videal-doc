/**
 * Штрих, конец и стык обводки. Поля уже в схеме и в рисунке Konva.
 * Пустой штрих снимает dash. Конец по умолчанию butt, стык — miter.
 */
import type { StrokePaint } from "@/lib/canvas-ydoc";

export const CAPS = ["butt", "round", "square"] as const;
export const JOINS = ["miter", "round", "bevel"] as const;
export type StrokeCap = (typeof CAPS)[number];
export type StrokeJoin = (typeof JOINS)[number];

const DASH_MAX = 8;
const SEG_MAX = 1000;

export function isCap(v: string): v is StrokeCap {
  return (CAPS as readonly string[]).includes(v);
}

export function isJoin(v: string): v is StrokeJoin {
  return (JOINS as readonly string[]).includes(v);
}

export function readCap(v: unknown): StrokeCap {
  return typeof v === "string" && isCap(v) ? v : "butt";
}

export function readJoin(v: unknown): StrokeJoin {
  return typeof v === "string" && isJoin(v) ? v : "miter";
}

/** «4 2» или «4, 2». Чужое отбрасывается, числа режутся в 0…1000, не больше 8 отрезков. */
export function parseDash(text: string): number[] {
  const out: number[] = [];
  for (const part of text.split(/[\s,;]+/)) {
    if (!part) continue;
    const n = Number(part.replace(",", "."));
    if (!Number.isFinite(n)) continue;
    out.push(Math.round(Math.max(0, Math.min(SEG_MAX, n)) * 100) / 100);
    if (out.length >= DASH_MAX) break;
  }
  return out;
}

export function formatDash(dash: unknown): string {
  if (!Array.isArray(dash)) return "";
  return dash
    .filter((n): n is number => typeof n === "number" && Number.isFinite(n))
    .map((n) => String(n))
    .join(" ");
}

export function applyDash(s: StrokePaint, text: string): StrokePaint {
  const dash = parseDash(text);
  const next: StrokePaint = { ...s };
  if (dash.length) next.dash = dash;
  else delete next.dash;
  return next;
}

export function applyCap(s: StrokePaint, cap: StrokeCap): StrokePaint {
  return { ...s, cap };
}

export function applyJoin(s: StrokePaint, join: StrokeJoin): StrokePaint {
  return { ...s, join };
}

export function strokeAt(strokes: StrokePaint[], index: number, next: StrokePaint): { strokes: StrokePaint[] } {
  return { strokes: strokes.map((s, i) => (i === index ? next : s)) };
}
