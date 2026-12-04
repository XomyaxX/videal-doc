/**
 * Autoflow: коннекторы по порядку выделения.
 * Концы считаются от текущих рамок (как экспорт: сторона auto → к центру другого).
 * points у узла пустые: и редактор, и экспорт заново строят путь, поэтому стрелка едет за объектом.
 */
import { absBounds, defaultNode, pageOf, type NodeData, type NodeIndex } from "@/lib/canvas-ydoc";

export type Routing = "straight" | "elbow" | "curve";
export type Side = "top" | "right" | "bottom" | "left";
export type Pt = { x: number; y: number };
export type Box = { x: number; y: number; w: number; h: number };

/** Не в trackedOrigins UndoManager: подтяжка рамки не отдельный шаг Ctrl+Z. */
export const FOLLOW_ORIGIN = "plugin-follow";

const PAD = 8;

export function anchorOnBox(box: Box, other: Pt, side?: Side | "auto"): { point: Pt; side: Side } {
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  let picked: Side;
  if (side && side !== "auto") picked = side;
  else {
    const dx = other.x - cx;
    const dy = other.y - cy;
    picked = Math.abs(dx) * box.h > Math.abs(dy) * box.w ? (dx > 0 ? "right" : "left") : dy > 0 ? "bottom" : "top";
  }
  const point =
    picked === "top"
      ? { x: cx, y: box.y }
      : picked === "bottom"
        ? { x: cx, y: box.y + box.h }
        : picked === "left"
          ? { x: box.x, y: cy }
          : { x: box.x + box.w, y: cy };
  return { point, side: picked };
}

function outward(side: Side): Pt {
  if (side === "left") return { x: -1, y: 0 };
  if (side === "right") return { x: 1, y: 0 };
  if (side === "top") return { x: 0, y: -1 };
  return { x: 0, y: 1 };
}

/** Путь в абсолютных координатах страницы. У elbow одна угловая точка, у curve — две управляющие. */
export function routePoints(a: { point: Pt; side: Side }, b: { point: Pt; side: Side }, routing: Routing): Pt[] {
  if (routing === "elbow") {
    const horizontalFirst = a.side === "left" || a.side === "right";
    if (a.point.x === b.point.x || a.point.y === b.point.y) return [a.point, b.point];
    const mid = horizontalFirst ? { x: b.point.x, y: a.point.y } : { x: a.point.x, y: b.point.y };
    return [a.point, mid, b.point];
  }
  if (routing === "curve") {
    const dist = Math.hypot(b.point.x - a.point.x, b.point.y - a.point.y) / 2;
    const na = outward(a.side);
    const nb = outward(b.side);
    return [
      a.point,
      { x: a.point.x + na.x * dist, y: a.point.y + na.y * dist },
      { x: b.point.x + nb.x * dist, y: b.point.y + nb.y * dist },
      b.point,
    ];
  }
  return [a.point, b.point];
}

export function boundsOfPoints(pts: Pt[], pad = PAD): Box {
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const x = Math.round(Math.min(...xs) - pad);
  const y = Math.round(Math.min(...ys) - pad);
  const right = Math.round(Math.max(...xs) + pad);
  const bottom = Math.round(Math.max(...ys) + pad);
  return { x, y, w: Math.max(1, right - x), h: Math.max(1, bottom - y) };
}

function endRecord(value: unknown): { nodeId?: string; point?: Pt; side?: string } | null {
  if (!value || typeof value !== "object") return null;
  return value as { nodeId?: string; point?: Pt; side?: string };
}

export function endNodeId(value: unknown): string | null {
  const id = endRecord(value)?.nodeId;
  return typeof id === "string" && id ? id : null;
}

export function endSide(value: unknown): Side | "auto" {
  const side = endRecord(value)?.side;
  return side === "top" || side === "right" || side === "bottom" || side === "left" ? side : "auto";
}

export function routingOf(value: unknown): Routing {
  return value === "elbow" || value === "curve" || value === "straight" ? value : "straight";
}

export type LinkGeometry = {
  from: { nodeId: string; point: Pt; side: Side | "auto" };
  to: { nodeId: string; point: Pt; side: Side | "auto" };
  points: Pt[];
  box: Box;
};

/** Геометрия связи. side auto пересчитывается; явная сторона сохраняется. */
export function linkGeometry(
  ix: NodeIndex,
  fromId: string,
  toId: string,
  routing: Routing,
  fromSide: Side | "auto" = "auto",
  toSide: Side | "auto" = "auto",
): LinkGeometry | null {
  if (!fromId || !toId || fromId === toId) return null;
  const fromBox = absBounds(ix, fromId);
  const toBox = absBounds(ix, toId);
  if (!fromBox || !toBox) return null;
  const fromCenter = { x: fromBox.x + fromBox.w / 2, y: fromBox.y + fromBox.h / 2 };
  const toCenter = { x: toBox.x + toBox.w / 2, y: toBox.y + toBox.h / 2 };
  const a = anchorOnBox(fromBox, toCenter, fromSide);
  const b = anchorOnBox(toBox, fromCenter, toSide);
  const points = routePoints(a, b, routing);
  if (points.length < 2) return null;
  return {
    from: { nodeId: fromId, point: a.point, side: fromSide },
    to: { nodeId: toId, point: b.point, side: toSide },
    points,
    box: boundsOfPoints(points),
  };
}

function linkable(ix: NodeIndex, id: string, pageId: string): boolean {
  const n = ix.byId[id];
  if (!n || n.type === "page" || n.type === "connector" || n.visible === false) return false;
  if (pageOf(ix, id) !== pageId) return false;
  return Boolean(absBounds(ix, id));
}

/** Пары соседних выделенных объектов. Порядок — порядок выделения. Коннекторы и чужие страницы пропускаются. */
export function autoflowPairs(ix: NodeIndex, selected: string[], pageId: string): [string, string][] {
  const ids: string[] = [];
  for (const id of selected) {
    if (!linkable(ix, id, pageId) || ids.includes(id)) continue;
    ids.push(id);
  }
  const pairs: [string, string][] = [];
  for (let i = 0; i + 1 < ids.length; i++) pairs.push([ids[i], ids[i + 1]]);
  return pairs;
}

export function connectorNode(ix: NodeIndex, fromId: string, toId: string, parentId: string, index: string, routing: Routing): NodeData | null {
  const g = linkGeometry(ix, fromId, toId, routing);
  if (!g) return null;
  return defaultNode("connector", {
    parentId,
    index,
    name: "Связь",
    x: g.box.x,
    y: g.box.y,
    w: g.box.w,
    h: g.box.h,
    rotation: 0,
    strokes: [{ color: "#111111", width: 2, align: "center" }],
    startHead: "none",
    endHead: "arrow",
    routing,
    from: g.from,
    to: g.to,
    points: [],
  });
}

function near(a: number, b: number): boolean {
  return Math.abs(a - b) < 0.5;
}

function pointNear(a: Pt | undefined, b: Pt): boolean {
  return Boolean(a) && near(a!.x, b.x) && near(a!.y, b.y);
}

/** Рамки коннекторов, которые разъехались с объектами. Писать с FOLLOW_ORIGIN, не с LOCAL_ORIGIN. */
export function followPatches(ix: NodeIndex): Record<string, Partial<NodeData>> {
  const out: Record<string, Partial<NodeData>> = {};
  for (const n of Object.values(ix.byId)) {
    if (n.type !== "connector") continue;
    const fromId = endNodeId(n.from);
    const toId = endNodeId(n.to);
    if (!fromId || !toId) continue;
    const g = linkGeometry(ix, fromId, toId, routingOf(n.routing), endSide(n.from), endSide(n.to));
    if (!g) continue;
    const fromPt = endRecord(n.from)?.point;
    const toPt = endRecord(n.to)?.point;
    if (near(n.x, g.box.x) && near(n.y, g.box.y) && near(n.w, g.box.w) && near(n.h, g.box.h) && pointNear(fromPt, g.from.point) && pointNear(toPt, g.to.point)) {
      continue;
    }
    out[n.id] = {
      x: g.box.x,
      y: g.box.y,
      w: g.box.w,
      h: g.box.h,
      from: g.from,
      to: g.to,
    };
  }
  return out;
}
