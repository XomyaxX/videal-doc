/**
 * Маска: нижний выделенный объект становится первым ребёнком узла mask,
 * остальные рисуются внутри его контура. Снятие возвращает детей родителю.
 * groupNodes и смена типа — одна внешняя транзакция (один шаг undo).
 * ungroupNode пускает только type===group, поэтому снятие написано отдельно
 * и удаляет лишь сам узел маски, не потомков.
 */
import * as Y from "yjs";
import {
  LOCAL_ORIGIN,
  buildIndex,
  childrenOf,
  docToSnapshot,
  groupNodes,
  indicesBetween,
  localMatrix,
  moveNode,
  mul,
  nodesMap,
  updateNode,
  type Mat,
  type NodeData,
  type NodeIndex,
} from "@/lib/canvas-ydoc";
import { layerTopLevel } from "./layer-tree";
import { parsePath, transformPath } from "./path";
import { nodeShapePath } from "./shapes";

export type TraceCtx = {
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  bezierCurveTo(c1x: number, c1y: number, c2x: number, c2y: number, x: number, y: number): void;
  quadraticCurveTo(cx: number, cy: number, x: number, y: number): void;
  closePath(): void;
};

/** Обводит d. ctx.clip() не вызывает: Konva клипует сам после clipFunc. */
export function tracePath(ctx: TraceCtx, d: string) {
  ctx.beginPath();
  for (const g of parsePath(d)) {
    if (g.t === "M") ctx.moveTo(g.x, g.y);
    else if (g.t === "L") ctx.lineTo(g.x, g.y);
    else if (g.t === "C") ctx.bezierCurveTo(g.x1, g.y1, g.x2, g.y2, g.x, g.y);
    else if (g.t === "Q") ctx.quadraticCurveTo(g.x1, g.y1, g.x, g.y);
    else ctx.closePath();
  }
}

function contentFlip(n: NodeData): Mat {
  const sx = n.flipX === true ? -1 : 1;
  const sy = n.flipY === true ? -1 : 1;
  return [sx, 0, 0, sy, sx === -1 ? n.w : 0, sy === -1 ? n.h : 0];
}

/** Контур первого ребёнка в локальных координатах маски. Пусто, если ребёнка нет. */
export function maskOutline(ix: NodeIndex, maskId: string): string {
  const child = childrenOf(ix, maskId)[0];
  if (!child) return "";
  const d = nodeShapePath(child);
  if (!d) return "";
  return transformPath(d, mul(localMatrix(child), contentFlip(child)));
}

function topRoots(ix: NodeIndex, ids: string[]): NodeData[] {
  const usable = ids.filter((id) => {
    const n = ix.byId[id];
    return Boolean(n && n.type !== "page");
  });
  return layerTopLevel(ix, usable)
    .map((id) => ix.byId[id])
    .filter((n): n is NodeData => Boolean(n));
}

function siblingAfter(ix: NodeIndex, n: NodeData): string | null {
  if (!n.parentId) return null;
  const sib = childrenOf(ix, n.parentId);
  const i = sib.findIndex((s) => s.id === n.id);
  return sib[i + 1]?.index ?? null;
}

/**
 * Нижний по индексу объект — форма маски, остальные — содержимое.
 * Разные родители, страница, замок и меньше двух объектов — null, документ не меняется.
 */
export function applyMask(doc: Y.Doc, ids: string[]): string | null {
  const ix = buildIndex(docToSnapshot(doc).nodes);
  const roots = topRoots(ix, ids).filter((n) => !n.locked);
  if (roots.length < 2) return null;
  const parent = roots[0].parentId;
  if (!parent || roots.some((n) => n.parentId !== parent)) return null;
  let maskId: string | null = null;
  doc.transact(() => {
    const g = groupNodes(doc, roots.map((n) => n.id), LOCAL_ORIGIN);
    if (!g) return;
    updateNode(doc, g, { type: "mask", name: "Маска" }, LOCAL_ORIGIN);
    maskId = g;
  }, LOCAL_ORIGIN);
  return maskId;
}

/** Дети масок возвращаются в родителя на место маски. Удаляется только узел маски. */
export function releaseMasks(doc: Y.Doc, ids: string[]): string[] {
  const out: string[] = [];
  doc.transact(() => {
    for (const id of ids) {
      const ix = buildIndex(docToSnapshot(doc).nodes);
      const g = ix.byId[id];
      if (!g || g.type !== "mask" || !g.parentId || g.locked) continue;
      const kids = childrenOf(ix, id);
      const keys = indicesBetween(g.index, siblingAfter(ix, g), kids.length);
      kids.forEach((k, i) => moveNode(doc, k.id, g.parentId!, keys[i], LOCAL_ORIGIN, ix));
      nodesMap(doc).delete(id);
      for (const k of kids) out.push(k.id);
    }
  }, LOCAL_ORIGIN);
  return out;
}

/**
 * Все верхние узлы — маски: снять. Иначе собрать маску.
 * Возвращает id маски, id детей после снятия или null.
 */
export function toggleMask(doc: Y.Doc, ids: string[]): string | string[] | null {
  const ix = buildIndex(docToSnapshot(doc).nodes);
  const roots = topRoots(ix, ids);
  if (!roots.length) return null;
  if (roots.every((n) => n.type === "mask")) {
    const open = roots.filter((n) => !n.locked).map((n) => n.id);
    if (!open.length) return null;
    const kids = releaseMasks(doc, open);
    return kids.length ? kids : null;
  }
  return applyMask(doc, ids);
}
