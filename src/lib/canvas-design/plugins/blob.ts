/**
 * Органическая форма (blob): замкнутый vector от зерна, сложности и контраста.
 * Одно зерно — один и тот же контур. Контраст 0 не смотрит на зерно: это ровный овал.
 */
import { defaultNode, newId, type NodeData, type NodeIndex } from "@/lib/canvas-ydoc";
import type * as Y from "yjs";
import { appendIndexes, commitInsert, commitUpdate } from "./api";

export type BlobParams = {
  seed: number;
  complexity: number;
  /** 0 — ровный контур, 1 — самые глубокие впадины. */
  contrast: number;
  size: number;
  color: string;
};

type Pt = { x: number; y: number };

const DEFAULT_COLOR = "#6D5BD0";

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function num(value: unknown, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function normalizeBlobColor(value: unknown): string {
  if (typeof value !== "string") return DEFAULT_COLOR;
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim());
  if (!m) return DEFAULT_COLOR;
  const h = m[1].length === 3 ? m[1].split("").map((c) => c + c).join("") : m[1];
  return `#${h.toUpperCase()}`;
}

export function normalizeBlobParams(partial: Partial<BlobParams> = {}): BlobParams {
  return {
    seed: clamp(Math.trunc(num(partial.seed, 1)), 0, 1_000_000),
    complexity: clamp(Math.round(num(partial.complexity, 6)), 3, 16),
    contrast: clamp(num(partial.contrast, 0.55), 0, 1),
    size: clamp(Math.round(num(partial.size, 200)), 16, 800),
    color: normalizeBlobColor(partial.color),
  };
}

/** Дробь 0..1 от целого зерна и номера точки. Одинаковые входы — одинаковый выход. */
export function blobUnit(seed: number, index: number): number {
  let h = (Math.trunc(seed) + Math.imul(index + 1, 0x9e3779b9)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return h / 4294967296;
}

function fmt(n: number, size: number): string {
  const r = Math.round(Math.min(size, Math.max(0, n)) * 100) / 100;
  return String(r);
}

/**
 * Замкнутый SVG-path в квадрате size×size.
 * Точки на окружности, радиус и угол дрожит от зерна на величину контраста.
 * Сглаживание — кубики Катмулла–Рома. Затем вся кривая вписывается в квадрат.
 */
export function blobPath(partial: Partial<BlobParams> = {}): string {
  const params = normalizeBlobParams(partial);
  const n = params.complexity;
  const points: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const radiusJitter = blobUnit(params.seed, i);
    const angleJitter = blobUnit(params.seed, i + 1000) - 0.5;
    const ang = (i / n) * Math.PI * 2 - Math.PI / 2 + angleJitter * params.contrast * ((Math.PI * 2) / n);
    const radius = 1 - params.contrast * 0.72 * radiusJitter;
    points.push({ x: Math.cos(ang) * radius, y: Math.sin(ang) * radius });
  }
  const samples: Pt[] = [];
  const segs: { c1: Pt; c2: Pt; b: Pt }[] = [];
  for (let i = 0; i < n; i++) {
    const prev = points[(i - 1 + n) % n];
    const curr = points[i];
    const next = points[(i + 1) % n];
    const next2 = points[(i + 2) % n];
    const c1 = { x: curr.x + (next.x - prev.x) / 6, y: curr.y + (next.y - prev.y) / 6 };
    const c2 = { x: next.x - (next2.x - curr.x) / 6, y: next.y - (next2.y - curr.y) / 6 };
    segs.push({ c1, c2, b: next });
    samples.push(curr, c1, c2);
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of samples) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  const pad = Math.max(0.5, params.size * 0.04);
  const box = Math.max(1, params.size - pad * 2);
  const span = Math.max(maxX - minX, maxY - minY, 1e-6);
  const scale = box / span;
  const ox = pad + (box - (maxX - minX) * scale) / 2 - minX * scale;
  const oy = pad + (box - (maxY - minY) * scale) / 2 - minY * scale;
  const map = (p: Pt): Pt => ({ x: p.x * scale + ox, y: p.y * scale + oy });
  const start = map(points[0]);
  let d = `M${fmt(start.x, params.size)} ${fmt(start.y, params.size)}`;
  for (const seg of segs) {
    const c1 = map(seg.c1);
    const c2 = map(seg.c2);
    const b = map(seg.b);
    d += `C${fmt(c1.x, params.size)} ${fmt(c1.y, params.size)} ${fmt(c2.x, params.size)} ${fmt(c2.y, params.size)} ${fmt(b.x, params.size)} ${fmt(b.y, params.size)}`;
  }
  return `${d}Z`;
}

export function blobParamsFromNode(n: NodeData | undefined): BlobParams | null {
  if (!n || n.pluginKind !== "blob") return null;
  const fill = (n.fills ?? []).find((p) => p.type === "solid" && typeof p.color === "string");
  return normalizeBlobParams({
    seed: num(n.blobSeed, 1),
    complexity: num(n.blobComplexity, 6),
    contrast: num(n.blobContrast, 0.55),
    size: num(n.blobSize, n.w),
    color: fill && fill.type === "solid" ? fill.color : undefined,
  });
}

export function selectedBlob(ix: NodeIndex, selected: string[]): NodeData | null {
  for (const id of selected) {
    const n = ix.byId[id];
    if (n && blobParamsFromNode(n)) return n;
  }
  return null;
}

export function blobNode(partial: Partial<BlobParams>, place: { id?: string; parentId: string; index: string; origin: { x: number; y: number } }): NodeData {
  const params = normalizeBlobParams(partial);
  return defaultNode("vector", {
    id: place.id ?? newId(),
    parentId: place.parentId,
    index: place.index,
    name: `Блоб ${params.seed}`,
    x: place.origin.x,
    y: place.origin.y,
    w: params.size,
    h: params.size,
    path: blobPath(params),
    pluginKind: "blob",
    blobSeed: params.seed,
    blobComplexity: params.complexity,
    blobContrast: params.contrast,
    blobSize: params.size,
    fills: [{ type: "solid", color: params.color }],
    strokes: [],
  });
}

export function insertBlob(
  doc: Y.Doc,
  pageId: string,
  origin: { x: number; y: number },
  partial: Partial<BlobParams>,
  stopUndo?: () => void,
): string {
  const [index] = appendIndexes(doc, pageId, 1);
  const node = blobNode(partial, { parentId: pageId, index: index ?? "a0", origin });
  commitInsert(doc, [node], stopUndo);
  return node.id;
}

/** Новый контур у уже вставленного блоба. x/y не двигаются. Один шаг undo. */
export function updateBlob(doc: Y.Doc, id: string, partial: Partial<BlobParams>, stopUndo?: () => void): boolean {
  const ix = doc.getMap("nodes");
  if (!ix.get(id)) return false;
  const params = normalizeBlobParams(partial);
  commitUpdate(
    doc,
    {
      [id]: {
        name: `Блоб ${params.seed}`,
        w: params.size,
        h: params.size,
        path: blobPath(params),
        pluginKind: "blob",
        blobSeed: params.seed,
        blobComplexity: params.complexity,
        blobContrast: params.contrast,
        blobSize: params.size,
        fills: [{ type: "solid", color: params.color }],
      },
    },
    stopUndo,
  );
  return true;
}
