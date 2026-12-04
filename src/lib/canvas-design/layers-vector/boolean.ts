/**
 * Булевы union / subtract / intersect / exclude.
 * polygon-clipping: чистый JS, без DOM, гоняется в node:test.
 * Кривые заранее спрямляются. Нижний объект (меньший index) — первый операнд:
 * из него вычитают остальные. Результат — путь в локальных координатах узла.
 * Сплющивание заменяет узел boolean и потомков одним vector.
 */
import * as Y from "yjs";
import {
  LOCAL_ORIGIN,
  buildIndex,
  childrenOf,
  compareNodes,
  defaultNode,
  deleteNodes,
  docToSnapshot,
  groupNodes,
  insertNodes,
  localMatrix,
  mul,
  updateNode,
  type Mat,
  type NodeData,
  type NodeIndex,
} from "@/lib/canvas-ydoc";
import { difference, intersection, union, xor, type MultiPolygon, type Polygon, type Ring } from "polygon-clipping";
import { layerTopLevel } from "./layer-tree";
import { flattenPath, parsePath, serializePath, transformPath, type Seg } from "./path";
import { nodeShapePath } from "./shapes";

export type BooleanOp = "union" | "subtract" | "intersect" | "exclude";

const NAMES: Record<BooleanOp, string> = {
  union: "Объединение",
  subtract: "Вычитание",
  intersect: "Пересечение",
  exclude: "Исключение",
};

function contentFlip(n: NodeData): Mat {
  const sx = n.flipX === true ? -1 : 1;
  const sy = n.flipY === true ? -1 : 1;
  return [sx, 0, 0, sy, sx === -1 ? n.w : 0, sy === -1 ? n.h : 0];
}

function ringArea(ring: Ring): number {
  let a = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    a += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  }
  return a / 2;
}

/** Площадь заливки: дыры приходят с обратным обходом. */
export function filledArea(mp: MultiPolygon): number {
  let a = 0;
  for (const poly of mp) for (const ring of poly) a += ringArea(ring);
  return Math.abs(a);
}

function nodeGeom(n: NodeData): MultiPolygon {
  const d = nodeShapePath(n);
  if (!d) return [];
  const flat = flattenPath(parsePath(transformPath(d, mul(localMatrix(n), contentFlip(n)))), 0.4);
  const polys: Polygon[] = [];
  for (const s of flat) {
    if (!s.closed || s.points.length < 3) continue;
    const ring: Ring = [];
    for (const p of s.points) {
      const x = Math.round(p.x * 1000) / 1000;
      const y = Math.round(p.y * 1000) / 1000;
      const prev = ring[ring.length - 1];
      if (prev && prev[0] === x && prev[1] === y) continue;
      ring.push([x, y]);
    }
    if (ring.length < 3) continue;
    const f = ring[0];
    const l = ring[ring.length - 1];
    if (f[0] !== l[0] || f[1] !== l[1]) ring.push([f[0], f[1]]);
    if (Math.abs(ringArea(ring)) < 1e-4) continue;
    polys.push([ring]);
  }
  return polys;
}

function safeClip(op: BooleanOp, parts: MultiPolygon[]): MultiPolygon {
  try {
    if (op === "union") return union(parts[0], ...parts.slice(1));
    if (op === "intersect") return intersection(parts[0], ...parts.slice(1));
    if (op === "exclude") return xor(parts[0], ...parts.slice(1));
    return difference(parts[0], ...parts.slice(1));
  } catch {
    return [];
  }
}

/** Операнды уже в координатах общего родителя. Пустые фигуры пропускаются. */
export function clipOperands(nodes: NodeData[], op: BooleanOp): MultiPolygon {
  const parts = nodes.map(nodeGeom).filter((g) => g.length > 0);
  if (!parts.length) return [];
  if (parts.length === 1) return parts[0];
  return safeClip(op, parts);
}

function multiToPath(mp: MultiPolygon): string {
  const segs: Seg[] = [];
  for (const poly of mp) {
    for (const ring of poly) {
      const pts = ring.slice();
      if (pts.length >= 2) {
        const a = pts[0];
        const b = pts[pts.length - 1];
        if (a[0] === b[0] && a[1] === b[1]) pts.pop();
      }
      if (pts.length < 3) continue;
      pts.forEach((p, i) => segs.push(i === 0 ? { t: "M", x: p[0], y: p[1] } : { t: "L", x: p[0], y: p[1] }));
      segs.push({ t: "Z" });
    }
  }
  return serializePath(segs);
}

function opOf(n: NodeData): BooleanOp {
  const raw = n.booleanOp ?? n.op;
  if (raw === "subtract" || raw === "intersect" || raw === "exclude" || raw === "union") return raw;
  return "union";
}

/** Контур результата в локальных координатах узла boolean. */
export function booleanResultPath(ix: NodeIndex, id: string): string {
  const kids = childrenOf(ix, id).filter((c) => c.visible !== false);
  const n = ix.byId[id];
  if (!n) return "";
  return multiToPath(clipOperands(kids, opOf(n)));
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

/**
 * Собирает узел boolean. Разные родители, страница, замок и меньше двух объектов — null.
 */
export function applyBoolean(doc: Y.Doc, ids: string[], op: BooleanOp): string | null {
  const ix = buildIndex(docToSnapshot(doc).nodes);
  const roots = topRoots(ix, ids).filter((n) => !n.locked);
  if (roots.length < 2) return null;
  const parent = roots[0].parentId;
  if (!parent || roots.some((n) => n.parentId !== parent)) return null;
  const ordered = [...roots].sort(compareNodes);
  const bottom = ordered[0];
  let boolId: string | null = null;
  doc.transact(() => {
    const g = groupNodes(doc, ordered.map((n) => n.id), LOCAL_ORIGIN);
    if (!g) return;
    updateNode(
      doc,
      g,
      { type: "boolean", name: NAMES[op], op, booleanOp: op, fills: bottom.fills, strokes: bottom.strokes },
      LOCAL_ORIGIN,
    );
    boolId = g;
  }, LOCAL_ORIGIN);
  return boolId;
}

/**
 * Каждый верхний boolean заменяется вектором с тем же прямоугольником и поворотом.
 * pathW/pathH равны w/h: последующий ресайз рамки масштабирует путь при отрисовке.
 */
export function flattenBooleans(doc: Y.Doc, ids: string[]): string[] {
  const ix0 = buildIndex(docToSnapshot(doc).nodes);
  const targets = topRoots(ix0, ids).filter((n) => n.type === "boolean" && !n.locked);
  if (!targets.length) return [];
  const created: string[] = [];
  doc.transact(() => {
    for (const id of targets.map((n) => n.id)) {
      const ix = buildIndex(docToSnapshot(doc).nodes);
      const n = ix.byId[id];
      if (!n || n.type !== "boolean" || !n.parentId || n.locked) continue;
      const d = booleanResultPath(ix, id);
      const vector = defaultNode("vector", {
        parentId: n.parentId,
        index: n.index,
        name: n.name || "Контур",
        x: n.x,
        y: n.y,
        w: n.w,
        h: n.h,
        rotation: n.rotation,
        opacity: n.opacity,
        fills: n.fills,
        strokes: n.strokes,
        path: d,
        pathW: n.w,
        pathH: n.h,
      });
      deleteNodes(doc, [id], LOCAL_ORIGIN);
      insertNodes(doc, [vector], LOCAL_ORIGIN);
      created.push(vector.id);
    }
  }, LOCAL_ORIGIN);
  return created;
}
