/** Экранные/мировые координаты и попадания для редактора. */
import { absBounds, absMatrix, apply, childrenOf, invert, isContainer, type Mat, type NodeData, type NodeIndex, type Point } from "@/lib/canvas-ydoc";

export type View = { x: number; y: number; scale: number };
export type Box = { x: number; y: number; w: number; h: number };

/** Порог в экранных пикселях: короче — клик, дальше — жест (перемещение или рамка, см. pendingDragAction). */
export const MARQUEE_DRAG_PX = 3;

export const toWorld = (v: View, p: Point): Point => ({ x: (p.x - v.x) / v.scale, y: (p.y - v.y) / v.scale });
export const toScreen = (v: View, p: Point): Point => ({ x: p.x * v.scale + v.x, y: p.y * v.scale + v.y });

/** Точка мира внутри узла (с учётом поворотов всех предков). */
export function pointInNode(ix: NodeIndex, id: string, p: Point) {
  const n = ix.byId[id];
  if (!n) return false;
  const l = apply(invert(absMatrix(ix, id)), p);
  return l.x >= 0 && l.y >= 0 && l.x <= n.w && l.y <= n.h;
}

/** Самый глубокий видимый незаблокированный frame под точкой (куда класть новый объект), иначе страница. */
export function containerAt(ix: NodeIndex, pageId: string, p: Point, exclude: Set<string> = new Set()): string {
  let cur = pageId;
  for (;;) {
    const kids = (ix.children[cur] ?? []).filter((c) => c.type === "frame" && c.visible !== false && !c.locked && !exclude.has(c.id));
    // верхний по z — последний
    const hit = [...kids].reverse().find((c) => pointInNode(ix, c.id, p));
    if (!hit) return cur;
    cur = hit.id;
  }
}

/** Линейная часть обратной матрицы родителя: перевод сдвига в мире в сдвиг в координатах родителя. */
export function deltaToParent(ix: NodeIndex, parentId: string | null, d: Point): Point {
  const m: Mat = invert(absMatrix(ix, parentId));
  return { x: m[0] * d.x + m[2] * d.y, y: m[1] * d.x + m[3] * d.y };
}

/** Какой узел выделять по клику (Figma-подобно): группа поглощает клик по детям; Ctrl — глубоко. */
export function selectableFor(ix: NodeIndex, hitId: string, deep: boolean): string | null {
  const chain: NodeData[] = [];
  let cur: NodeData | undefined = ix.byId[hitId];
  while (cur && cur.type !== "page") {
    chain.push(cur);
    cur = cur.parentId ? ix.byId[cur.parentId] : undefined;
  }
  if (!chain.length) return null;
  if (chain.some((n) => n.locked)) return null;
  if (deep) return chain[0].id;
  // самая внешняя группа в цепочке, иначе сам узел. QA P2-8: маска и булева группа поглощают клик так же,
  // иначе ПКМ по маске выделял ребёнка, и «Снять маску» / повторный Ctrl+Alt+M не срабатывали
  let pick = chain[0];
  for (const n of chain) if (n.type === "group" || n.type === "mask" || n.type === "boolean") pick = n;
  return pick.id;
}

export function isTopFrameWithKids(ix: NodeIndex, n: NodeData | undefined) {
  return Boolean(n && n.type === "frame" && n.parentId && ix.byId[n.parentId]?.type === "page" && (ix.children[n.id]?.length ?? 0) > 0);
}

export function rectsIntersect(a: Box, b: Box) {
  return a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;
}

/** b целиком внутри a (границы входят). */
export function rectContains(a: Box, b: Box) {
  return b.x >= a.x && b.y >= a.y && b.x + b.w <= a.x + a.w && b.y + b.h <= a.y + a.h;
}

export type MarqueeMode = "touch" | "contain";

/** Волна 2 п.2 (решение владельца 24.11): «только целиком» — Ctrl/⌘; Alt на рамку не влияет (Alt+drag — дубль). */
export function marqueeModeFor(mods: { ctrlKey: boolean; metaKey: boolean; altKey: boolean }): MarqueeMode {
  return mods.ctrlKey || mods.metaKey ? "contain" : "touch";
}

/** Группоподобные контейнеры: задели — выделяется целиком, как клик по ребёнку (см. selectableFor). */
const GROUP_LIKE = new Set<NodeData["type"]>(["group", "mask", "boolean"]);

/**
 * Объекты под рамкой выделения (волна 1, п.1 — как в Figma).
 * touch (по умолчанию): берётся всё, что рамка задела. contain (Alt): только целиком попавшее.
 * Целиком попавший узел выделяется сам. Задетая группа / маска / булева — целиком.
 * Задетый, но не покрытый фрейм / секция / компонент сам не выделяется: проверка проваливается в потомков.
 * Скрытые и залоченные пропускаются, в их детей не заходим.
 */
export function marqueeHits(ix: NodeIndex, rootId: string, box: Box, opts: { mode?: MarqueeMode } = {}): string[] {
  const touch = (opts.mode ?? "touch") === "touch";
  const out: string[] = [];
  const walk = (parentId: string) => {
    for (const n of childrenOf(ix, parentId)) {
      if (n.visible === false || n.locked) continue;
      const b = absBounds(ix, n.id);
      if (!b) continue;
      if (rectContains(box, b)) {
        out.push(n.id);
        continue;
      }
      if (!rectsIntersect(box, b)) continue;
      if (touch && GROUP_LIKE.has(n.type)) {
        out.push(n.id);
        continue;
      }
      if (isContainer(n)) {
        walk(n.id);
        continue;
      }
      if (touch) out.push(n.id);
    }
  };
  walk(rootId);
  return out;
}

/**
 * Волна 1, п.2: что делает протягивание после нажатия на невыделенный объект.
 * Как в Figma: объект сразу выделяется и едет. Исключение — фон верхнего фрейма с содержимым:
 * оттуда тянут рамку по детям; сам такой фрейм двигают за название (viaLabel).
 */
export function pendingDragAction(opts: { ix: NodeIndex; hitId: string; viaLabel: boolean }): "move" | "marquee" {
  if (opts.viaLabel) return "move";
  return isTopFrameWithKids(opts.ix, opts.ix.byId[opts.hitId]) ? "marquee" : "move";
}

export type SelectDown =
  | { action: "marquee"; base: string[] }
  | { action: "move"; next: string[] }
  | { action: "pending"; hitId: string; base: string[]; next: string[] }
  | { action: "toggle-off"; next: string[] };

/**
 * Разбор mousedown инструмента «выделение».
 * Пустое место — рамка. Уже выделенный объект — перетаскивание.
 * Невыделенный — pending: клик выделит его; движение дальше порога — перемещение
 * или рамка, решает pendingDragAction.
 * Shift-клик по уже выделенному снимает его и не начинает жест.
 */
export function selectOnDown(opts: { hitId: string | null; selected: string[]; shift: boolean }): SelectDown {
  const { hitId, selected, shift } = opts;
  if (!hitId) return { action: "marquee", base: shift ? selected : [] };
  if (shift && selected.includes(hitId)) return { action: "toggle-off", next: selected.filter((id) => id !== hitId) };
  if (selected.includes(hitId)) return { action: "move", next: selected };
  const next = shift ? [...selected, hitId] : [hitId];
  return { action: "pending", hitId, base: shift ? selected : [], next };
}

export function pendingBecomesMarquee(screenDist: number) {
  return screenDist >= MARQUEE_DRAG_PX;
}

export { isContainer };
