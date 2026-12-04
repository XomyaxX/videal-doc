/**
 * Наконечники линии и стрелки. Виды: none, arrow, triangle, circle, diamond.
 * Вендор знает none/arrow/triangle/dot и размер max(6, толщина×3). Круг вендора — dot.
 * Свой размер — поле headSize. Линию не укорачиваем: наконечник лежит поверх конца.
 */
import type { NodeData, Point } from "@/lib/canvas-ydoc";

export const HEAD_KINDS = ["none", "arrow", "triangle", "circle", "diamond"] as const;
export type HeadKind = (typeof HEAD_KINDS)[number];

const HEAD_SIZE_MIN = 1;
const HEAD_SIZE_MAX = 200;

type HeadNode = {
  type?: unknown;
  startHead?: unknown;
  endHead?: unknown;
  headSize?: unknown;
  strokes?: unknown;
  [key: string]: unknown;
};

export function isHeadKind(v: string): v is HeadKind {
  return (HEAD_KINDS as readonly string[]).includes(v);
}

export function readHead(v: unknown, fallback: HeadKind): HeadKind {
  if (v === "dot") return "circle";
  return typeof v === "string" && isHeadKind(v) ? v : fallback;
}

/** У линии оба конца пустые. У стрелки без поля конец — открытая стрелка, как в вендоре. */
export function readHeads(n: HeadNode): { start: HeadKind; end: HeadKind } {
  const arrow = n.type === "arrow";
  return {
    start: readHead(n.startHead, "none"),
    end: readHead(n.endHead, arrow ? "arrow" : "none"),
  };
}

export function headKindPatch(end: "start" | "end", kind: HeadKind): Partial<NodeData> {
  return end === "start" ? { startHead: kind } : { endHead: kind };
}

/** Как вендор, если своего размера нет. */
export function defaultHeadSize(strokeWidth: number): number {
  const w = Number.isFinite(strokeWidth) && strokeWidth > 0 ? strokeWidth : 1;
  return Math.max(6, w * 3);
}

export function readHeadSize(n: HeadNode, strokeWidth: number): number {
  const v = n.headSize;
  if (typeof v === "number" && Number.isFinite(v) && v > 0) return Math.max(HEAD_SIZE_MIN, Math.min(HEAD_SIZE_MAX, v));
  return defaultHeadSize(strokeWidth);
}

export function headSizePatch(v: number): Partial<NodeData> {
  const c = Math.max(HEAD_SIZE_MIN, Math.min(HEAD_SIZE_MAX, Number.isFinite(v) ? v : defaultHeadSize(1)));
  return { headSize: Math.round(c * 100) / 100 };
}

export type HeadStroke = { color: string; width: number; opacity: number };

/** Первый видимый штрих. Пустой список — тот же запасной, что у линии на холсте. */
export function headStroke(strokes: unknown): HeadStroke | null {
  const list = Array.isArray(strokes) && strokes.length ? strokes : [{ color: "#111111", width: 1 }];
  for (const raw of list) {
    if (!raw || typeof raw !== "object") continue;
    const s = raw as { color?: unknown; width?: unknown; opacity?: unknown; visible?: unknown };
    if (s.visible === false) continue;
    if (typeof s.width !== "number" || !(s.width > 0)) continue;
    return {
      color: typeof s.color === "string" && s.color ? s.color : "#111111",
      width: s.width,
      opacity: typeof s.opacity === "number" && Number.isFinite(s.opacity) ? s.opacity : 1,
    };
  }
  return null;
}

export type HeadShape =
  | { kind: "arrow"; tip: Point; a: Point; b: Point }
  | { kind: "triangle"; tip: Point; a: Point; b: Point }
  | { kind: "circle"; cx: number; cy: number; r: number }
  | { kind: "diamond"; pts: [Point, Point, Point, Point] };

/** tip — остриё, from — предыдущая точка отрезка. Нулевая длина — ничего. */
export function headGeom(kind: HeadKind, tip: Point, from: Point, size: number): HeadShape | null {
  if (kind === "none" || !(size > 0)) return null;
  const dx = tip.x - from.x;
  const dy = tip.y - from.y;
  if (Math.hypot(dx, dy) < 1e-6) return null;
  const ang = Math.atan2(dy, dx);
  const pt = (dist: number, da: number): Point => ({
    x: tip.x - Math.cos(ang + da) * dist,
    y: tip.y - Math.sin(ang + da) * dist,
  });
  if (kind === "circle") return { kind, cx: tip.x, cy: tip.y, r: size / 2 };
  if (kind === "arrow" || kind === "triangle") return { kind, tip, a: pt(size, Math.PI / 6), b: pt(size, -Math.PI / 6) };
  const back = pt(size, 0);
  const mid = pt(size / 2, 0);
  const px = Math.cos(ang + Math.PI / 2) * (size / 2);
  const py = Math.sin(ang + Math.PI / 2) * (size / 2);
  return {
    kind: "diamond",
    pts: [tip, { x: mid.x + px, y: mid.y + py }, back, { x: mid.x - px, y: mid.y - py }],
  };
}
