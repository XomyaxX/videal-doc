/**
 * Общие поля мультивыделения. Чистые функции: снимок «что показать» и патчи «применить ко всем».
 * Заливка: у sticky и у текста без fills — style.color, у текста с fills и у фигур — первая сплошная.
 * Обводка: первый элемент strokes. Группа не меняет W/H (размер считает fitGroup). Текст обводку принимает.
 */
import { DEFAULT_TEXT_STYLE, type NodeData, type Paint, type StrokePaint, type TextStyle } from "@/lib/canvas-ydoc";
import { sizeWithLock } from "./ratio";
import { textFillPatch } from "./text-paint";

export const MIXED_LABEL = "Смешанно";

export type NumState = { mixed: boolean; value: number };
export type ColorState = { mixed: boolean; value: string | null };

export type MultiView = {
  count: number;
  x: NumState;
  y: NumState;
  w: NumState;
  h: NumState;
  rotation: NumState;
  /** Проценты 0..100. */
  opacity: NumState;
  fill: ColorState;
  strokeColor: ColorState;
  strokeWidth: NumState;
  canSize: boolean;
  canFill: boolean;
  canStroke: boolean;
};

const FILL_SKIP = new Set(["line", "arrow", "group", "image"]);
const STROKE_SKIP = new Set(["group", "sticky"]);

export function round2(v: number) {
  return Math.round(v * 100) / 100;
}

function numState(values: number[]): NumState {
  if (!values.length) return { mixed: false, value: 0 };
  const r = values.map((v) => round2(v));
  return { mixed: r.some((v) => v !== r[0]), value: r[0] };
}

function colorState(values: (string | null)[]): ColorState {
  if (!values.length) return { mixed: false, value: null };
  const norm = values.map((v) => (v ? v.toUpperCase() : null));
  return { mixed: norm.some((v) => v !== norm[0]), value: norm[0] };
}

export function isTextual(n: NodeData) {
  return n.type === "text" || n.type === "sticky";
}

export function supportsFill(n: NodeData) {
  return isTextual(n) || !FILL_SKIP.has(n.type);
}

export function supportsStroke(n: NodeData) {
  return !STROKE_SKIP.has(n.type);
}

/** Первая сплошная заливка или цвет текста. null — свойства нет. */
export function primaryFill(n: NodeData): string | null {
  if (n.type === "text") {
    const solid = (n.fills ?? []).find((p): p is Extract<Paint, { type: "solid" }> => p.type === "solid" && p.visible !== false);
    if (solid) return solid.color.toUpperCase();
    const c = n.style?.color;
    return c ? c.toUpperCase() : null;
  }
  if (n.type === "sticky") {
    const c = n.style?.color;
    return c ? c.toUpperCase() : null;
  }
  if (!supportsFill(n)) return null;
  const solid = (n.fills ?? []).find((p): p is Extract<Paint, { type: "solid" }> => p.type === "solid" && p.visible !== false);
  return solid ? solid.color.toUpperCase() : null;
}

export function primaryStroke(n: NodeData): { color: string; width: number } | null {
  if (!supportsStroke(n)) return null;
  const s = (n.strokes ?? [])[0];
  if (!s) return null;
  return { color: s.color.toUpperCase(), width: s.width };
}

export function multiView(nodes: NodeData[]): MultiView {
  const editable = nodes.filter((n) => n.type !== "page");
  const sizable = editable.filter((n) => n.type !== "group");
  const fillNodes = editable.filter(supportsFill);
  const strokeNodes = editable.filter(supportsStroke);
  return {
    count: editable.length,
    x: numState(editable.map((n) => n.x)),
    y: numState(editable.map((n) => n.y)),
    w: numState(sizable.map((n) => n.w)),
    h: numState(sizable.map((n) => n.h)),
    rotation: numState(editable.map((n) => n.rotation || 0)),
    opacity: numState(editable.map((n) => (n.opacity ?? 1) * 100)),
    fill: colorState(fillNodes.map(primaryFill)),
    strokeColor: colorState(strokeNodes.map((n) => primaryStroke(n)?.color ?? null)),
    strokeWidth: numState(strokeNodes.map((n) => primaryStroke(n)?.width ?? 0)),
    canSize: sizable.length > 0,
    canFill: fillNodes.length > 0,
    canStroke: strokeNodes.length > 0,
  };
}

export type CommonKey = "x" | "y" | "w" | "h" | "rotation" | "opacity" | "fill" | "strokeColor" | "strokeWidth";

function hexColor(value: string) {
  const m = /^#?([0-9a-f]{6})$/i.exec(value.trim());
  return m ? `#${m[1].toUpperCase()}` : null;
}

function withFill(n: NodeData, color: string): Partial<NodeData> | null {
  if (!supportsFill(n)) return null;
  if (n.type === "sticky") {
    const style: TextStyle = { ...DEFAULT_TEXT_STYLE, ...(n.style ?? {}), color };
    return { style };
  }
  if (n.type === "text") {
    const style: TextStyle = { ...DEFAULT_TEXT_STYLE, ...(n.style ?? {}), color };
    if (!n.fills?.length) return { style };
    const fills = (n.fills ?? []).map((p) => ({ ...p }));
    const i = fills.findIndex((p) => p.type === "solid");
    if (i >= 0 && fills[i].type === "solid") fills[i] = { ...fills[i], color, visible: fills[i].visible === false ? true : fills[i].visible };
    else fills.unshift({ type: "solid", color });
    return textFillPatch({ ...n, style }, fills);
  }
  const fills = (n.fills ?? []).map((p) => ({ ...p }));
  const i = fills.findIndex((p) => p.type === "solid");
  if (i >= 0 && fills[i].type === "solid") fills[i] = { ...fills[i], color, visible: fills[i].visible === false ? true : fills[i].visible };
  else fills.unshift({ type: "solid", color });
  return { fills };
}

function withStroke(n: NodeData, patch: Partial<Pick<StrokePaint, "color" | "width">>): Partial<NodeData> | null {
  if (!supportsStroke(n)) return null;
  const strokes = (n.strokes ?? []).map((s) => ({ ...s }));
  if (!strokes.length) {
    strokes.push({ color: patch.color ?? "#111111", width: patch.width ?? 1, align: n.type === "line" || n.type === "arrow" || n.type === "text" ? "center" : "inside" });
  } else {
    strokes[0] = { ...strokes[0], ...patch };
  }
  return { strokes };
}

/**
 * Патчи по id. Залоченные и страницы пропускаются.
 * W/H группы не пишутся. opacity — доля 0..1 (не проценты).
 * Цвет — #RRGGBB; мусор не применяется.
 */
export function patchesForCommon(nodes: NodeData[], key: CommonKey, value: number | string): Record<string, Partial<NodeData>> {
  const out: Record<string, Partial<NodeData>> = {};
  for (const n of nodes) {
    if (n.locked || n.type === "page") continue;
    let patch: Partial<NodeData> | null = null;
    if (key === "x" || key === "y" || key === "rotation") {
      patch = { [key]: round2(Number(value)) };
    } else if (key === "w" || key === "h") {
      if (n.type === "group") continue;
      patch = sizeWithLock(n.w, n.h, key, Number(value), n.lockRatio === true);
    } else if (key === "opacity") {
      const o = Math.max(0, Math.min(1, Number(value)));
      patch = { opacity: round2(o) };
    } else if (key === "fill") {
      const color = hexColor(String(value));
      if (!color) continue;
      patch = withFill(n, color);
    } else if (key === "strokeColor") {
      const color = hexColor(String(value));
      if (!color) continue;
      patch = withStroke(n, { color });
    } else if (key === "strokeWidth") {
      patch = withStroke(n, { width: round2(Math.max(0, Number(value))) });
    }
    if (patch) out[n.id] = patch;
  }
  return out;
}
