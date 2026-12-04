/**
 * «Вставить сюда» — центр буфера в точку клика.
 * «Вставить с заменой» — копия первого корня буфера занимает рамку каждого выделенного узла.
 */
import * as Y from "yjs";
import {
  LOCAL_ORIGIN,
  buildIndex,
  cloneSubtrees,
  deleteNodes,
  docToSnapshot,
  indexBetween,
  insertNodes,
  lastChildIndex,
  localFromAbs,
  localMatrix,
  type NodeData,
} from "@/lib/canvas-ydoc";
import { layerTopLevel } from "./layer-tree";

export type DesignClip = {
  vdDesign?: number;
  roots: string[];
  absRoots?: Record<string, { x: number; y: number; rotation: number }>;
  nodes: Record<string, NodeData>;
};

export function parseDesignClip(text: string): DesignClip | null {
  try {
    const data = JSON.parse(text) as DesignClip;
    if (data?.vdDesign !== 1 || !Array.isArray(data.roots) || !data.nodes) return null;
    return data;
  } catch {
    return null;
  }
}

const r6 = (v: number) => Math.round(v * 1e6) / 1e6;

/** Новые id. Центр общей рамки корней — в `at` (координаты страницы). */
export function pasteHere(doc: Y.Doc, text: string, at: { x: number; y: number }, pageId: string): string[] | null {
  const data = parseDesignClip(text);
  if (!data || !pageId) return null;
  const roots = data.roots.filter((id) => data.nodes[id]);
  if (!roots.length) return null;
  const clipIx = buildIndex(data.nodes);
  const { nodes: copies, rootIds } = cloneSubtrees(clipIx, roots, { parentId: pageId });
  if (!rootIds.length) return null;
  const cur = buildIndex(docToSnapshot(doc).nodes);
  const placed = rootIds.map((rid, i) => {
    const c = copies.find((n) => n.id === rid)!;
    const src = roots[i];
    const a = data.absRoots?.[src] ?? { x: data.nodes[src].x, y: data.nodes[src].y, rotation: data.nodes[src].rotation || 0 };
    const pos = localFromAbs(cur, localMatrix({ x: a.x, y: a.y, w: c.w, h: c.h, rotation: a.rotation }), pageId, c.w, c.h);
    return { c, x: pos.x, y: pos.y, rotation: pos.rotation };
  });
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of placed) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x + p.c.w);
    maxY = Math.max(maxY, p.y + p.c.h);
  }
  const dx = at.x - (minX + maxX) / 2;
  const dy = at.y - (minY + maxY) / 2;
  let last = lastChildIndex(cur, pageId);
  for (const p of placed) {
    p.c.x = r6(p.x + dx);
    p.c.y = r6(p.y + dy);
    p.c.rotation = p.rotation;
    p.c.index = indexBetween(last, null);
    last = p.c.index;
  }
  doc.transact(() => {
    insertNodes(doc, copies, LOCAL_ORIGIN);
  }, LOCAL_ORIGIN);
  return rootIds;
}

/**
 * Каждый незапертый корень заменяется копией первого объекта буфера.
 * Рамка (x, y, w, h, поворот, родитель, порядок) остаётся от цели.
 */
export function pasteReplace(doc: Y.Doc, targetIds: string[], text: string): string[] | null {
  const data = parseDesignClip(text);
  if (!data) return null;
  const clipRoot = data.roots.find((id) => data.nodes[id]);
  if (!clipRoot) return null;
  const ix = buildIndex(docToSnapshot(doc).nodes);
  const targets = layerTopLevel(ix, targetIds)
    .map((id) => ix.byId[id])
    .filter((n): n is NodeData => Boolean(n && n.type !== "page" && !n.locked && n.parentId));
  if (!targets.length) return null;
  const clipIx = buildIndex(data.nodes);
  const copiesAll: NodeData[] = [];
  const made: string[] = [];
  const drop: string[] = [];
  for (const target of targets) {
    const { nodes, rootIds } = cloneSubtrees(clipIx, [clipRoot], { parentId: target.parentId! });
    const root = nodes.find((n) => n.id === rootIds[0]);
    if (!root) continue;
    root.index = target.index;
    root.x = target.x;
    root.y = target.y;
    root.w = target.w;
    root.h = target.h;
    root.rotation = target.rotation || 0;
    copiesAll.push(...nodes);
    made.push(root.id);
    drop.push(target.id);
  }
  if (!made.length) return null;
  doc.transact(() => {
    insertNodes(doc, copiesAll, LOCAL_ORIGIN);
    deleteNodes(doc, drop, LOCAL_ORIGIN);
  }, LOCAL_ORIGIN);
  return made;
}
