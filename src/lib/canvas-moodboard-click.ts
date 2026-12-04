// Холст, мудборд, волна 3b, п.5: клик внутри фигуры без заливки и по пустому месту секции выделяет их (как FigJam).
// Excalidraw 0.18 попадает в прозрачную фигуру только по контуру, а секцию (frame) — только по заголовку.
// Это запасной выбор ПОСЛЕ Excalidraw: зовём, только если короткий клик ничего не выделил.

export type ClickElement = {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
  backgroundColor: string;
  isDeleted: boolean;
  locked: boolean;
  groupIds: readonly string[];
  frameId?: string | null;
  customData?: Record<string, unknown> | null;
};

const SHAPES = new Set(["rectangle", "ellipse", "diamond"]);
const FRAMES = new Set(["frame", "magicframe"]);

export function isTransparentBg(bg: string | undefined): boolean {
  const v = (bg || "").trim().toLowerCase();
  return v === "" || v === "transparent" || /^#[0-9a-f]{6}00$/.test(v) || /^#[0-9a-f]{3}0$/.test(v);
}

/** Точка в локальных координатах элемента (снят поворот вокруг центра). */
function toLocal(el: ClickElement, p: { x: number; y: number }) {
  const cx = el.x + el.width / 2;
  const cy = el.y + el.height / 2;
  const c = Math.cos(-el.angle);
  const s = Math.sin(-el.angle);
  const dx = p.x - cx;
  const dy = p.y - cy;
  return { dx: dx * c - dy * s, dy: dx * s + dy * c };
}

export function pointInside(el: ClickElement, p: { x: number; y: number }): boolean {
  const w = Math.abs(el.width) / 2;
  const h = Math.abs(el.height) / 2;
  if (w < 1 || h < 1) return false;
  const { dx, dy } = toLocal(el, p);
  if (el.type === "ellipse") return (dx * dx) / (w * w) + (dy * dy) / (h * h) <= 1;
  if (el.type === "diamond") return Math.abs(dx) / w + Math.abs(dy) / h <= 1;
  return Math.abs(dx) <= w && Math.abs(dy) <= h;
}

export type ClickPick = { selectedElementIds: Record<string, true>; selectedGroupIds: Record<string, true> };

/**
 * Сверху вниз по z-порядку (последний элемент сцены — верхний):
 * - первая прозрачная фигура или секция под точкой — выбор (группа — целиком, по внешней группе);
 * - любой другой элемент, чья рамка накрывает точку (заливка, текст, фото, линия, заблокированный), — отказ:
 *   это решает сам Excalidraw, поверх него не выбираем.
 */
export function clickSelectFallback(elements: readonly ClickElement[], p: { x: number; y: number }, editingGroupId?: string | null): ClickPick | null {
  const live = elements.filter((e) => !e.isDeleted);
  for (let i = live.length - 1; i >= 0; i--) {
    const el = live[i];
    // Волна 4, п.59: фон цветной секции — это «пустое место секции», а не препятствие.
    if (typeof el.customData?.vdSectionBg === "string") continue;
    const candidate = (SHAPES.has(el.type) && isTransparentBg(el.backgroundColor)) || FRAMES.has(el.type);
    if (!candidate) {
      if (el.type === "text" || el.type === "line" || el.type === "arrow" || el.type === "freedraw") continue; // тонкие: попадание по рамке не значит «накрывает»
      if (pointInside({ ...el, type: "rectangle" }, p)) return null;
      continue;
    }
    if (!pointInside(el, p)) continue;
    if (el.locked) return null;
    const outer = el.groupIds.length ? el.groupIds[el.groupIds.length - 1] : null;
    if (outer && outer !== editingGroupId) {
      const ids: Record<string, true> = {};
      for (const m of live) if (m.groupIds.includes(outer)) ids[m.id] = true;
      return { selectedElementIds: ids, selectedGroupIds: { [outer]: true } };
    }
    return { selectedElementIds: { [el.id]: true }, selectedGroupIds: {} };
  }
  return null;
}

/** Короткий клик: левая кнопка, без модификаторов, сдвиг меньше 4 px. */
export function isPlainClick(
  down: { x: number; y: number; button: number; shift: boolean; mod: boolean; alt: boolean },
  up: { x: number; y: number },
  slop = 4,
): boolean {
  if (down.button !== 0 || down.shift || down.mod || down.alt) return false;
  return Math.hypot(up.x - down.x, up.y - down.y) < slop;
}

/** Shift+клик (волна 4, «Соединить»): левая кнопка, только Shift, сдвиг меньше 4 px. */
export function isShiftClick(
  down: { x: number; y: number; button: number; shift: boolean; mod: boolean; alt: boolean },
  up: { x: number; y: number },
  slop = 4,
): boolean {
  return down.button === 0 && down.shift && !down.mod && !down.alt && Math.hypot(up.x - down.x, up.y - down.y) < slop;
}

/**
 * Shift+клик внутри прозрачной фигуры/секции добавляет её к выделению (как FigJam). Excalidraw в такую точку не
 * попадает и выделение не меняет: если оно осталось прежним, а найденного объекта в нём нет — дописываем его.
 */
export function shiftClickAdd(
  before: Record<string, boolean>,
  after: Record<string, boolean>,
  pick: ClickPick | null,
): ClickPick | null {
  if (!pick) return null;
  const a = Object.keys(before).filter((k) => before[k]).sort().join("|");
  const b = Object.keys(after).filter((k) => after[k]).sort().join("|");
  if (a !== b) return null; // Excalidraw что-то сделал сам
  if (Object.keys(pick.selectedElementIds).every((k) => before[k])) return null; // уже выделен
  const ids: Record<string, true> = {};
  for (const k of Object.keys(after)) if (after[k]) ids[k] = true;
  for (const k of Object.keys(pick.selectedElementIds)) ids[k] = true;
  return { selectedElementIds: ids, selectedGroupIds: pick.selectedGroupIds };
}
