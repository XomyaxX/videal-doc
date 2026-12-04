/**
 * Контур фигуры в локальных координатах узла (левый верх — 0,0).
 * Вершины многоугольника и звезды совпадают с vendor polygonPoints:
 * первая сверху, sides по умолчанию 3, starPoints 5, innerRadius 0.382.
 * Эллипс и скруглённый прямоугольник — кубики (kappa), не дуги A:
 * parsePath превращает A в отрезок, и такой контур для клипа вырождается.
 */
import type { NodeData, Point } from "@/lib/canvas-ydoc";
import { serializePath, type Seg } from "./path";
import { roundedPolygonPath } from "./shape-edit";
import { ellipseArcPath } from "./ellipse-arc";

const KAPPA = 0.5522847498;

function num(v: unknown, fallback: number): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

/** Вершины, вписанные в w×h. Формула та же, что у вендора. */
export function polygonVertices(n: {
  type?: string;
  w: number;
  h: number;
  sides?: number;
  starPoints?: number;
  innerRadius?: number;
}): Point[] {
  const cx = n.w / 2;
  const cy = n.h / 2;
  if (n.type === "star") {
    const k = n.starPoints ?? 5;
    const ir = n.innerRadius ?? 0.382;
    const out: Point[] = [];
    for (let i = 0; i < k * 2; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / k;
      const f = i % 2 ? ir : 1;
      out.push({ x: cx + Math.cos(a) * cx * f, y: cy + Math.sin(a) * cy * f });
    }
    return out;
  }
  const k = n.sides ?? 3;
  return Array.from({ length: k }, (_, i) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / k;
    return { x: cx + Math.cos(a) * cx, y: cy + Math.sin(a) * cy };
  });
}

function pointsPath(pts: Point[], closed: boolean): string {
  if (!pts.length) return "";
  const segs: Seg[] = pts.map((p, i) => (i === 0 ? { t: "M", x: p.x, y: p.y } : { t: "L", x: p.x, y: p.y }));
  if (closed) segs.push({ t: "Z" });
  return serializePath(segs);
}

function clampRadii(w: number, h: number, r: [number, number, number, number]): [number, number, number, number] {
  let [tl, tr, br, bl] = r.map((v) => Math.max(0, v));
  const f = Math.min(1, w / (tl + tr || 1), w / (bl + br || 1), h / (tl + bl || 1), h / (tr + br || 1));
  if (f < 1) {
    tl *= f;
    tr *= f;
    br *= f;
    bl *= f;
  }
  return [tl, tr, br, bl];
}

/** [tl, tr, br, bl], обход по часовой в системе y-вниз, как roundedRectPath вендора. */
export function roundedRectPath(w: number, h: number, radii: [number, number, number, number]): string {
  if (!(w > 0) || !(h > 0)) return "";
  const [tl, tr, br, bl] = clampRadii(w, h, radii);
  const segs: Seg[] = [{ t: "M", x: tl, y: 0 }];
  segs.push({ t: "L", x: w - tr, y: 0 });
  if (tr) segs.push({ t: "C", x1: w - tr + tr * KAPPA, y1: 0, x2: w, y2: tr * (1 - KAPPA), x: w, y: tr });
  segs.push({ t: "L", x: w, y: h - br });
  if (br) segs.push({ t: "C", x1: w, y1: h - br + br * KAPPA, x2: w - br * (1 - KAPPA), y2: h, x: w - br, y: h });
  segs.push({ t: "L", x: bl, y: h });
  if (bl) segs.push({ t: "C", x1: bl * (1 - KAPPA), y1: h, x2: 0, y2: h - bl * (1 - KAPPA), x: 0, y: h - bl });
  segs.push({ t: "L", x: 0, y: tl });
  if (tl) segs.push({ t: "C", x1: 0, y1: tl * (1 - KAPPA), x2: tl * (1 - KAPPA), y2: 0, x: tl, y: 0 });
  segs.push({ t: "Z" });
  return serializePath(segs);
}

export function ellipseCubicPath(w: number, h: number): string {
  if (!(w > 0) || !(h > 0)) return "";
  const rx = w / 2;
  const ry = h / 2;
  const cx = rx;
  const cy = ry;
  const kx = rx * KAPPA;
  const ky = ry * KAPPA;
  const segs: Seg[] = [
    { t: "M", x: cx - rx, y: cy },
    { t: "C", x1: cx - rx, y1: cy - ky, x2: cx - kx, y2: cy - ry, x: cx, y: cy - ry },
    { t: "C", x1: cx + kx, y1: cy - ry, x2: cx + rx, y2: cy - ky, x: cx + rx, y: cy },
    { t: "C", x1: cx + rx, y1: cy + ky, x2: cx + kx, y2: cy + ry, x: cx, y: cy + ry },
    { t: "C", x1: cx - kx, y1: cy + ry, x2: cx - rx, y2: cy + ky, x: cx - rx, y: cy },
    { t: "Z" },
  ];
  return serializePath(segs);
}

function boxPath(n: NodeData): string {
  return roundedRectPath(n.w, n.h, [0, 0, 0, 0]);
}

/** Контур для клипа и будущих булевых. Линия и стрелка — прямоугольник узла: у штриха нет площади. */
export function nodeShapePath(n: NodeData): string {
  switch (n.type) {
    case "rect":
    case "frame":
    case "component":
    case "instance":
    case "section":
    case "sticky":
    case "image":
      return roundedRectPath(n.w, n.h, n.cornerRadius ?? [0, 0, 0, 0]);
    case "ellipse":
      return ellipseArcPath(n.w, n.h, num(n.arcStart, 0), num(n.arcSweep, 360), num(n.arcRatio, 0)) || ellipseCubicPath(n.w, n.h);
    case "polygon": {
      const pts = n.points && n.points.length >= 3
        ? n.points
        : polygonVertices({ type: "polygon", w: n.w, h: n.h, sides: num(n.sides, 3) });
      return roundedPolygonPath(pts, num(n.cornerRatio, 0)) || pointsPath(pts, true);
    }
    case "star":
      return pointsPath(
        polygonVertices({
          type: "star",
          w: n.w,
          h: n.h,
          starPoints: num(n.starPoints, 5),
          innerRadius: num(n.innerRadius, 0.382),
        }),
        true,
      );
    case "vector":
      if (n.path) return n.path;
      if (n.points?.length) return pointsPath(n.points, n.closed === true);
      return boxPath(n);
    case "line":
    case "arrow":
      return boxPath(n);
    default:
      return boxPath(n);
  }
}
