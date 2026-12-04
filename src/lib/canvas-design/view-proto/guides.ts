/**
 * Ручные направляющие страницы.
 * Ось «x» — вертикальная линия (её тянут с левой линейки), ось «y» — горизонтальная (с верхней).
 * Прилипание наружу отдаёт adjustDrag. Обработчик перетаскивания объектов этот модуль сам не вызывает.
 */
import { absBounds, unionBounds, type NodeIndex } from "@/lib/canvas-ydoc";
import { RULER_PX } from "./rulers";

export type GuideAxis = "x" | "y";

export type PageGuide = {
  id: string;
  axis: GuideAxis;
  pos: number;
};

export type DragAdjustInput = {
  dx: number;
  dy: number;
  alt: boolean;
  shift: boolean;
  movingIds: string[];
  pageId: string;
  ix: NodeIndex;
  scale: number;
};

export type DragAdjustFn = (input: DragAdjustInput) => { dx: number; dy: number };

/** Порог прилипания к направляющей, в экранных пикселях. */
export const GUIDE_SNAP_PX = 6;

const identity: DragAdjustFn = (input) => ({ dx: input.dx, dy: input.dy });

let registered: DragAdjustFn | null = null;

/** Регистрация для точки расширения разработчика. null — снять. */
export function registerDragAdjust(fn: DragAdjustFn | null) {
  registered = fn;
}

/**
 * Точка, которую разработчик вызывает из move после фиксации оси Shift.
 * Alt и отсутствие регистрации оставляют dx/dy как есть.
 */
export function adjustDrag(input: DragAdjustInput): { dx: number; dy: number } {
  if (input.alt || !registered) return identity(input);
  return registered(input);
}

export function roundGuide(pos: number): number {
  const r = Math.round(pos * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
}

export function readGuides(raw: unknown): PageGuide[] {
  if (!Array.isArray(raw)) return [];
  const out: PageGuide[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const g = item as Record<string, unknown>;
    if ((g.axis !== "x" && g.axis !== "y") || typeof g.id !== "string" || !g.id) continue;
    if (typeof g.pos !== "number" || !Number.isFinite(g.pos) || seen.has(g.id)) continue;
    seen.add(g.id);
    out.push({ id: g.id, axis: g.axis, pos: g.pos });
  }
  return out;
}

export function addGuide(list: PageGuide[], guide: PageGuide): PageGuide[] {
  return [...list.filter((g) => g.id !== guide.id), guide];
}

export function moveGuide(list: PageGuide[], id: string, pos: number): PageGuide[] {
  return list.map((g) => (g.id === id ? { ...g, pos } : g));
}

export function removeGuide(list: PageGuide[], id: string): PageGuide[] {
  return list.filter((g) => g.id !== id);
}

export function guideScreen(pos: number, offset: number, scale: number): number {
  return pos * scale + offset;
}

/** Ближайшая направляющая под точкой экрана. px — допуск в экранных пикселях. */
export function hitGuide(
  guides: PageGuide[],
  view: { x: number; y: number; scale: number },
  point: { x: number; y: number },
  px = 5,
): PageGuide | null {
  if (!(view.scale > 0)) return null;
  let best: PageGuide | null = null;
  let bestD = px;
  for (const g of guides) {
    const screen = g.axis === "x" ? guideScreen(g.pos, view.x, view.scale) : guideScreen(g.pos, view.y, view.scale);
    const d = Math.abs((g.axis === "x" ? point.x : point.y) - screen);
    if (d <= bestD) {
      best = g;
      bestD = d;
    }
  }
  return best;
}

/**
 * Отпускание на своей линейке удаляет направляющую.
 * Вертикальную (ось x) — на левую полосу, горизонтальную — на верхнюю.
 * Скрытые линейки ничего не удаляют.
 */
export function droppedOnRuler(
  axis: GuideAxis,
  localX: number,
  localY: number,
  rulersVisible: boolean,
  inset = RULER_PX,
): boolean {
  if (!rulersVisible) return false;
  return (axis === "x" ? localX : localY) < inset;
}

/** Сдвиг прямоугольника, чтобы край или центр попал на направляющую. Ноль, если дальше порога. */
export function snapBoundsToGuides(
  bounds: { x: number; y: number; w: number; h: number },
  guides: PageGuide[],
  threshold: number,
): { dx: number; dy: number } {
  if (!(threshold >= 0)) return { dx: 0, dy: 0 };
  let dx = 0;
  let dy = 0;
  let bestX = threshold;
  let bestY = threshold;
  let foundX = false;
  let foundY = false;
  const xs = [bounds.x, bounds.x + bounds.w / 2, bounds.x + bounds.w];
  const ys = [bounds.y, bounds.y + bounds.h / 2, bounds.y + bounds.h];
  for (const g of guides) {
    if (g.axis === "x") {
      for (const edge of xs) {
        const d = g.pos - edge;
        const ad = Math.abs(d);
        if (ad <= bestX) {
          bestX = ad;
          dx = d;
          foundX = true;
        }
      }
    } else {
      for (const edge of ys) {
        const d = g.pos - edge;
        const ad = Math.abs(d);
        if (ad <= bestY) {
          bestY = ad;
          dy = d;
          foundY = true;
        }
      }
    }
  }
  return { dx: foundX ? dx : 0, dy: foundY ? dy : 0 };
}

/** Прилипание перемещения к направляющим страницы. Alt отключает. Shift не возвращает занулённую ось. */
export function adjustDragToGuides(input: DragAdjustInput): { dx: number; dy: number } {
  if (input.alt || !(input.scale > 0)) return { dx: input.dx, dy: input.dy };
  const guides = readGuides(input.ix.byId[input.pageId]?.guides);
  if (!guides.length) return { dx: input.dx, dy: input.dy };
  const bounds = unionBounds(input.movingIds.map((id) => absBounds(input.ix, id)));
  if (!bounds) return { dx: input.dx, dy: input.dy };
  const proposed = { x: bounds.x + input.dx, y: bounds.y + input.dy, w: bounds.w, h: bounds.h };
  const delta = snapBoundsToGuides(proposed, guides, GUIDE_SNAP_PX / input.scale);
  let dx = input.dx + delta.dx;
  let dy = input.dy + delta.dy;
  if (input.shift) {
    if (Math.abs(input.dx) >= Math.abs(input.dy)) dy = input.dy;
    else dx = input.dx;
  }
  return { dx, dy };
}
