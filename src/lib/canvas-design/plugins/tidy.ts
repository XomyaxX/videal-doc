/**
 * Tidy up: выделенные объекты в сетку с равными промежутками.
 * Меньше четырёх — один ряд (если выделение шире, чем выше) или одна колонка.
 * Уже ровный ряд или колонка не перекладываются в квадрат, только выравниваются зазоры.
 * Это не распределение по осям (поток B): объекты встают на общие линии сетки.
 */
import {
  absBounds,
  absMatrix,
  ancestors,
  localFromAbs,
  type Mat,
  type NodeData,
  type NodeIndex,
} from "@/lib/canvas-ydoc";
import type * as Y from "yjs";
import { commitUpdate, freshIndex } from "./api";

const GRID_MIN = 4;
const DEFAULT_GAP = 16;

export type TidyBox = { id: string; x: number; y: number; w: number; h: number };
export type TidyOptions = { gap?: number; columns?: number };

function byId(a: TidyBox, b: TidyBox): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function unionBox(items: TidyBox[]) {
  const x = Math.min(...items.map((i) => i.x));
  const y = Math.min(...items.map((i) => i.y));
  const r = Math.max(...items.map((i) => i.x + i.w));
  const b = Math.max(...items.map((i) => i.y + i.h));
  return { x, y, w: r - x, h: b - y };
}

/** Одна полоса, если рамки пересекаются хотя бы на половину меньшей стороны. */
function clusterRows(items: TidyBox[]): TidyBox[][] {
  const sorted = [...items].sort((a, b) => a.y - b.y || a.x - b.x || byId(a, b));
  const rows: TidyBox[][] = [];
  for (const item of sorted) {
    const row = rows[rows.length - 1];
    if (!row) {
      rows.push([item]);
      continue;
    }
    const rowTop = Math.min(...row.map((i) => i.y));
    const rowBottom = Math.max(...row.map((i) => i.y + i.h));
    const overlap = Math.min(item.y + item.h, rowBottom) - Math.max(item.y, rowTop);
    const minH = Math.min(item.h, ...row.map((i) => i.h));
    if (overlap >= minH * 0.5) row.push(item);
    else rows.push([item]);
  }
  for (const row of rows) row.sort((a, b) => a.x - b.x || a.y - b.y || byId(a, b));
  return rows;
}

function clusterCols(items: TidyBox[]): TidyBox[][] {
  const swapped = items.map((i) => ({ id: i.id, x: i.y, y: i.x, w: i.h, h: i.w }));
  return clusterRows(swapped).map((row) => row.map((i) => items.find((n) => n.id === i.id)!));
}

function defaultGap(items: TidyBox[]): number {
  const rows = clusterRows(items);
  const gaps: number[] = [];
  for (const row of rows) {
    for (let i = 1; i < row.length; i++) {
      const g = row[i].x - (row[i - 1].x + row[i - 1].w);
      if (g > 0.5) gaps.push(g);
    }
  }
  for (let r = 1; r < rows.length; r++) {
    const prevBottom = Math.max(...rows[r - 1].map((i) => i.y + i.h));
    const top = Math.min(...rows[r].map((i) => i.y));
    if (top - prevBottom > 0.5) gaps.push(top - prevBottom);
  }
  if (!gaps.length) return DEFAULT_GAP;
  gaps.sort((a, b) => a - b);
  return Math.round(gaps[Math.floor((gaps.length - 1) / 2)]);
}

function normalizeGap(gap: number | undefined, items: TidyBox[]): number {
  if (gap == null || !Number.isFinite(gap)) return defaultGap(items);
  return Math.min(400, Math.max(0, Math.round(gap)));
}

export function tidyColumns(items: TidyBox[], requested?: number): number {
  const n = items.length;
  if (n < 2) return 1;
  if (requested != null && Number.isFinite(requested) && requested > 0) {
    return Math.max(1, Math.min(n, Math.round(requested)));
  }
  if (n < GRID_MIN) {
    const box = unionBox(items);
    return box.h > box.w ? 1 : n;
  }
  const rowBands = clusterRows(items);
  const colBands = clusterCols(items);
  const singleRow = rowBands.length === 1;
  const singleCol = colBands.length === 1;
  if (singleRow && singleCol) return Math.ceil(Math.sqrt(n));
  if (singleRow) return n;
  if (singleCol) return 1;
  const widest = Math.max(...rowBands.map((r) => r.length));
  if (rowBands.length >= 2 && widest >= 2) return Math.min(n, widest);
  return Math.max(2, Math.ceil(Math.sqrt(n)));
}

function readingOrder(items: TidyBox[]): TidyBox[] {
  return [...items].sort((a, b) => {
    const ay = a.y + a.h / 2;
    const by = b.y + b.h / 2;
    const tol = Math.min(a.h, b.h) * 0.5;
    if (Math.abs(ay - by) > tol) return ay - by;
    return a.x - b.x || a.y - b.y || byId(a, b);
  });
}

/** Новые левые верхние углы рамок. Меньше двух объектов — те же места. */
export function tidyBoxes(items: TidyBox[], opts: TidyOptions = {}): { id: string; x: number; y: number }[] {
  if (items.length < 2) return items.map((i) => ({ id: i.id, x: i.x, y: i.y }));
  const gap = normalizeGap(opts.gap, items);
  const cols = tidyColumns(items, opts.columns);
  const sorted = readingOrder(items);
  const originX = Math.min(...items.map((i) => i.x));
  const originY = Math.min(...items.map((i) => i.y));
  const rows: TidyBox[][] = [];
  for (let i = 0; i < sorted.length; i += cols) rows.push(sorted.slice(i, i + cols));
  const colW = Array.from({ length: cols }, (_, c) => {
    let m = 0;
    for (const row of rows) if (row[c]) m = Math.max(m, row[c].w);
    return m;
  });
  const places: { id: string; x: number; y: number }[] = [];
  let y = originY;
  for (const row of rows) {
    let x = originX;
    const rowH = Math.max(...row.map((i) => i.h));
    for (let c = 0; c < row.length; c++) {
      places.push({ id: row[c].id, x, y });
      x += colW[c] + gap;
    }
    y += rowH + gap;
  }
  return places;
}

function targets(ix: NodeIndex, ids: string[]): NodeData[] {
  const picked = new Set(ids);
  const seen = new Set<string>();
  const out: NodeData[] = [];
  for (const id of ids) {
    if (seen.has(id)) continue;
    seen.add(id);
    const n = ix.byId[id];
    if (!n || n.type === "page" || n.locked || n.visible === false || !n.parentId) continue;
    if (ancestors(ix, id).some((a) => picked.has(a))) continue;
    out.push(n);
  }
  return out;
}

/** Локальные x/y. Пусто, если двигать нечего: мало объектов, замок, или сетка уже такая. */
export function planTidy(ix: NodeIndex, ids: string[], opts: TidyOptions = {}): Record<string, { x: number; y: number }> {
  const nodes = targets(ix, ids);
  const boxes: TidyBox[] = [];
  for (const n of nodes) {
    const b = absBounds(ix, n.id);
    if (!b) continue;
    boxes.push({ id: n.id, x: b.x, y: b.y, w: b.w, h: b.h });
  }
  if (boxes.length < 2) return {};
  const placed = new Map(tidyBoxes(boxes, opts).map((p) => [p.id, p]));
  const patches: Record<string, { x: number; y: number }> = {};
  for (const n of nodes) {
    const b = absBounds(ix, n.id);
    const next = placed.get(n.id);
    if (!b || !next || !n.parentId) continue;
    const dx = next.x - b.x;
    const dy = next.y - b.y;
    if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) continue;
    const m = absMatrix(ix, n.id);
    const shifted: Mat = [m[0], m[1], m[2], m[3], m[4] + dx, m[5] + dy];
    const pos = localFromAbs(ix, shifted, n.parentId, n.w, n.h);
    if (Math.abs(pos.x - n.x) < 1e-6 && Math.abs(pos.y - n.y) < 1e-6) continue;
    patches[n.id] = { x: pos.x, y: pos.y };
  }
  return patches;
}

/** Один undo. Выделение не меняется: вызывающий сам его не трогает. */
export function applyTidy(doc: Y.Doc, ids: string[], opts: TidyOptions = {}, stopUndo?: () => void): boolean {
  const patches = planTidy(freshIndex(doc), ids, opts);
  if (!Object.keys(patches).length) return false;
  commitUpdate(doc, patches, stopUndo);
  return true;
}
