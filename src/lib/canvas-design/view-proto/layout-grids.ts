/**
 * Сетки фрейма: колонки, строки и квадратная сетка.
 * Поле узла layoutGrids необязательное. Прилипание — через adjustDrag, не через обработчик move.
 */
import { absBounds, absMatrix, apply, descendants, unionBounds, type NodeIndex } from "@/lib/canvas-ydoc";
import { GUIDE_SNAP_PX, readGuides, type DragAdjustInput } from "./guides";

export type GridKind = "grid" | "columns" | "rows";

export type LayoutGrid = {
  id: string;
  kind: GridKind;
  /** Для колонок и строк — число полос. Для сетки — шаг в пикселях. */
  count: number;
  gutter: number;
  margin: number;
  color: string;
};

export type GridBand = { x: number; y: number; w: number; h: number };

export type GridShape =
  | { kind: "band"; x: number; y: number; w: number; h: number }
  | { kind: "line"; x1: number; y1: number; x2: number; y2: number };

const COLOR = "#F24822";
const COUNT_MAX = 24;
const STEP_MAX = 512;
export const GRID_LINE_CAP = 200;

let gridsShown = true;

/** Прятать прилипание, когда сетки выключены хоткеем. Показ линий решает интерфейс. */
export function setLayoutGridsSnap(on: boolean) {
  gridsShown = on;
}

export function defaultLayoutGrid(kind: GridKind, id: string): LayoutGrid {
  if (kind === "grid") return { id, kind, count: 8, gutter: 0, margin: 0, color: COLOR };
  if (kind === "rows") return { id, kind, count: 3, gutter: 16, margin: 0, color: COLOR };
  return { id, kind: "columns", count: 5, gutter: 16, margin: 0, color: COLOR };
}

function clamp(v: number, min: number, max: number) {
  return Math.min(max, Math.max(min, v));
}

function normalize(item: unknown): LayoutGrid | null {
  if (!item || typeof item !== "object") return null;
  const g = item as Record<string, unknown>;
  if (g.kind !== "grid" && g.kind !== "columns" && g.kind !== "rows") return null;
  if (typeof g.id !== "string" || !g.id) return null;
  if (typeof g.count !== "number" || !Number.isFinite(g.count)) return null;
  const gutter = typeof g.gutter === "number" && Number.isFinite(g.gutter) ? clamp(g.gutter, 0, 1000) : 0;
  const margin = typeof g.margin === "number" && Number.isFinite(g.margin) ? clamp(g.margin, 0, 10000) : 0;
  const color = typeof g.color === "string" && /^#[0-9a-fA-F]{6}$/.test(g.color) ? g.color.toUpperCase() : COLOR;
  const count = g.kind === "grid"
    ? clamp(Math.round(g.count), 1, STEP_MAX)
    : clamp(Math.round(g.count), 1, COUNT_MAX);
  return { id: g.id, kind: g.kind, count, gutter, margin, color };
}

export function readLayoutGrids(raw: unknown): LayoutGrid[] {
  if (!Array.isArray(raw)) return [];
  const out: LayoutGrid[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const g = normalize(item);
    if (!g || seen.has(g.id)) continue;
    seen.add(g.id);
    out.push(g);
  }
  return out;
}

/** Колонки на всю высоту фрейма. Ширина полосы делится поровну между полями. */
export function columnBands(w: number, h: number, count: number, gutter: number, margin: number): GridBand[] {
  const n = Math.max(1, Math.floor(count));
  const inner = w - margin * 2;
  const gaps = gutter * Math.max(0, n - 1);
  if (!(w > 0) || !(h > 0) || inner <= 0 || gaps >= inner) return [];
  const span = (inner - gaps) / n;
  if (!(span > 0)) return [];
  const out: GridBand[] = [];
  for (let i = 0; i < n; i++) out.push({ x: margin + i * (span + gutter), y: 0, w: span, h });
  return out;
}

/** Строки на всю ширину фрейма. */
export function rowBands(w: number, h: number, count: number, gutter: number, margin: number): GridBand[] {
  return columnBands(h, w, count, gutter, margin).map((b) => ({ x: 0, y: b.x, w, h: b.w }));
}

/** Линии квадратной сетки. count здесь — шаг. Не больше GRID_LINE_CAP на ось. */
export function gridLinePositions(length: number, step: number, margin: number): number[] {
  const s = Math.max(1, step);
  const end = length - margin;
  if (!(length > 0) || end < margin) return [];
  const out: number[] = [];
  for (let p = margin; p <= end + 1e-6 && out.length < GRID_LINE_CAP; p += s) out.push(p);
  return out;
}

export function gridShapes(grid: LayoutGrid, w: number, h: number): GridShape[] {
  if (grid.kind === "columns") {
    return columnBands(w, h, grid.count, grid.gutter, grid.margin).map((b) => ({ kind: "band", ...b }));
  }
  if (grid.kind === "rows") {
    return rowBands(w, h, grid.count, grid.gutter, grid.margin).map((b) => ({ kind: "band", ...b }));
  }
  const out: GridShape[] = [];
  for (const x of gridLinePositions(w, grid.count, grid.margin)) out.push({ kind: "line", x1: x, y1: 0, x2: x, y2: h });
  for (const y of gridLinePositions(h, grid.count, grid.margin)) out.push({ kind: "line", x1: 0, y1: y, x2: w, y2: y });
  return out;
}

export function framesWithLayoutGrids(ix: NodeIndex, pageId: string) {
  if (!pageId || !ix.byId[pageId]) return [];
  const out: { id: string; w: number; h: number; grids: LayoutGrid[] }[] = [];
  for (const id of descendants(ix, pageId)) {
    const n = ix.byId[id];
    if (!n || n.type !== "frame" || n.visible === false || !(n.w > 0) || !(n.h > 0)) continue;
    const grids = readLayoutGrids(n.layoutGrids);
    if (grids.length) out.push({ id, w: n.w, h: n.h, grids });
  }
  return out;
}

function pushAxis(xs: number[], ys: number[], ix: NodeIndex, id: string, w: number, h: number, vertical: boolean, local: number) {
  const m = absMatrix(ix, id);
  if (vertical) {
    const a = apply(m, { x: local, y: 0 });
    const b = apply(m, { x: local, y: h });
    if (Math.abs(a.x - b.x) <= 0.5 && Math.abs(a.y - b.y) > 0.5) xs.push((a.x + b.x) / 2);
    return;
  }
  const a = apply(m, { x: 0, y: local });
  const b = apply(m, { x: w, y: local });
  if (Math.abs(a.y - b.y) <= 0.5 && Math.abs(a.x - b.x) > 0.5) ys.push((a.y + b.y) / 2);
}

/** Мировые координаты осевых линий сетки. Повёрнутый фрейм не даёт оси — сдвиг объекта осевой. */
export function layoutSnapAxes(ix: NodeIndex, pageId: string): { xs: number[]; ys: number[] } {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const frame of framesWithLayoutGrids(ix, pageId)) {
    for (const g of frame.grids) {
      if (g.kind === "columns") {
        for (const b of columnBands(frame.w, frame.h, g.count, g.gutter, g.margin)) {
          pushAxis(xs, ys, ix, frame.id, frame.w, frame.h, true, b.x);
          pushAxis(xs, ys, ix, frame.id, frame.w, frame.h, true, b.x + b.w);
        }
      } else if (g.kind === "rows") {
        for (const b of rowBands(frame.w, frame.h, g.count, g.gutter, g.margin)) {
          pushAxis(xs, ys, ix, frame.id, frame.w, frame.h, false, b.y);
          pushAxis(xs, ys, ix, frame.id, frame.w, frame.h, false, b.y + b.h);
        }
      } else {
        for (const x of gridLinePositions(frame.w, g.count, g.margin)) pushAxis(xs, ys, ix, frame.id, frame.w, frame.h, true, x);
        for (const y of gridLinePositions(frame.h, g.count, g.margin)) pushAxis(xs, ys, ix, frame.id, frame.w, frame.h, false, y);
      }
    }
  }
  return { xs, ys };
}

export function snapToAxes(
  bounds: { x: number; y: number; w: number; h: number },
  xs: number[],
  ys: number[],
  threshold: number,
): { dx: number; dy: number } {
  if (!(threshold >= 0)) return { dx: 0, dy: 0 };
  let dx = 0;
  let dy = 0;
  let bestX = threshold;
  let bestY = threshold;
  let foundX = false;
  let foundY = false;
  const edgesX = [bounds.x, bounds.x + bounds.w / 2, bounds.x + bounds.w];
  const edgesY = [bounds.y, bounds.y + bounds.h / 2, bounds.y + bounds.h];
  for (const pos of xs) {
    for (const edge of edgesX) {
      const d = pos - edge;
      const ad = Math.abs(d);
      if (ad <= bestX) {
        bestX = ad;
        dx = d;
        foundX = true;
      }
    }
  }
  for (const pos of ys) {
    for (const edge of edgesY) {
      const d = pos - edge;
      const ad = Math.abs(d);
      if (ad <= bestY) {
        bestY = ad;
        dy = d;
        foundY = true;
      }
    }
  }
  return { dx: foundX ? dx : 0, dy: foundY ? dy : 0 };
}

/**
 * Прилипание к ручным направляющим и к видимым сеткам фрейма.
 * Эту функцию регистрирует мост. Alt отключает всё. Shift не возвращает занулённую ось.
 */
export function adjustDragScene(input: DragAdjustInput): { dx: number; dy: number } {
  if (input.alt || !(input.scale > 0)) return { dx: input.dx, dy: input.dy };
  const guides = readGuides(input.ix.byId[input.pageId]?.guides);
  const grid = gridsShown ? layoutSnapAxes(input.ix, input.pageId) : { xs: [], ys: [] };
  const xs = [...guides.filter((g) => g.axis === "x").map((g) => g.pos), ...grid.xs];
  const ys = [...guides.filter((g) => g.axis === "y").map((g) => g.pos), ...grid.ys];
  if (!xs.length && !ys.length) return { dx: input.dx, dy: input.dy };
  const bounds = unionBounds(input.movingIds.map((id) => absBounds(input.ix, id)));
  if (!bounds) return { dx: input.dx, dy: input.dy };
  const proposed = { x: bounds.x + input.dx, y: bounds.y + input.dy, w: bounds.w, h: bounds.h };
  const delta = snapToAxes(proposed, xs, ys, GUIDE_SNAP_PX / input.scale);
  let dx = input.dx + delta.dx;
  let dy = input.dy + delta.dy;
  if (input.shift) {
    if (Math.abs(input.dx) >= Math.abs(input.dy)) dy = input.dy;
    else dx = input.dx;
  }
  return { dx, dy };
}
