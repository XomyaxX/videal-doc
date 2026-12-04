/**
 * Волна 1, п.3: рамка выделения в мудборде (Excalidraw 0.18) по пересечению, как в Figma/FigJam.
 * Excalidraw сам выделяет только целиком попавшее; после отпускания рамки дополняем выделение
 * задетыми элементами. Чистая функция — без Excalidraw, чтобы тестировать в node.
 */
export type MarqueeElement = {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
  groupIds: readonly string[];
  frameId: string | null;
  isDeleted: boolean;
  locked: boolean;
  containerId?: string | null;
  points?: readonly (readonly [number, number])[];
};

export type MarqueeBox = { x: number; y: number; width: number; height: number };
type Rect = { x1: number; y1: number; x2: number; y2: number };

const FRAME_TYPES = new Set(["frame", "magicframe"]);

function normBox(b: MarqueeBox): Rect {
  return {
    x1: Math.min(b.x, b.x + b.width),
    y1: Math.min(b.y, b.y + b.height),
    x2: Math.max(b.x, b.x + b.width),
    y2: Math.max(b.y, b.y + b.height),
  };
}

/** Габарит элемента в сцене с учётом точек (линии, стрелки, карандаш) и поворота вокруг центра. */
export function elementRect(e: MarqueeElement): Rect {
  let x1 = e.x;
  let y1 = e.y;
  let x2 = e.x + e.width;
  let y2 = e.y + e.height;
  if (e.points && e.points.length) {
    const xs = e.points.map((p) => e.x + p[0]);
    const ys = e.points.map((p) => e.y + p[1]);
    x1 = Math.min(...xs);
    y1 = Math.min(...ys);
    x2 = Math.max(...xs);
    y2 = Math.max(...ys);
  }
  if (!e.angle) return { x1, y1, x2, y2 };
  const cx = (x1 + x2) / 2;
  const cy = (y1 + y2) / 2;
  const cos = Math.cos(e.angle);
  const sin = Math.sin(e.angle);
  const corners = [
    [x1, y1],
    [x2, y1],
    [x2, y2],
    [x1, y2],
  ].map(([px, py]) => [cx + (px - cx) * cos - (py - cy) * sin, cy + (px - cx) * sin + (py - cy) * cos]);
  return {
    x1: Math.min(...corners.map((c) => c[0])),
    y1: Math.min(...corners.map((c) => c[1])),
    x2: Math.max(...corners.map((c) => c[0])),
    y2: Math.max(...corners.map((c) => c[1])),
  };
}

const intersects = (a: Rect, b: Rect) => a.x1 <= b.x2 && b.x1 <= a.x2 && a.y1 <= b.y2 && b.y1 <= a.y2;
const contains = (a: Rect, b: Rect) => b.x1 >= a.x1 && b.y1 >= a.y1 && b.x2 <= a.x2 && b.y2 <= a.y2;

/**
 * Выделение после рамки. selectedIds — то, что Excalidraw уже выделил (в т.ч. база Shift) — сохраняется.
 * null — не вмешиваемся (идёт редактирование группы).
 */
export function moodboardMarqueeSelection(opts: {
  elements: readonly MarqueeElement[];
  box: MarqueeBox;
  selectedIds: Readonly<Record<string, boolean>>;
  editingGroupId?: string | null;
}): { selectedElementIds: Record<string, true>; selectedGroupIds: Record<string, boolean> } | null {
  if (opts.editingGroupId) return null;
  const box = normBox(opts.box);
  const live = opts.elements.filter((e) => !e.isDeleted);
  const selectedElementIds: Record<string, true> = {};
  const selectedGroupIds: Record<string, boolean> = {};
  for (const [id, on] of Object.entries(opts.selectedIds)) if (on) selectedElementIds[id] = true;

  const frames = new Set(live.filter((e) => FRAME_TYPES.has(e.type) && !e.locked && contains(box, elementRect(e))).map((e) => e.id));
  for (const id of frames) selectedElementIds[id] = true;

  for (const e of live) {
    if (e.locked || FRAME_TYPES.has(e.type) || e.containerId) continue;
    if (e.frameId && frames.has(e.frameId)) continue;
    if (!intersects(box, elementRect(e))) continue;
    const outer = e.groupIds[e.groupIds.length - 1];
    if (!outer) {
      selectedElementIds[e.id] = true;
      continue;
    }
    selectedGroupIds[outer] = true;
    for (const m of live) if (m.groupIds.includes(outer) && !m.locked) selectedElementIds[m.id] = true;
  }
  return { selectedElementIds, selectedGroupIds };
}
