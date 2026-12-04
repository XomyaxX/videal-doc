/** Умные направляющие как в Figma. Локальный оверлей, в Yjs не пишутся, undo не затрагивают.
 *  snap() вызывается из planDragMove и из ресайза Transformer.
 *  extraSnapLines — точка расширения под линейки потока Grok Build C (сами линейки здесь не строятся). */
import { absBounds, childrenOf, descendants, type NodeIndex } from "./canvas-ydoc";

export const SNAP_SCREEN_PX = 4;
export const GUIDE_COLOR = "#F24822";
/** Волна 6, п.35: розовые отметки равных промежутков (как в Figma). */
export const GAP_GUIDE_COLOR = "#FF3DA5";
export const SNAP_DEBUG_STORAGE_KEY = "vdDebugSnap";

/**
 * Отладочный замер snap (бейдж мс). Включается один раз при монтировании:
 * localStorage.vdDebugSnap === "1" или ?debug=snap. На проде флаг выключен.
 */
export function isSnapDebugEnabled(
  search: string = "",
  storage?: { getItem(key: string): string | null } | null,
): boolean {
  try {
    const raw = search.startsWith("?") || search === "" ? search : `?${search}`;
    if (new URLSearchParams(raw).get("debug") === "snap") return true;
  } catch {
    /* ignore */
  }
  try {
    if (storage && storage.getItem(SNAP_DEBUG_STORAGE_KEY) === "1") return true;
  } catch {
    /* ignore */
  }
  return false;
}

export type Box = { x: number; y: number; w: number; h: number };
export type ExtraSnapLine = { axis: "x" | "y"; value: number };
export type ViewSize = { x: number; y: number; scale: number };

export type Guide =
  | { kind: "align"; axis: "x" | "y"; value: number; start: number; end: number }
  | { kind: "distance" | "gap"; axis: "x" | "y"; from: number; to: number; at: number; label: string };

export type SnapTarget = { id: string; box: Box; isParent?: boolean };

/** c0..c1 — диапазон объекта по поперечной оси: равные промежутки считаем только среди тех, кто стоит в одном ряду с движущимся. */
type Span = { id: string; a: number; b: number; c0?: number; c1?: number };
type AxisLines = { values: number[]; owners: string[][] };

export type SnapIndex = {
  zoom: number;
  threshold: number;
  targets: SnapTarget[];
  xLines: AxisLines;
  yLines: AxisLines;
  xSpans: Span[];
  ySpans: Span[];
  xPairs: { left: Span; right: Span; gap: number }[];
  yPairs: { left: Span; right: Span; gap: number }[];
  xGaps: number[];
  yGaps: number[];
  extra: ExtraSnapLine[];
};

export type SnapMoveResult = { dx: number; dy: number; guides: Guide[]; ms: number };
export type SnapResizeResult = { box: Box; guides: Guide[]; ms: number };

const EPS = 1e-4;

function guideKey(g: Guide): string {
  if (g.kind === "align") return `a:${g.axis}:${g.value}:${g.start}:${g.end}`;
  return `${g.kind}:${g.axis}:${g.from}:${g.to}:${g.at}`;
}

export function formatGuideNumber(n: number): string {
  const v = Math.abs(n) < 0.05 ? 0 : Math.round(n * 10) / 10;
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

export function unionBoxes(list: (Box | null | undefined)[]): Box | null {
  const b = list.filter((v): v is Box => Boolean(v));
  if (!b.length) return null;
  const x = Math.min(...b.map((v) => v.x));
  const y = Math.min(...b.map((v) => v.y));
  return { x, y, w: Math.max(...b.map((v) => v.x + v.w)) - x, h: Math.max(...b.map((v) => v.y + v.h)) - y };
}

export function shiftBox(b: Box, dx: number, dy: number): Box {
  return { x: b.x + dx, y: b.y + dy, w: b.w, h: b.h };
}

export function viewportWorld(view: ViewSize, size: { w: number; h: number }): Box {
  return { x: -view.x / view.scale, y: -view.y / view.scale, w: size.w / view.scale, h: size.h / view.scale };
}

export function boxesIntersect(a: Box, b: Box, pad = 0): boolean {
  return a.x <= b.x + b.w + pad && b.x <= a.x + a.w + pad && a.y <= b.y + b.h + pad && b.y <= a.y + a.h + pad;
}

export function overlapRange(a0: number, a1: number, b0: number, b1: number): [number, number] | null {
  const lo = Math.max(a0, b0);
  const hi = Math.min(a1, b1);
  return hi > lo + EPS ? [lo, hi] : null;
}

/** Нижняя граница в отсортированном массиве. */
export function lowerBound(values: number[], x: number): number {
  let lo = 0;
  let hi = values.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (values[mid] < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Ближайшее значение в отсортированном массиве в пределах порога, иначе null. */
export function nearestWithin(values: number[], x: number, threshold: number): number | null {
  if (!values.length) return null;
  const i = lowerBound(values, x);
  let best: number | null = null;
  let bestD = threshold;
  for (const j of [i - 1, i, i + 1]) {
    if (j < 0 || j >= values.length) continue;
    const d = Math.abs(values[j] - x);
    if (d <= bestD + EPS) {
      best = values[j];
      bestD = d;
    }
  }
  return best;
}

function pushUnique(map: Map<number, string[]>, value: number, id: string) {
  const key = Math.round(value * 1e6) / 1e6;
  const list = map.get(key);
  if (list) {
    if (!list.includes(id)) list.push(id);
  } else map.set(key, [id]);
}

function freezeAxis(map: Map<number, string[]>): AxisLines {
  const values = [...map.keys()].sort((a, b) => a - b);
  return { values, owners: values.map((v) => map.get(v) ?? []) };
}

function boxEdgesX(b: Box): number[] {
  return [b.x, b.x + b.w / 2, b.x + b.w];
}
function boxEdgesY(b: Box): number[] {
  return [b.y, b.y + b.h / 2, b.y + b.h];
}

/**
 * Индекс строится один раз на старте жеста: только видимые во вьюпорте соседи
 * (тот же родитель + сам родитель) и extraSnapLines. На каждом кадре — бинарный поиск.
 */
export function buildSnapIndex(opts: {
  ix: NodeIndex;
  movingIds: string[];
  viewport: Box;
  zoom: number;
  extraSnapLines?: ExtraSnapLine[];
}): SnapIndex {
  const zoom = opts.zoom > 0 ? opts.zoom : 1;
  const threshold = SNAP_SCREEN_PX / zoom;
  const exclude = new Set<string>();
  const parents = new Set<string>();
  for (const id of opts.movingIds) {
    const n = opts.ix.byId[id];
    if (!n) continue;
    exclude.add(id);
    for (const d of descendants(opts.ix, id)) exclude.add(d);
    if (n.parentId) parents.add(n.parentId);
  }

  const targets: SnapTarget[] = [];
  const seen = new Set<string>();
  const addTarget = (id: string, box: Box | null, isParent = false) => {
    if (!box || seen.has(id)) return;
    seen.add(id);
    targets.push({ id, box, isParent });
  };

  for (const pid of parents) {
    const p = opts.ix.byId[pid];
    if (p && p.type !== "page" && p.visible !== false) addTarget(pid, absBounds(opts.ix, pid), true);
    for (const kid of childrenOf(opts.ix, pid)) {
      if (exclude.has(kid.id) || kid.visible === false) continue;
      const box = absBounds(opts.ix, kid.id);
      if (!box || !boxesIntersect(box, opts.viewport, threshold)) continue;
      addTarget(kid.id, box, false);
    }
  }

  const extra = opts.extraSnapLines ? opts.extraSnapLines.slice() : [];
  const xMap = new Map<number, string[]>();
  const yMap = new Map<number, string[]>();
  for (const t of targets) {
    for (const v of boxEdgesX(t.box)) pushUnique(xMap, v, t.id);
    for (const v of boxEdgesY(t.box)) pushUnique(yMap, v, t.id);
  }
  for (const [i, line] of extra.entries()) {
    const id = `__extra_${i}`;
    if (line.axis === "x") pushUnique(xMap, line.value, id);
    else pushUnique(yMap, line.value, id);
  }

  // Для промежутков родитель входит как две нулевые кромки (внутренние отступы),
  // а не как широкий спан, который перекрыл бы всех детей.
  const xSpans: Span[] = [];
  const ySpans: Span[] = [];
  for (const t of targets) {
    if (t.isParent) {
      xSpans.push({ id: t.id + ":l", a: t.box.x, b: t.box.x, c0: t.box.y, c1: t.box.y + t.box.h });
      xSpans.push({ id: t.id + ":r", a: t.box.x + t.box.w, b: t.box.x + t.box.w, c0: t.box.y, c1: t.box.y + t.box.h });
      ySpans.push({ id: t.id + ":t", a: t.box.y, b: t.box.y, c0: t.box.x, c1: t.box.x + t.box.w });
      ySpans.push({ id: t.id + ":b", a: t.box.y + t.box.h, b: t.box.y + t.box.h, c0: t.box.x, c1: t.box.x + t.box.w });
    } else {
      xSpans.push({ id: t.id, a: t.box.x, b: t.box.x + t.box.w, c0: t.box.y, c1: t.box.y + t.box.h });
      ySpans.push({ id: t.id, a: t.box.y, b: t.box.y + t.box.h, c0: t.box.x, c1: t.box.x + t.box.w });
    }
  }
  xSpans.sort((s, u) => s.a - u.a || s.b - u.b);
  ySpans.sort((s, u) => s.a - u.a || s.b - u.b);
  const xPairs = consecutivePairs(xSpans);
  const yPairs = consecutivePairs(ySpans);

  return {
    zoom,
    threshold,
    targets,
    xLines: freezeAxis(xMap),
    yLines: freezeAxis(yMap),
    xSpans,
    ySpans,
    xPairs,
    yPairs,
    xGaps: uniqueGaps(xPairs),
    yGaps: uniqueGaps(yPairs),
    extra,
  };
}

type AxisSnap = { delta: number; guides: Guide[] };

/** Ближайший свободный сосед справа у каждого спана. O(n). */
function consecutivePairs(spans: Span[]): { left: Span; right: Span; gap: number }[] {
  const pairs: { left: Span; right: Span; gap: number }[] = [];
  for (let i = 0; i < spans.length; i++) {
    for (let j = i + 1; j < spans.length; j++) {
      const g = spans[j].a - spans[i].b;
      if (g <= EPS) continue;
      pairs.push({ left: spans[i], right: spans[j], gap: g });
      break;
    }
  }
  return pairs;
}

function uniqueGaps(pairs: { gap: number }[]): number[] {
  const seen = new Set<number>();
  const gaps: number[] = [];
  for (const p of pairs) {
    const key = Math.round(p.gap * 100) / 100;
    if (seen.has(key)) continue;
    seen.add(key);
    gaps.push(p.gap);
  }
  return gaps;
}

/** Спаны, чей диапазон по поперечной оси пересекает [c0, c1] движущегося объекта. Если отсеяли всех лишних — исходный массив (кэш пар остаётся в силе). */
export function rowSpans(spans: Span[], c0: number, c1: number): Span[] {
  const keep = spans.filter((sp) => sp.c0 === undefined || sp.c1 === undefined || (sp.c1 >= c0 - EPS && sp.c0 <= c1 + EPS));
  return keep.length === spans.length ? spans : keep;
}

function collectGapPositions(
  spans: Span[],
  size: number,
  pairs?: { left: Span; right: Span; gap: number }[],
  gaps?: number[],
): number[] {
  const out: number[] = [];
  const seen = new Set<number>();
  const add = (v: number) => {
    const key = Math.round(v * 1e4) / 1e4;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(v);
  };
  const ps = pairs ?? consecutivePairs(spans);
  const gs = gaps ?? uniqueGaps(ps);
  for (const p of ps) {
    if (p.gap > size + EPS) add(p.left.b + (p.gap - size) / 2);
  }
  for (const g of gs) {
    for (const s of spans) {
      add(s.b + g);
      add(s.a - g - size);
    }
  }
  out.sort((a, b) => a - b);
  return out;
}

function bestAxisSnap(opts: {
  proposed: number;
  size: number;
  lines: AxisLines;
  gapPositions: number[];
  threshold: number;
  moving: Box;
  targets: SnapTarget[];
  axis: "x" | "y";
}): AxisSnap | null {
  const { proposed, size, lines, gapPositions, threshold, moving, targets, axis } = opts;
  const edges = [proposed, proposed + size / 2, proposed + size];
  type Cand = { delta: number; kind: "align" | "gap"; value: number };
  const cands: Cand[] = [];
  for (const e of edges) {
    const hit = nearestWithin(lines.values, e, threshold);
    if (hit != null) cands.push({ delta: hit - e, kind: "align", value: hit });
  }
  const gapHit = nearestWithin(gapPositions, proposed, threshold);
  if (gapHit != null) cands.push({ delta: gapHit - proposed, kind: "gap", value: gapHit });
  if (!cands.length) return null;
  let bestD = Infinity;
  for (const c of cands) if (Math.abs(c.delta) < bestD) bestD = Math.abs(c.delta);
  const applied = cands.find((c) => Math.abs(Math.abs(c.delta) - bestD) <= EPS);
  if (!applied) return null;
  const delta = applied.delta;
  const box0 = axis === "x" ? proposed + delta : moving.x;
  const box1 = axis === "x" ? proposed + delta + size : moving.x + moving.w;
  const oy0 = axis === "x" ? moving.y : proposed + delta;
  const oy1 = axis === "x" ? moving.y + moving.h : proposed + delta + size;
  const guides: Guide[] = [];

  const aligned = new Set<number>();
  const nowEdges = axis === "x" ? [box0, (box0 + box1) / 2, box1] : [oy0, (oy0 + oy1) / 2, oy1];
  for (const e of nowEdges) {
    const i = lowerBound(lines.values, e - EPS);
    for (let j = i; j < lines.values.length && lines.values[j] <= e + EPS * 10; j++) {
      if (Math.abs(lines.values[j] - e) <= 1e-3) aligned.add(lines.values[j]);
    }
  }
  for (const value of aligned) {
    const owners = lines.owners[lines.values.indexOf(value)] ?? [];
    let start = axis === "x" ? moving.y : moving.x;
    let end = axis === "x" ? moving.y + moving.h : moving.x + moving.w;
    for (const t of targets) {
      if (!owners.includes(t.id) && !owners.some((id) => id.startsWith("__extra_"))) continue;
      if (owners.includes(t.id)) {
        start = Math.min(start, axis === "x" ? t.box.y : t.box.x);
        end = Math.max(end, axis === "x" ? t.box.y + t.box.h : t.box.x + t.box.w);
      }
    }
    // extra-линии: растянуть на сам объект (короткая черта всё равно видна)
    if (end - start < EPS) {
      start = axis === "x" ? moving.y : moving.x;
      end = axis === "x" ? moving.y + moving.h : moving.x + moving.w;
    }
    const pad = threshold * 3;
    guides.push({ kind: "align", axis, value, start: start - pad, end: end + pad });
  }

  // Подписи расстояний до ближайших соседей по этой оси (если есть перекрытие по перпендикуляру).
  const moved: Box =
    axis === "x"
      ? { x: proposed + delta, y: moving.y, w: size, h: moving.h }
      : { x: moving.x, y: proposed + delta, w: moving.w, h: size };
  pushNeighborDistances(guides, moved, targets, axis);
  pushEqualGapMarks(guides, moved, targets, axis);
  return { delta, guides };
}

function midOverlap(a: Box, b: Box, axis: "x" | "y"): number | null {
  const r =
    axis === "x"
      ? overlapRange(a.y, a.y + a.h, b.y, b.y + b.h)
      : overlapRange(a.x, a.x + a.w, b.x, b.x + b.w);
  if (!r) return null;
  return (r[0] + r[1]) / 2;
}

function pushNeighborDistances(guides: Guide[], moving: Box, targets: SnapTarget[], axis: "x" | "y") {
  type Side = { dist: number; from: number; to: number; at: number };
  let left: Side | null = null;
  let right: Side | null = null;
  for (const t of targets) {
    if (t.isParent) continue;
    const at = midOverlap(moving, t.box, axis);
    if (at == null) continue;
    if (axis === "x") {
      if (t.box.x + t.box.w <= moving.x + EPS) {
        const dist = moving.x - (t.box.x + t.box.w);
        if (dist >= -EPS && (!left || dist < left.dist)) left = { dist, from: t.box.x + t.box.w, to: moving.x, at };
      } else if (t.box.x >= moving.x + moving.w - EPS) {
        const dist = t.box.x - (moving.x + moving.w);
        if (dist >= -EPS && (!right || dist < right.dist)) right = { dist, from: moving.x + moving.w, to: t.box.x, at };
      }
    } else {
      if (t.box.y + t.box.h <= moving.y + EPS) {
        const dist = moving.y - (t.box.y + t.box.h);
        if (dist >= -EPS && (!left || dist < left.dist)) left = { dist, from: t.box.y + t.box.h, to: moving.y, at };
      } else if (t.box.y >= moving.y + moving.h - EPS) {
        const dist = t.box.y - (moving.y + moving.h);
        if (dist >= -EPS && (!right || dist < right.dist)) right = { dist, from: moving.y + moving.h, to: t.box.y, at };
      }
    }
  }
  for (const s of [left, right]) {
    if (!s || s.dist <= EPS) continue;
    guides.push({ kind: "distance", axis, from: s.from, to: s.to, at: s.at, label: formatGuideNumber(s.dist) });
  }
}

function almostEqualGap(a: number, b: number) {
  return Math.abs(a - b) <= 0.51;
}

function pushEqualGapMarks(guides: Guide[], moving: Box, targets: SnapTarget[], axis: "x" | "y") {
  const items: { id: string; a: number; b: number; box: Box }[] = [];
  const addItem = (id: string, a: number, b: number, box: Box) => items.push({ id, a, b, box });
  for (const t of targets) {
    if (t.isParent) {
      if (axis === "x") {
        addItem(t.id + ":l", t.box.x, t.box.x, { x: t.box.x, y: t.box.y, w: 0, h: t.box.h });
        addItem(t.id + ":r", t.box.x + t.box.w, t.box.x + t.box.w, { x: t.box.x + t.box.w, y: t.box.y, w: 0, h: t.box.h });
      } else {
        addItem(t.id + ":t", t.box.y, t.box.y, { x: t.box.x, y: t.box.y, w: t.box.w, h: 0 });
        addItem(t.id + ":b", t.box.y + t.box.h, t.box.y + t.box.h, { x: t.box.x, y: t.box.y + t.box.h, w: t.box.w, h: 0 });
      }
    } else {
      addItem(t.id, axis === "x" ? t.box.x : t.box.y, axis === "x" ? t.box.x + t.box.w : t.box.y + t.box.h, t.box);
    }
  }
  // только соседи в одном ряду с движущимся объектом (перекрытие по поперечной оси)
  const c0 = axis === "x" ? moving.y : moving.x;
  const c1 = c0 + (axis === "x" ? moving.h : moving.w);
  for (let i = items.length - 1; i >= 0; i--) {
    const bx = items[i].box;
    const q0 = axis === "x" ? bx.y : bx.x;
    const q1 = q0 + (axis === "x" ? bx.h : bx.w);
    if (q1 < c0 - EPS || q0 > c1 + EPS) items.splice(i, 1);
  }
  items.push({
    id: "__moving",
    a: axis === "x" ? moving.x : moving.y,
    b: axis === "x" ? moving.x + moving.w : moving.y + moving.h,
    box: moving,
  });
  items.sort((p, q) => p.a - q.a || p.b - q.b);
  const gaps: { from: number; to: number; at: number; size: number }[] = [];
  for (let i = 0; i < items.length - 1; i++) {
    const a = items[i];
    const b = items[i + 1];
    const size = b.a - a.b;
    if (size <= EPS) continue;
    const at = midOverlap(a.box, b.box, axis);
    // равные промежутки подписываем и без перекрытия — ставим метку по середине полосы
    const mid =
      at ??
      (axis === "x"
        ? (Math.min(a.box.y + a.box.h, b.box.y + b.box.h) + Math.max(a.box.y, b.box.y)) / 2
        : (Math.min(a.box.x + a.box.w, b.box.x + b.box.w) + Math.max(a.box.x, b.box.x)) / 2);
    gaps.push({ from: a.b, to: b.a, at: mid, size });
  }
  if (gaps.length < 2) return;
  const buckets = new Map<number, typeof gaps>();
  for (const g of gaps) {
    const key = Math.round(g.size * 2) / 2; // шаг 0.5, согласован с almostEqualGap(0.51)
    const list = buckets.get(key);
    if (list) list.push(g);
    else buckets.set(key, [g]);
  }
  const m0 = axis === "x" ? moving.x : moving.y;
  const m1 = m0 + (axis === "x" ? moving.w : moving.h);
  for (const group of buckets.values()) {
    if (group.length < 2) continue;
    if (!group.some((g) => Math.abs(g.to - m0) <= 1e-3 || Math.abs(g.from - m1) <= 1e-3)) continue;
    const label = formatGuideNumber(group[0].size);
    for (const g of group) {
      guides.push({ kind: "gap", axis, from: g.from, to: g.to, at: g.at, label });
    }
  }
}

function pixelDelta(start: number, snapped: boolean): number {
  if (snapped) return 0;
  return Math.round(start) - start;
}

export function snapMove(opts: {
  index: SnapIndex;
  startBox: Box;
  dx: number;
  dy: number;
  ctrlKey?: boolean;
  pixelGrid?: boolean;
}): SnapMoveResult {
  const t0 = performance.now();
  const pixelGrid = opts.pixelGrid !== false;
  if (opts.ctrlKey) return { dx: opts.dx, dy: opts.dy, guides: [], ms: performance.now() - t0 };
  const moving = shiftBox(opts.startBox, opts.dx, opts.dy);
  const { index } = opts;
  // Волна 6, п.35: равный шаг берём только у объектов в одном ряду (перекрытие по поперечной оси), как в Figma
  const rowX = rowSpans(index.xSpans, moving.y, moving.y + moving.h);
  const rowY = rowSpans(index.ySpans, moving.x, moving.x + moving.w);
  const gapX = rowX === index.xSpans ? collectGapPositions(index.xSpans, moving.w, index.xPairs, index.xGaps) : collectGapPositions(rowX, moving.w);
  const gapY = rowY === index.ySpans ? collectGapPositions(index.ySpans, moving.h, index.yPairs, index.yGaps) : collectGapPositions(rowY, moving.h);
  const sx = bestAxisSnap({
    proposed: moving.x,
    size: moving.w,
    lines: index.xLines,
    gapPositions: gapX,
    threshold: index.threshold,
    moving,
    targets: index.targets,
    axis: "x",
  });
  const sy = bestAxisSnap({
    proposed: moving.y,
    size: moving.h,
    lines: index.yLines,
    gapPositions: gapY,
    threshold: index.threshold,
    moving,
    targets: index.targets,
    axis: "y",
  });
  let dx = opts.dx + (sx?.delta ?? 0);
  let dy = opts.dy + (sy?.delta ?? 0);
  if (pixelGrid) {
    const x = opts.startBox.x + dx;
    const y = opts.startBox.y + dy;
    if (!sx) dx += pixelDelta(x, false);
    if (!sy) dy += pixelDelta(y, false);
  }
  const guides = [...(sx?.guides ?? []), ...(sy?.guides ?? [])];
  const finalBox = shiftBox(opts.startBox, dx, dy);
  if (sx || sy) {
    const extra: Guide[] = [];
    pushNeighborDistances(extra, finalBox, index.targets, "x");
    pushNeighborDistances(extra, finalBox, index.targets, "y");
    pushEqualGapMarks(extra, finalBox, index.targets, "x");
    pushEqualGapMarks(extra, finalBox, index.targets, "y");
    for (const g of extra) {
      const dup = guides.some((s) => guideKey(s) === guideKey(g));
      if (!dup) guides.push(g);
    }
  }
  return { dx, dy, guides: dropShadowedDistances(guides), ms: performance.now() - t0 };
}

/** Красная подпись расстояния не нужна там, где тот же отрезок уже показан розовой отметкой равного промежутка. */
export function dropShadowedDistances(guides: Guide[]): Guide[] {
  const gaps = guides.filter((g) => g.kind === "gap");
  if (!gaps.length) return guides;
  return guides.filter(
    (g) =>
      g.kind !== "distance" ||
      !gaps.some((q) => q.kind === "gap" && q.axis === g.axis && Math.abs(q.from - g.from) <= 1e-3 && Math.abs(q.to - g.to) <= 1e-3),
  );
}

function snapEdge(value: number, lines: AxisLines, threshold: number): number | null {
  return nearestWithin(lines.values, value, threshold);
}

export function snapResize(opts: {
  index: SnapIndex;
  startBox: Box;
  nextBox: Box;
  ctrlKey?: boolean;
  pixelGrid?: boolean;
}): SnapResizeResult {
  const t0 = performance.now();
  const pixelGrid = opts.pixelGrid !== false;
  if (opts.ctrlKey) return { box: { ...opts.nextBox }, guides: [], ms: performance.now() - t0 };
  const prev = opts.startBox;
  const box = { ...opts.nextBox };
  const { index } = opts;
  const leftMoved = Math.abs(box.x - prev.x) > EPS;
  const rightMoved = Math.abs(box.x + box.w - (prev.x + prev.w)) > EPS;
  const topMoved = Math.abs(box.y - prev.y) > EPS;
  const bottomMoved = Math.abs(box.y + box.h - (prev.y + prev.h)) > EPS;

  const guides: Guide[] = [];
  const snapSide = (axis: "x" | "y", movingLeft: boolean, movingRight: boolean) => {
    const lines = axis === "x" ? index.xLines : index.yLines;
    let a = axis === "x" ? box.x : box.y;
    let b = axis === "x" ? box.x + box.w : box.y + box.h;
    let snapped = false;
    if (movingLeft) {
      const hit = snapEdge(a, lines, index.threshold);
      if (hit != null) {
        a = hit;
        snapped = true;
      } else if (pixelGrid) a = Math.round(a);
    }
    if (movingRight) {
      const hit = snapEdge(b, lines, index.threshold);
      if (hit != null) {
        b = hit;
        snapped = true;
      } else if (pixelGrid) b = Math.round(b);
    }
    if (b - a < 1) return;
    if (axis === "x") {
      box.x = a;
      box.w = b - a;
    } else {
      box.y = a;
      box.h = b - a;
    }
    if (snapped) {
      const dummy = bestAxisSnap({
        proposed: a,
        size: b - a,
        lines,
        gapPositions: [],
        threshold: index.threshold,
        moving: box,
        targets: index.targets,
        axis,
      });
      if (dummy) guides.push(...dummy.guides);
    }
  };
  snapSide("x", leftMoved, rightMoved);
  snapSide("y", topMoved, bottomMoved);
  if (box.w < 1) box.w = 1;
  if (box.h < 1) box.h = 1;
  return { box, guides, ms: performance.now() - t0 };
}

/**
 * Alt, без драга: красные расстояния от выделенного объекта (bbox) до наведённого.
 * Если выделенный целиком внутри наведённого — четыре внутренних отступа, иначе зазор по осям.
 */
export function measureBetween(selected: Box, hovered: Box): Guide[] {
  const guides: Guide[] = [];
  const inside =
    selected.x >= hovered.x - EPS &&
    selected.y >= hovered.y - EPS &&
    selected.x + selected.w <= hovered.x + hovered.w + EPS &&
    selected.y + selected.h <= hovered.y + hovered.h + EPS;

  const add = (axis: "x" | "y", from: number, to: number, at: number) => {
    const dist = to - from;
    if (dist <= EPS) return;
    const midAt =
      at ??
      (axis === "x"
        ? selected.y + selected.h / 2
        : selected.x + selected.w / 2);
    guides.push({ kind: "distance", axis, from, to, at: midAt, label: formatGuideNumber(dist) });
  };

  if (inside) {
    const cy = selected.y + selected.h / 2;
    const cx = selected.x + selected.w / 2;
    add("x", hovered.x, selected.x, cy);
    add("x", selected.x + selected.w, hovered.x + hovered.w, cy);
    add("y", hovered.y, selected.y, cx);
    add("y", selected.y + selected.h, hovered.y + hovered.h, cx);
    return guides;
  }

  const yOver = overlapRange(selected.y, selected.y + selected.h, hovered.y, hovered.y + hovered.h);
  const xOver = overlapRange(selected.x, selected.x + selected.w, hovered.x, hovered.x + hovered.w);
  const yAt = yOver ? (yOver[0] + yOver[1]) / 2 : (Math.max(selected.y, hovered.y) + Math.min(selected.y + selected.h, hovered.y + hovered.h)) / 2;
  const xAt = xOver ? (xOver[0] + xOver[1]) / 2 : (Math.max(selected.x, hovered.x) + Math.min(selected.x + selected.w, hovered.x + hovered.w)) / 2;

  if (selected.x + selected.w <= hovered.x + EPS) add("x", selected.x + selected.w, hovered.x, yAt);
  else if (hovered.x + hovered.w <= selected.x + EPS) add("x", hovered.x + hovered.w, selected.x, yAt);
  else {
    // перекрытие по X — покажем разницу ближних рёбер, если объекты рядом по смыслу Alt
    if (Math.abs(selected.x - hovered.x) > EPS) {
      const a = Math.min(selected.x, hovered.x);
      const b = Math.max(selected.x, hovered.x);
      add("x", a, b, yAt);
    }
  }

  if (selected.y + selected.h <= hovered.y + EPS) add("y", selected.y + selected.h, hovered.y, xAt);
  else if (hovered.y + hovered.h <= selected.y + EPS) add("y", hovered.y + hovered.h, selected.y, xAt);
  else if (Math.abs(selected.y - hovered.y) > EPS) {
    const a = Math.min(selected.y, hovered.y);
    const b = Math.max(selected.y, hovered.y);
    add("y", a, b, xAt);
  }
  return guides;
}

/** AABB повёрнутого прямоугольника Konva (x/y — левый верх до поворота вокруг центра). */
export function aabbFromRotated(box: { x: number; y: number; width: number; height: number; rotation?: number }): Box {
  const rot = ((box.rotation ?? 0) * Math.PI) / 180;
  if (Math.abs(rot) < 1e-8) return { x: box.x, y: box.y, w: box.width, h: box.height };
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  const corners = [
    [-box.width / 2, -box.height / 2],
    [box.width / 2, -box.height / 2],
    [box.width / 2, box.height / 2],
    [-box.width / 2, box.height / 2],
  ].map(([dx, dy]) => ({ x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos }));
  const xs = corners.map((p) => p.x);
  const ys = corners.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** Применяет AABB после snap к коробке Transformer, сохраняя поворот. */
export function applySnappedAabb(
  konvaBox: { x: number; y: number; width: number; height: number; rotation?: number },
  snapped: Box,
): { x: number; y: number; width: number; height: number; rotation: number } {
  const rot = konvaBox.rotation ?? 0;
  if (Math.abs(rot) < 1e-6) return { x: snapped.x, y: snapped.y, width: snapped.w, height: snapped.h, rotation: 0 };
  const cur = aabbFromRotated(konvaBox);
  return {
    x: konvaBox.x + (snapped.x - cur.x),
    y: konvaBox.y + (snapped.y - cur.y),
    width: Math.max(1, konvaBox.width + (snapped.w - cur.w)),
    height: Math.max(1, konvaBox.height + (snapped.h - cur.h)),
    rotation: rot,
  };
}

export type GuidePrim =
  | { t: "line"; points: number[]; cap?: boolean; tone?: "gap" }
  | { t: "text"; x: number; y: number; text: string; tone?: "gap" };

/** Примитивы оверлея: линии, засечки, подписи. Координаты — мировые. */
export function guidePrimitives(guides: Guide[], scale: number): GuidePrim[] {
  const cap = 6 / (scale || 1);
  const out: GuidePrim[] = [];
  for (const g of guides) {
    if (g.kind === "align") {
      if (g.axis === "x") out.push({ t: "line", points: [g.value, g.start, g.value, g.end] });
      else out.push({ t: "line", points: [g.start, g.value, g.end, g.value] });
      continue;
    }
    const tone = g.kind === "gap" ? ({ tone: "gap" } as const) : {};
    const a = Math.min(g.from, g.to);
    const b = Math.max(g.from, g.to);
    if (g.axis === "x") {
      out.push({ t: "line", points: [a, g.at, b, g.at], cap: true, ...tone });
      out.push({ t: "line", points: [a, g.at - cap, a, g.at + cap], ...tone });
      out.push({ t: "line", points: [b, g.at - cap, b, g.at + cap], ...tone });
      out.push({ t: "text", x: (a + b) / 2, y: g.at, text: g.label, ...tone });
    } else {
      out.push({ t: "line", points: [g.at, a, g.at, b], cap: true, ...tone });
      out.push({ t: "line", points: [g.at - cap, a, g.at + cap, a], ...tone });
      out.push({ t: "line", points: [g.at - cap, b, g.at + cap, b], ...tone });
      out.push({ t: "text", x: g.at, y: (a + b) / 2, text: g.label, ...tone });
    }
  }
  return out;
}
