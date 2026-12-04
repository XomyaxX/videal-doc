/** Смена родителя при перетаскивании на холсте (поведение как в Figma). Без миграции БД.
 *  Обработка dragmove/dragend живёт здесь, чтобы позже встроить snap() (направляющие).
 *  Ctrl и Alt во время перетаскивания не перехватываются — оставляем их snap(). */
import type * as Y from "yjs";
import { containerAt, deltaToParent } from "../app/(office)/canvas/[id]/design/geom";
import {
  LOCAL_ORIGIN,
  buildIndex,
  descendants,
  docToSnapshot,
  indexBetween,
  lastChildIndex,
  moveNode,
  updateNodes,
  type NodeData,
  type NodeIndex,
  type Point,
} from "./canvas-ydoc";

/** Порог в экранных пикселях, как у рамки выделения: меньше — жест ещё не начался. */
export const MOVE_DRAG_PX = 3;

const r1 = (v: number) => Math.round(v * 10) / 10;

/** Вход для будущих направляющих. Ctrl/Alt доходят как есть и здесь не интерпретируются. */
export type SnapInput = {
  dx: number;
  dy: number;
  world: Point;
  start: Point;
  shiftKey: boolean;
  altKey: boolean;
  ctrlKey: boolean;
  nodeIds: string[];
};
export type SnapFn = (input: SnapInput) => { dx: number; dy: number };

/** Перетаскиваемые корни и все их потомки — их нельзя выбрать как новый родитель. */
export function reparentExclude(ix: NodeIndex, ids: string[]): Set<string> {
  const out = new Set<string>();
  for (const id of ids) {
    if (!ix.byId[id]) continue;
    out.add(id);
    for (const d of descendants(ix, id)) out.add(d);
  }
  return out;
}

/**
 * Родитель в момент отпускания: самый глубокий видимый незаблокированный фрейм
 * под курсором (вложенные тоже), без самих перетаскиваемых и их потомков.
 * Если под курсором нет фрейма — страница (полотно).
 */
export function dropParentAt(ix: NodeIndex, pageId: string, cursor: Point, exclude: Set<string> = new Set()): string {
  return containerAt(ix, pageId, cursor, exclude);
}

/** С зажатым пробелом объект остаётся в своём фрейме. */
export function shouldReparent(spaceHeld: boolean): boolean {
  return !spaceHeld;
}

/** Id целевого фрейма для подсветки (не страница, не при зажатом пробеле). */
export function highlightDropParent(opts: {
  spaceHeld: boolean;
  ix: NodeIndex;
  pageId: string;
  cursor: Point;
  nodeIds: string[];
}): string | null {
  if (!shouldReparent(opts.spaceHeld) || !opts.pageId) return null;
  const pid = dropParentAt(opts.ix, opts.pageId, opts.cursor, reparentExclude(opts.ix, opts.nodeIds));
  return pid && pid !== opts.pageId ? pid : null;
}

/** Корни, которые во время жеста рисуются поверх, вне clip родителя. */
export function liftIdsFromDrags(drags: { nodeIds: string[] }[]): Set<string> {
  const s = new Set<string>();
  for (const d of drags) for (const id of d.nodeIds) s.add(id);
  return s;
}

/**
 * Один кадр перетаскивания: осевой сдвиг (Shift), затем необязательный snap().
 * Ctrl и Alt в расчёт не входят — только передаются в snap, если он задан.
 */
export function planDragMove(opts: {
  start: Point;
  world: Point;
  scale: number;
  alreadyMoved: boolean;
  shiftKey: boolean;
  altKey: boolean;
  ctrlKey: boolean;
  spaceHeld: boolean;
  ix: NodeIndex;
  pageId: string;
  nodeIds: string[];
  snap?: SnapFn;
}): { ignore: true } | { ignore: false; dx: number; dy: number; dropParentId: string | null } {
  let dx = opts.world.x - opts.start.x;
  let dy = opts.world.y - opts.start.y;
  if (!opts.alreadyMoved && Math.hypot(dx, dy) * opts.scale < MOVE_DRAG_PX) return { ignore: true };
  if (opts.shiftKey) {
    if (Math.abs(dx) > Math.abs(dy)) dy = 0;
    else dx = 0;
  }
  if (opts.snap) {
    const s = opts.snap({
      dx,
      dy,
      world: opts.world,
      start: opts.start,
      shiftKey: opts.shiftKey,
      altKey: opts.altKey,
      ctrlKey: opts.ctrlKey,
      nodeIds: opts.nodeIds,
    });
    dx = s.dx;
    dy = s.dy;
  }
  return {
    ignore: false,
    dx,
    dy,
    dropParentId: highlightDropParent({
      spaceHeld: opts.spaceHeld,
      ix: opts.ix,
      pageId: opts.pageId,
      cursor: opts.world,
      nodeIds: opts.nodeIds,
    }),
  };
}

export type MoveStart = { x: number; y: number; parentId: string | null };

/** Итог жеста: локальные патчи x/y и новый родитель (null — не менять, если пробел). */
export function planDragEnd(opts: {
  starts: Record<string, MoveStart>;
  dx: number;
  dy: number;
  ix: NodeIndex;
  pageId: string;
  cursor: Point;
  spaceHeld: boolean;
}): { patches: Record<string, Partial<NodeData>>; roots: string[]; newParent: string | null } {
  const roots = Object.keys(opts.starts);
  const patches: Record<string, Partial<NodeData>> = {};
  for (const [id, s] of Object.entries(opts.starts)) {
    const d = deltaToParent(opts.ix, s.parentId, { x: opts.dx, y: opts.dy });
    patches[id] = { x: r1(s.x + d.x), y: r1(s.y + d.y) };
  }
  let newParent: string | null = null;
  if (shouldReparent(opts.spaceHeld) && opts.pageId) {
    newParent = dropParentAt(opts.ix, opts.pageId, opts.cursor, reparentExclude(opts.ix, roots));
  }
  return { patches, roots, newParent };
}

/**
 * Сдвиг x/y и, если newParentId задан, перенос корней в него — одна Yjs-транзакция (один шаг undo).
 * moveNode пересчитывает локальные x/y/rotation, абсолютная позиция на экране не меняется.
 * Узлы, которые уже в целевом родителе, только сдвигаются, порядок среди них не трогаем.
 * Остальные дописываются поверх детей нового родителя, в исходном относительном порядке.
 */
export function applyMoveAndReparent(
  doc: Y.Doc,
  patches: Record<string, Partial<NodeData>>,
  ids: string[],
  newParentId: string | null,
  origin: unknown = LOCAL_ORIGIN,
  after?: (ids: string[]) => void,
): void {
  doc.transact(() => {
    if (Object.keys(patches).length) updateNodes(doc, patches, origin);
    if (newParentId && ids.length) {
      let ix = buildIndex(docToSnapshot(doc).nodes);
      const moving = ids.filter((id) => {
        const n = ix.byId[id];
        return Boolean(n && n.parentId && n.parentId !== newParentId);
      });
      if (moving.length) {
        let last = lastChildIndex(ix, newParentId);
        for (const id of moving) {
          const key = indexBetween(last, null);
          if (!moveNode(doc, id, newParentId, key, origin, ix)) continue;
          last = key;
          ix = buildIndex(docToSnapshot(doc).nodes);
        }
      }
    }
    after?.(ids);
  }, origin);
}
