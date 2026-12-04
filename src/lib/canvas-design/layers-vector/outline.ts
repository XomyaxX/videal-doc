/**
 * «Обводку в контур»: штрих становится заливкой-лентой, исходный штрих снимается.
 * Замкнутая фигура — кольцо (снаружи минус внутри). Линия и открытый контур — лента вдоль оси.
 * Наконечник линии и стрелки входит в ту же фигуру: залитый клин, круг и ромб как есть,
 * открытая стрелка — лента той же толщины. Перекрытие сливается, чтобы дырка не прорезалась.
 */
import * as Y from "yjs";
import {
  LOCAL_ORIGIN,
  absMatrix,
  buildIndex,
  childrenOf,
  defaultNode,
  deleteNodes,
  docToSnapshot,
  indexBetween,
  insertNodes,
  localFromAbs,
  localMatrix,
  mul,
  updateNodes,
  type Mat,
  type NodeData,
  type NodeIndex,
  type Point,
} from "@/lib/canvas-ydoc";
import { difference, union, type MultiPolygon, type Polygon, type Ring } from "polygon-clipping";
import { headGeom, readHeads, readHeadSize, type HeadShape } from "./arrow-heads";
import { layerTopLevel } from "./layer-tree";
import { flattenPath, parsePath, serializePath, type Seg } from "./path";
import { nodeShapePath } from "./shapes";

export type OutlineGeom = { d: string; x: number; y: number; w: number; h: number; fill: string; opacity?: number };

const r3 = (n: number) => Math.round(n * 1000) / 1000;

function dedupe(pts: Point[]): Point[] {
  const out: Point[] = [];
  for (const p of pts) {
    const prev = out[out.length - 1];
    if (prev && Math.hypot(prev.x - p.x, prev.y - p.y) < 0.05) continue;
    out.push(p);
  }
  if (out.length > 2 && Math.hypot(out[0].x - out[out.length - 1].x, out[0].y - out[out.length - 1].y) < 0.05) out.pop();
  return out;
}

function signedArea(pts: Point[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

/** Внешняя нормаль для обхода по часовой в системе y-вниз. */
function outward(a: Point, b: Point): Point {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  return { x: dy / len, y: -dx / len };
}

function offsetRing(pts: Point[], dist: number): Point[] {
  const ring = dedupe(pts);
  const m = ring.length;
  if (m < 3) return [];
  const wind = signedArea(ring) >= 0 ? 1 : -1;
  const out: Point[] = [];
  for (let i = 0; i < m; i++) {
    const prev = ring[(i - 1 + m) % m];
    const cur = ring[i];
    const next = ring[(i + 1) % m];
    const n1 = outward(prev, cur);
    const n2 = outward(cur, next);
    let nx = (n1.x + n2.x) * wind;
    let ny = (n1.y + n2.y) * wind;
    const len = Math.hypot(nx, ny) || 1;
    nx /= len;
    ny /= len;
    const dot = wind * (n1.x * nx + n1.y * ny);
    const raw = Math.abs(dot) > 0.25 ? dist / dot : dist;
    const cap = Math.abs(dist) * 4;
    const limited = Math.max(-cap, Math.min(cap, raw));
    out.push({ x: cur.x + nx * limited, y: cur.y + ny * limited });
  }
  return out;
}

function ribbon(pts: Point[], half: number): Point[] {
  const left: Point[] = [];
  const right: Point[] = [];
  for (let i = 0; i < pts.length; i++) {
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(pts.length - 1, i + 1)];
    const dx = i === 0 ? pts[1].x - pts[0].x : i === pts.length - 1 ? pts[i].x - pts[i - 1].x : next.x - prev.x;
    const dy = i === 0 ? pts[1].y - pts[0].y : i === pts.length - 1 ? pts[i].y - pts[i - 1].y : next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = dy / len;
    const ny = -dx / len;
    left.push({ x: pts[i].x + nx * half, y: pts[i].y + ny * half });
    right.push({ x: pts[i].x - nx * half, y: pts[i].y - ny * half });
  }
  return [...left, ...right.reverse()];
}

function toRing(pts: Point[]): Ring {
  const ring: Ring = pts.map((p) => [r3(p.x), r3(p.y)]);
  const a = ring[0];
  const b = ring[ring.length - 1];
  if (!a || !b || a[0] !== b[0] || a[1] !== b[1]) ring.push([a[0], a[1]]);
  return ring;
}

function safeDiff(outer: Point[], inner: Point[]): MultiPolygon {
  if (outer.length < 3) return [];
  try {
    const a: Polygon = [toRing(outer)];
    if (inner.length < 3) return [a];
    return difference(a, [toRing(inner)]);
  } catch {
    return [];
  }
}

function multiToPath(mp: MultiPolygon, origin: Point): string {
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
      pts.forEach((p, i) => segs.push(i === 0 ? { t: "M", x: r3(p[0] - origin.x), y: r3(p[1] - origin.y) } : { t: "L", x: r3(p[0] - origin.x), y: r3(p[1] - origin.y) }));
      segs.push({ t: "Z" });
    }
  }
  return serializePath(segs);
}

function boundsOf(mp: MultiPolygon): { x: number; y: number; w: number; h: number } | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const poly of mp) {
    for (const ring of poly) {
      for (const p of ring) {
        minX = Math.min(minX, p[0]);
        minY = Math.min(minY, p[1]);
        maxX = Math.max(maxX, p[0]);
        maxY = Math.max(maxY, p[1]);
      }
    }
  }
  if (!Number.isFinite(minX)) return null;
  return { x: minX, y: minY, w: Math.max(0.5, maxX - minX), h: Math.max(0.5, maxY - minY) };
}

function loopsOf(n: NodeData): { pts: Point[]; closed: boolean }[] {
  if ((n.type === "line" || n.type === "arrow") && n.points && n.points.length >= 2) {
    return [{ pts: n.points.map((p) => ({ x: p.x, y: p.y })), closed: false }];
  }
  const d = n.type === "vector" && n.path ? n.path : nodeShapePath(n);
  return flattenPath(parsePath(d), 0.75)
    .filter((s) => s.points.length >= 2)
    .map((s) => ({ pts: s.points, closed: n.type === "vector" ? n.closed === true || s.closed : s.closed }));
}

function strokeOf(n: NodeData) {
  return (n.strokes ?? []).find((s) => s && s.visible !== false && s.width > 0) ?? null;
}

function circlePoly(cx: number, cy: number, r: number): Point[] {
  const n = 16;
  const pts: Point[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
  }
  return pts;
}

function shapeRing(g: HeadShape, half: number): Polygon[] {
  if (g.kind === "triangle") return [[toRing([g.tip, g.a, g.b])]];
  if (g.kind === "diamond") return [[toRing(g.pts)]];
  if (g.kind === "circle") return [[toRing(circlePoly(g.cx, g.cy, Math.max(0.5, g.r)))]];
  const wings = [ribbon([g.a, g.tip], half), ribbon([g.b, g.tip], half)];
  return wings.filter((p) => p.length >= 3).map((p) => [toRing(p)]);
}

/** Наконечники в локальных координатах. Пусто, если оба конца без острия. */
function headParts(n: NodeData, width: number): MultiPolygon {
  if ((n.type !== "line" && n.type !== "arrow") || !n.points || n.points.length < 2) return [];
  const heads = readHeads(n);
  const size = readHeadSize(n, width);
  const half = width / 2;
  const ends = [
    heads.start !== "none" ? { kind: heads.start, tip: n.points[0], from: n.points[1] } : null,
    heads.end !== "none" ? { kind: heads.end, tip: n.points[n.points.length - 1], from: n.points[n.points.length - 2] } : null,
  ];
  const out: MultiPolygon = [];
  for (const e of ends) {
    if (!e) continue;
    const g = headGeom(e.kind, e.tip, e.from, size);
    if (g) out.push(...shapeRing(g, half));
  }
  return out;
}

function unite(parts: MultiPolygon): MultiPolygon {
  if (parts.length <= 1) return parts;
  try {
    return union(parts[0], ...parts.slice(1));
  } catch {
    return parts;
  }
}

/** Геометрия ленты в локальных координатах узла. Нет штриха — null. */
export function outlineOf(n: NodeData): OutlineGeom | null {
  const stroke = strokeOf(n);
  if (!stroke) return null;
  const loops = loopsOf(n);
  if (!loops.length) return null;
  const width = stroke.width;
  const align = stroke.align || "center";
  const parts: MultiPolygon = [];
  for (const loop of loops) {
    if (!loop.closed || loop.pts.length < 3) {
      const band = ribbon(loop.pts, width / 2);
      if (band.length >= 3) parts.push([toRing(band)]);
      continue;
    }
    const base = dedupe(loop.pts);
    let mp: MultiPolygon = [];
    if (align === "inside") mp = safeDiff(base, offsetRing(base, -width));
    else if (align === "outside") mp = safeDiff(offsetRing(base, width), base);
    else mp = safeDiff(offsetRing(base, width / 2), offsetRing(base, -width / 2));
    for (const poly of mp) parts.push(poly);
  }
  const heads = headParts(n, width);
  const merged = heads.length ? unite([...parts, ...heads]) : parts;
  const box = boundsOf(merged);
  if (!box) return null;
  const d = multiToPath(merged, { x: box.x, y: box.y });
  if (!d) return null;
  return { d, x: r3(box.x), y: r3(box.y), w: r3(box.w), h: r3(box.h), fill: stroke.color, opacity: stroke.opacity };
}

function hasFill(n: NodeData): boolean {
  return (n.fills ?? []).some((f) => f && f.visible !== false);
}

function place(ix: NodeIndex, n: NodeData, box: { x: number; y: number; w: number; h: number }) {
  const shift: Mat = [1, 0, 0, 1, box.x, box.y];
  const world = mul(absMatrix(ix, n.parentId), mul(localMatrix(n), shift));
  return localFromAbs(ix, world, n.parentId, box.w, box.h);
}

/**
 * На каждый выделенный объект со штрихом кладёт vector-ленту сразу над ним.
 * Без заливки исходный узел удаляется (линия становится контуром). Один шаг undo.
 */
export function applyOutline(doc: Y.Doc, ids: string[]): string[] | null {
  const ix = buildIndex(docToSnapshot(doc).nodes);
  const roots = layerTopLevel(ix, ids)
    .map((id) => ix.byId[id])
    .filter((n): n is NodeData => Boolean(n && n.type !== "page" && !n.locked));
  const plans: { node: NodeData; sourceId: string; remove: boolean }[] = [];
  for (const n of roots) {
    if (!n.parentId) continue;
    const geom = outlineOf(n);
    if (!geom) continue;
    const sibs = childrenOf(ix, n.parentId);
    const at = sibs.findIndex((s) => s.id === n.id);
    const next = sibs[at + 1]?.index ?? null;
    const pos = place(ix, n, geom);
    const remove = !hasFill(n);
    const node = defaultNode("vector", {
      parentId: n.parentId,
      index: indexBetween(n.index, next),
      name: remove ? n.name : "Обводка",
      x: pos.x,
      y: pos.y,
      w: geom.w,
      h: geom.h,
      rotation: pos.rotation,
      path: geom.d,
      pathW: geom.w,
      pathH: geom.h,
      closed: true,
      fills: [{ type: "solid", color: geom.fill, opacity: geom.opacity }],
      strokes: [],
    });
    plans.push({ node, sourceId: n.id, remove });
  }
  if (!plans.length) return null;
  doc.transact(() => {
    insertNodes(doc, plans.map((p) => p.node), LOCAL_ORIGIN);
    const drop = plans.filter((p) => p.remove).map((p) => p.sourceId);
    const keep = plans.filter((p) => !p.remove);
    if (drop.length) deleteNodes(doc, drop, LOCAL_ORIGIN);
    if (keep.length) {
      const patches: Record<string, Partial<NodeData>> = {};
      for (const p of keep) patches[p.sourceId] = { strokes: [] };
      updateNodes(doc, patches, LOCAL_ORIGIN);
    }
  }, LOCAL_ORIGIN);
  return plans.map((p) => p.node.id);
}
