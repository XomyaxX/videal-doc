/**
 * Выравнивание и распределение в координатах родителя.
 * Несколько объектов — по общей рамке выделения (только один родитель).
 * Один объект — относительно родителя-фрейма (x/y уже локальные, рамка родителя с 0,0).
 * «Распределить» сохраняет крайние объекты и равняет промежутки.
 * «Привести отступы к одному» оставляет первый объект и ставит средний текущий зазор.
 */
import type { NodeData } from "@/lib/canvas-ydoc";
import { round2 } from "./mixed";

export type Box = { id: string; x: number; y: number; w: number; h: number };
export type AlignMode = "left" | "center" | "right" | "top" | "middle" | "bottom";
export type Axis = "h" | "v";

const FRAME_PARENTS = new Set(["frame", "component", "instance", "section"]);

export function unionBox(boxes: Box[]): Box {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  const r = Math.max(...boxes.map((b) => b.x + b.w));
  const btm = Math.max(...boxes.map((b) => b.y + b.h));
  return { id: "union", x, y, w: r - x, h: btm - y };
}

export function alignBoxes(boxes: Box[], mode: AlignMode, bounds?: Box): Box[] {
  if (!boxes.length) return [];
  const b = bounds ?? unionBox(boxes);
  return boxes.map((box) => {
    if (mode === "left") return { ...box, x: round2(b.x) };
    if (mode === "right") return { ...box, x: round2(b.x + b.w - box.w) };
    if (mode === "center") return { ...box, x: round2(b.x + (b.w - box.w) / 2) };
    if (mode === "top") return { ...box, y: round2(b.y) };
    if (mode === "bottom") return { ...box, y: round2(b.y + b.h - box.h) };
    return { ...box, y: round2(b.y + (b.h - box.h) / 2) };
  });
}

/** Равные промежутки между краями. Меньше трёх объектов — без изменений. */
export function distributeBoxes(boxes: Box[], axis: Axis): Box[] {
  if (boxes.length < 3) return boxes.map((b) => ({ ...b }));
  const sorted = [...boxes].sort((a, b) => (axis === "h" ? a.x - b.x || a.y - b.y : a.y - b.y || a.x - b.x));
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  const spanStart = axis === "h" ? first.x : first.y;
  const spanEnd = axis === "h" ? last.x + last.w : last.y + last.h;
  const total = sorted.reduce((s, b) => s + (axis === "h" ? b.w : b.h), 0);
  const gap = (spanEnd - spanStart - total) / (sorted.length - 1);
  let cursor = spanStart;
  const placed = new Map<string, Box>();
  for (const b of sorted) {
    const next = axis === "h" ? { ...b, x: round2(cursor) } : { ...b, y: round2(cursor) };
    placed.set(b.id, next);
    cursor += (axis === "h" ? b.w : b.h) + gap;
  }
  return boxes.map((b) => placed.get(b.id)!);
}

/** Средний текущий зазор, упаковка от первого объекта. Меньше двух — без изменений. */
export function equalizeGapBoxes(boxes: Box[], axis: Axis): Box[] {
  if (boxes.length < 2) return boxes.map((b) => ({ ...b }));
  const sorted = [...boxes].sort((a, b) => (axis === "h" ? a.x - b.x || a.y - b.y : a.y - b.y || a.x - b.x));
  const gaps: number[] = [];
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const cur = sorted[i];
    const gap = axis === "h" ? cur.x - (prev.x + prev.w) : cur.y - (prev.y + prev.h);
    gaps.push(gap);
  }
  const mean = gaps.reduce((s, g) => s + g, 0) / gaps.length;
  let cursor = axis === "h" ? sorted[0].x : sorted[0].y;
  const placed = new Map<string, Box>();
  for (const b of sorted) {
    const next = axis === "h" ? { ...b, x: round2(cursor) } : { ...b, y: round2(cursor) };
    placed.set(b.id, next);
    cursor += (axis === "h" ? b.w : b.h) + mean;
  }
  return boxes.map((b) => placed.get(b.id)!);
}

export type AlignResult = { patches: Record<string, Partial<NodeData>> } | { error: string };

function boxesOf(nodes: NodeData[]): Box[] {
  return nodes.map((n) => ({ id: n.id, x: n.x, y: n.y, w: n.w, h: n.h }));
}

function toPatches(before: NodeData[], after: Box[]): Record<string, Partial<NodeData>> {
  const byId = new Map(before.map((n) => [n.id, n]));
  const out: Record<string, Partial<NodeData>> = {};
  for (const b of after) {
    const n = byId.get(b.id);
    if (!n || n.locked) continue;
    const patch: Partial<NodeData> = {};
    if (round2(n.x) !== b.x) patch.x = b.x;
    if (round2(n.y) !== b.y) patch.y = b.y;
    if (Object.keys(patch).length) out[n.id] = patch;
  }
  return out;
}

function sameParent(nodes: NodeData[]) {
  const parent = nodes[0]?.parentId ?? null;
  if (!parent || nodes.some((n) => n.parentId !== parent)) return null;
  return parent;
}

export function alignNodes(nodes: NodeData[], parent: NodeData | null, mode: AlignMode): AlignResult {
  const list = nodes.filter((n) => n.type !== "page");
  if (!list.length) return { error: "Нечего выравнивать" };
  if (list.length === 1) {
    if (!parent || !FRAME_PARENTS.has(parent.type) || parent.w <= 0 || parent.h <= 0) {
      return { error: "Один объект выравнивается относительно родителя-фрейма" };
    }
    const bounds: Box = { id: parent.id, x: 0, y: 0, w: parent.w, h: parent.h };
    return { patches: toPatches(list, alignBoxes(boxesOf(list), mode, bounds)) };
  }
  if (!sameParent(list)) return { error: "Выравнивать можно объекты одного родителя" };
  return { patches: toPatches(list, alignBoxes(boxesOf(list), mode)) };
}

export function distributeNodes(nodes: NodeData[], axis: Axis): AlignResult {
  const list = nodes.filter((n) => n.type !== "page");
  if (list.length < 3) return { error: "Распределить можно от трёх объектов" };
  if (!sameParent(list)) return { error: "Распределять можно объекты одного родителя" };
  return { patches: toPatches(list, distributeBoxes(boxesOf(list), axis)) };
}

export function equalizeNodes(nodes: NodeData[], axis: Axis): AlignResult {
  const list = nodes.filter((n) => n.type !== "page");
  if (list.length < 2) return { error: "Нужны хотя бы два объекта" };
  if (!sameParent(list)) return { error: "Отступы считаются у объектов одного родителя" };
  return { patches: toPatches(list, equalizeGapBoxes(boxesOf(list), axis)) };
}

/** Хоткеи как в Figma: Alt+A/D/W/S/H/V. */
export const ALIGN_HOTKEYS: Record<string, AlignMode> = {
  KeyA: "left",
  KeyD: "right",
  KeyW: "top",
  KeyS: "bottom",
  KeyH: "center",
  KeyV: "middle",
};
