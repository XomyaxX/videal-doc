/**
 * Цвета выделения. Уникальные видимые цвета заливок, остановок градиента,
 * обводок и текста. Правка меняет каждое вхождение этого цвета, остальные не трогает.
 */
import { DEFAULT_TEXT_STYLE, type NodeData, type Paint, type TextStyle } from "@/lib/canvas-ydoc";
import { textFillPatch } from "./text-paint";

const NO_FILL = new Set(["line", "arrow", "group", "image"]);
const NO_STROKE = new Set(["group", "sticky"]);

export type SelectionColor = { color: string; count: number };

function hex6(color: string | undefined) {
  const m = /^#?([0-9a-f]{6})$/i.exec((color ?? "").trim());
  return m ? `#${m[1].toUpperCase()}` : null;
}

function takesFill(n: NodeData) {
  return n.type === "text" || n.type === "sticky" || !NO_FILL.has(n.type);
}

function paintColors(p: Paint): string[] {
  if (p.visible === false) return [];
  if (p.type === "solid") {
    const c = hex6(p.color);
    return c ? [c] : [];
  }
  if (p.type === "linear" || p.type === "radial" || p.type === "angular" || p.type === "diamond") {
    return p.stops.flatMap((s) => {
      const c = hex6(s.color);
      return c ? [c] : [];
    });
  }
  return [];
}

/** Видимые цвета узла в порядке заливок, затем обводок, затем цвета текста. */
export function colorsOf(n: NodeData): string[] {
  if (n.locked || n.type === "page" || n.type === "group") return [];
  const out: string[] = [];
  if (takesFill(n)) for (const f of n.fills ?? []) out.push(...paintColors(f));
  if (n.type === "text" && !(n.fills && n.fills.length)) {
    const c = hex6(n.style?.color);
    if (c) out.push(c);
  }
  if (n.type === "sticky") {
    const c = hex6(n.style?.color);
    if (c) out.push(c);
  }
  if (!NO_STROKE.has(n.type)) {
    for (const s of n.strokes ?? []) {
      if (s.visible === false) continue;
      const c = hex6(s.color);
      if (c) out.push(c);
    }
  }
  return out;
}

/** Уникальные цвета в порядке первого появления. count — число вхождений. */
export function selectionColors(nodes: NodeData[]): SelectionColor[] {
  const order: string[] = [];
  const count = new Map<string, number>();
  for (const n of nodes) {
    if (n.type === "page") continue;
    for (const c of colorsOf(n)) {
      if (!count.has(c)) order.push(c);
      count.set(c, (count.get(c) ?? 0) + 1);
    }
  }
  return order.map((color) => ({ color, count: count.get(color) ?? 0 }));
}

function replacePaint(p: Paint, from: string, to: string): { next: Paint; hits: number } {
  if (p.visible === false) return { next: p, hits: 0 };
  if (p.type === "solid") {
    if (hex6(p.color) !== from) return { next: p, hits: 0 };
    return { next: { ...p, color: to }, hits: 1 };
  }
  if (p.type === "linear" || p.type === "radial" || p.type === "angular" || p.type === "diamond") {
    let hits = 0;
    const stops = p.stops.map((s) => {
      if (hex6(s.color) !== from) return s;
      hits += 1;
      return { ...s, color: to };
    });
    return hits ? { next: { ...p, stops }, hits } : { next: p, hits: 0 };
  }
  return { next: p, hits: 0 };
}

function replaceOn(n: NodeData, from: string, to: string): Partial<NodeData> | null {
  let fills = n.fills ?? [];
  let fillHits = 0;
  if (takesFill(n) && fills.length) {
    const next = fills.map((p) => {
      const r = replacePaint(p, from, to);
      fillHits += r.hits;
      return r.next;
    });
    if (fillHits) fills = next;
  }
  let strokes = n.strokes ?? [];
  let strokeHits = 0;
  if (!NO_STROKE.has(n.type) && strokes.length) {
    const next = strokes.map((s) => {
      if (s.visible === false || hex6(s.color) !== from) return s;
      strokeHits += 1;
      return { ...s, color: to };
    });
    if (strokeHits) strokes = next;
  }
  const styleHit = ((n.type === "text" && !(n.fills && n.fills.length)) || n.type === "sticky") && hex6(n.style?.color) === from;
  if (!fillHits && !strokeHits && !styleHit) return null;
  const patch: Partial<NodeData> = {};
  if (fillHits) {
    if (n.type === "text") Object.assign(patch, textFillPatch(n, fills));
    else patch.fills = fills;
  }
  if (styleHit && !(n.type === "text" && fillHits)) {
    const style: TextStyle = { ...DEFAULT_TEXT_STYLE, ...(n.style ?? {}), color: to };
    patch.style = style;
  }
  if (strokeHits) patch.strokes = strokes;
  return patch;
}

/**
 * Заменить цвет from на to во всех вхождениях. Залоченные и страницы пропускаются.
 * Один патч на узел. Тот же цвет и мусор не пишутся.
 */
export function patchesForSelectionColor(nodes: NodeData[], from: string, to: string): Record<string, Partial<NodeData>> {
  const src = hex6(from);
  const dst = hex6(to);
  if (!src || !dst || src === dst) return {};
  const out: Record<string, Partial<NodeData>> = {};
  for (const n of nodes) {
    if (n.locked || n.type === "page" || n.type === "group") continue;
    const patch = replaceOn(n, src, dst);
    if (patch) out[n.id] = patch;
  }
  return out;
}
