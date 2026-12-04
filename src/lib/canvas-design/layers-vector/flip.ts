/**
 * Отражение по горизонтали / вертикали.
 * В системе родителя: T·Sx·R(θ) = T·R(−θ)·Sx (для V — Sy).
 * Поэтому у узла меняется знак поворота, а содержимое зеркалится в своём прямоугольнике.
 * Центр узла при одиночном выборе не едет. У группы дети зеркалятся внутри её рамки.
 * Внешний Group холста не масштабируем: трансформер остаётся на scale 1.
 */
import * as Y from "yjs";
import {
  LOCAL_ORIGIN,
  buildIndex,
  childrenOf,
  docToSnapshot,
  isContainer,
  normDeg,
  updateNodes,
  type Mat,
  type NodeData,
  type NodeIndex,
  type Paint,
  type Point,
} from "@/lib/canvas-ydoc";
import { layerTopLevel } from "./layer-tree";
import { transformPath } from "./path";

export type FlipAxis = "h" | "v";

const FLAG_TYPES = new Set(["text", "image", "sticky", "polygon", "star"]);

const round = (v: number) => Math.round(v * 1e6) / 1e6;

type Box = { x: number; y: number; w: number; h: number };

function span(n: NodeData, axis: FlipAxis): number {
  const raw = axis === "h" ? n.pathW : n.pathH;
  if (typeof raw === "number" && Number.isFinite(raw) && raw !== 0) return raw;
  return axis === "h" ? n.w : n.h;
}

function mirrorPoint(p: Point, w: number, h: number, axis: FlipAxis): Point {
  return axis === "h" ? { x: round(w - p.x), y: p.y } : { x: p.x, y: round(h - p.y) };
}

function mirrorMat(w: number, h: number, axis: FlipAxis): Mat {
  return axis === "h" ? [-1, 0, 0, 1, w, 0] : [1, 0, 0, -1, 0, h];
}

/** [tl, tr, br, bl] */
function swapRadius(r: [number, number, number, number], axis: FlipAxis): [number, number, number, number] {
  return axis === "h" ? [r[1], r[0], r[3], r[2]] : [r[3], r[2], r[1], r[0]];
}

function mirrorLinear(fills: Paint[] | undefined, axis: FlipAxis): Paint[] | undefined {
  if (!fills?.some((f) => f.type === "linear")) return undefined;
  return fills.map((f) => {
    if (f.type !== "linear") return f;
    const a = f.angle ?? 180;
    return { ...f, angle: normDeg(axis === "h" ? -a : 180 - a) };
  });
}

/** Новый левый-верхний угол, чтобы центр отразился внутри bounds. */
export function mirroredOrigin(n: Pick<NodeData, "x" | "y" | "w" | "h">, bounds: Box, axis: FlipAxis): { x: number; y: number } {
  if (axis === "h") {
    const cx = n.x + n.w / 2;
    const ncx = bounds.x + bounds.w - (cx - bounds.x);
    return { x: round(ncx - n.w / 2), y: n.y };
  }
  const cy = n.y + n.h / 2;
  const ncy = bounds.y + bounds.h - (cy - bounds.y);
  return { x: n.x, y: round(ncy - n.h / 2) };
}

function unionBox(nodes: NodeData[]): Box {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const n of nodes) {
    x0 = Math.min(x0, n.x);
    y0 = Math.min(y0, n.y);
    x1 = Math.max(x1, n.x + n.w);
    y1 = Math.max(y1, n.y + n.h);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

function contentPatch(n: NodeData, axis: FlipAxis): Partial<NodeData> {
  const patch: Partial<NodeData> = { rotation: normDeg(-(n.rotation || 0)) };
  if (n.cornerRadius) patch.cornerRadius = swapRadius(n.cornerRadius, axis);
  const fills = mirrorLinear(n.fills, axis);
  if (fills) patch.fills = fills;
  const w = span(n, "h");
  const h = span(n, "v");
  if (n.points?.length) patch.points = n.points.map((p) => mirrorPoint(p, w, h, axis));
  if (n.path) patch.path = transformPath(n.path, mirrorMat(w, h, axis));
  const baked = Boolean(n.points?.length || n.path);
  if (FLAG_TYPES.has(n.type) && !(baked && (n.type === "polygon" || n.type === "star"))) {
    if (axis === "h") patch.flipX = n.flipX !== true;
    else patch.flipY = n.flipY !== true;
  }
  return patch;
}

function writeNode(ix: NodeIndex, n: NodeData, axis: FlipAxis, bounds: Box, out: Record<string, Partial<NodeData>>) {
  const pos = mirroredOrigin(n, bounds, axis);
  const patch = contentPatch(n, axis);
  if (pos.x !== n.x) patch.x = pos.x;
  if (pos.y !== n.y) patch.y = pos.y;
  out[n.id] = patch;
  if (!isContainer(n)) return;
  const inner: Box = { x: 0, y: 0, w: n.w, h: n.h };
  for (const c of childrenOf(ix, n.id)) writeNode(ix, c, axis, inner, out);
}

/** Патчи для updateNodes. Пусто, если отражать нечего (страница, замок, нет узлов). */
export function planFlip(ix: NodeIndex, ids: string[], axis: FlipAxis): Record<string, Partial<NodeData>> {
  const usable = ids.filter((id) => ix.byId[id] && ix.byId[id].type !== "page");
  const roots = layerTopLevel(ix, usable)
    .map((id) => ix.byId[id])
    .filter((n): n is NodeData => Boolean(n && !n.locked));
  if (!roots.length) return {};
  const parent = roots[0].parentId;
  const same = roots.every((n) => n.parentId === parent);
  const shared = same ? unionBox(roots) : null;
  const out: Record<string, Partial<NodeData>> = {};
  for (const n of roots) {
    const bounds = shared ?? { x: n.x, y: n.y, w: n.w, h: n.h };
    writeNode(ix, n, axis, bounds, out);
  }
  return out;
}

/** Одна транзакция LOCAL_ORIGIN — один шаг отмены. */
export function applyFlip(doc: Y.Doc, ids: string[], axis: FlipAxis): boolean {
  const ix = buildIndex(docToSnapshot(doc).nodes);
  const patches = planFlip(ix, ids, axis);
  if (!Object.keys(patches).length) return false;
  updateNodes(doc, patches, LOCAL_ORIGIN);
  return true;
}
