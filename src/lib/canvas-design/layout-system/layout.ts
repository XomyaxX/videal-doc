/**
 * Движок auto layout (§2.3 п.3–4). Чистая функция: рамка + дети → новые x/y/w/h.
 * padding: [top, right, bottom, left]. sizing и absolute читаются с ребёнка.
 * fill у родителя с hug по этой оси считается как fixed (иначе размер бесконечный).
 * baseline на поперечной оси = start (метрик шрифта нет).
 */
import { round2 } from "./mixed";

export type Sizing = "fixed" | "hug" | "fill";
export type MainAlign = "start" | "center" | "end" | "space-between";
export type CrossAlign = "start" | "center" | "end" | "stretch" | "baseline";

export type LayoutSpec = {
  mode: "horizontal" | "vertical";
  gap: number;
  padding: [number, number, number, number];
  align: { main: MainAlign; cross: CrossAlign };
  wrap: boolean;
  sizing: { h: Sizing; v: Sizing };
};

export type LayoutChild = {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** sizing по ширине и высоте самого ребёнка */
  sh?: Sizing;
  sv?: Sizing;
  absolute?: boolean;
  visible?: boolean;
  index?: string;
};

export type Placed = { id: string; x: number; y: number; w: number; h: number };

const MAIN: MainAlign[] = ["start", "center", "end", "space-between"];
const CROSS: CrossAlign[] = ["start", "center", "end", "stretch", "baseline"];
const SIZING: Sizing[] = ["fixed", "hug", "fill"];

function num(v: unknown, fallback = 0) {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function asSizing(v: unknown): Sizing {
  return SIZING.includes(v as Sizing) ? (v as Sizing) : "fixed";
}

/** null, если mode не horizontal/vertical (в том числе null и none). */
export function readLayout(raw: unknown): LayoutSpec | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (o.mode !== "horizontal" && o.mode !== "vertical") return null;
  let main: MainAlign = "start";
  let cross: CrossAlign = "start";
  if (typeof o.align === "string" && MAIN.includes(o.align as MainAlign)) main = o.align as MainAlign;
  else if (o.align && typeof o.align === "object") {
    const a = o.align as { main?: unknown; cross?: unknown };
    if (MAIN.includes(a.main as MainAlign)) main = a.main as MainAlign;
    if (CROSS.includes(a.cross as CrossAlign)) cross = a.cross as CrossAlign;
  }
  const pad = Array.isArray(o.padding) ? o.padding : [];
  const sizing = o.sizing && typeof o.sizing === "object" ? (o.sizing as { h?: unknown; v?: unknown }) : {};
  return {
    mode: o.mode,
    gap: num(o.gap),
    padding: [num(pad[0]), num(pad[1]), num(pad[2]), num(pad[3])],
    align: { main, cross },
    wrap: o.wrap === true,
    sizing: { h: asSizing(sizing.h), v: asSizing(sizing.v) },
  };
}

export function defaultAutoLayout(mode: "horizontal" | "vertical" = "horizontal"): LayoutSpec {
  return {
    mode,
    gap: 8,
    padding: [8, 8, 8, 8],
    align: { main: "start", cross: "start" },
    wrap: false,
    sizing: { h: "hug", v: "hug" },
  };
}

type Item = {
  id: string;
  baseMain: number;
  baseCross: number;
  fillMain: boolean;
  fillCross: boolean;
  main: number;
  cross: number;
};

function placeMain(sizes: number[], inner: number, gap: number, align: MainAlign, padStart: number) {
  const n = sizes.length;
  const content = sizes.reduce((s, v) => s + v, 0);
  const gaps = Math.max(0, n - 1);
  let useGap = gap;
  let start = padStart;
  if (align === "space-between" && gaps > 0) {
    useGap = (inner - content) / gaps;
  } else {
    const extra = inner - content - gaps * gap;
    if (align === "center") start = padStart + extra / 2;
    else if (align === "end") start = padStart + extra;
  }
  const pos: number[] = [];
  let cursor = start;
  for (const size of sizes) {
    pos.push(cursor);
    cursor += size + useGap;
  }
  return pos;
}

function layoutAxis(
  spec: { gap: number; padMainStart: number; padMainEnd: number; padCrossStart: number; padCrossEnd: number; alignMain: MainAlign; alignCross: CrossAlign; hugMain: boolean; hugCross: boolean; wrap: boolean },
  frameMain: number,
  frameCross: number,
  items: Item[],
): { main: number; cross: number; placed: { id: string; main: number; cross: number; mainSize: number; crossSize: number }[] } {
  const padM = spec.padMainStart + spec.padMainEnd;
  const padC = spec.padCrossStart + spec.padCrossEnd;
  if (!items.length) {
    return {
      main: spec.hugMain ? padM : frameMain,
      cross: spec.hugCross ? padC : frameCross,
      placed: [],
    };
  }
  const gap = spec.gap;
  const hugMain = spec.hugMain;
  // В hug по главной оси перенос не к чему прижимать — одна линия.
  const wrap = spec.wrap && !hugMain;
  const innerMainFixed = Math.max(0, frameMain - padM);

  const rows: Item[][] = [];
  if (!wrap) {
    rows.push(items);
  } else {
    let row: Item[] = [];
    let used = 0;
    for (const it of items) {
      const base = it.fillMain ? it.baseMain : it.baseMain;
      const need = row.length ? gap + base : base;
      if (row.length && used + need > innerMainFixed + 1e-6) {
        rows.push(row);
        row = [it];
        used = base;
      } else {
        row.push(it);
        used += need;
      }
    }
    if (row.length) rows.push(row);
  }

  const resolveRow = (row: Item[], innerMain: number) => {
    const fillCount = row.filter((it) => it.fillMain && !hugMain).length;
    const fixedSum = row.reduce((s, it) => s + (it.fillMain && !hugMain ? 0 : it.baseMain), 0);
    const gaps = Math.max(0, row.length - 1) * gap;
    let fillEach = 0;
    if (fillCount) {
      fillEach = (innerMain - fixedSum - gaps) / fillCount;
    }
    for (const it of row) {
      it.main = it.fillMain && !hugMain ? Math.max(0, fillEach) : it.baseMain;
    }
    const rowMain = hugMain ? row.reduce((s, it) => s + it.main, 0) + gaps : innerMain;
    return rowMain;
  };

  // Поперечный размер строки — после того, как известен innerCross.
  // Сначала главная ось, чтобы знать ширину hug.
  let frameMainOut = frameMain;
  if (hugMain) {
    const only = rows[0];
    resolveRow(only, 0);
    const content = only.reduce((s, it) => s + it.main, 0) + Math.max(0, only.length - 1) * gap;
    frameMainOut = content + padM;
  } else {
    for (const row of rows) resolveRow(row, innerMainFixed);
  }

  const innerMain = Math.max(0, frameMainOut - padM);
  const baseCross = (row: Item[]) => Math.max(...row.map((it) => it.baseCross), 0);
  let frameCrossOut = frameCross;
  let rowCross: number[] = [];
  if (spec.hugCross) {
    rowCross = rows.map((row) => baseCross(row));
    const content = rowCross.reduce((s, v) => s + v, 0) + Math.max(0, rows.length - 1) * gap;
    frameCrossOut = content + padC;
  } else if (!wrap) {
    const innerCross = Math.max(0, frameCross - padC);
    rowCross = [innerCross];
    frameCrossOut = frameCross;
  } else {
    rowCross = rows.map((row) => baseCross(row));
    frameCrossOut = frameCross;
  }
  const innerCross = Math.max(0, frameCrossOut - padC);

  const placed: { id: string; main: number; cross: number; mainSize: number; crossSize: number }[] = [];
  let crossCursor = spec.padCrossStart;
  rows.forEach((row, ri) => {
    const lineCross = spec.hugCross || wrap ? rowCross[ri] : innerCross;
    for (const it of row) {
      const stretch = it.fillCross || spec.alignCross === "stretch";
      // В hug по поперечной оси растягивать некуда — оставляем свой размер.
      it.cross = stretch && !spec.hugCross && !wrap ? innerCross : stretch && wrap ? lineCross : it.baseCross;
      if (stretch && wrap) it.cross = lineCross;
      if (!stretch) it.cross = it.baseCross;
    }
    const mains = row.map((it) => it.main);
    const rowInner = hugMain ? mains.reduce((s, v) => s + v, 0) + Math.max(0, row.length - 1) * gap : innerMain;
    const mainPos = placeMain(mains, rowInner, gap, spec.alignMain, spec.padMainStart);
    row.forEach((it, i) => {
      const stretched = (it.fillCross || spec.alignCross === "stretch") && !(spec.hugCross && !wrap);
      let crossPos = crossCursor;
      if (!stretched) {
        const extra = lineCross - it.cross;
        if (spec.alignCross === "center") crossPos = crossCursor + extra / 2;
        else if (spec.alignCross === "end") crossPos = crossCursor + extra;
      }
      placed.push({ id: it.id, main: mainPos[i], cross: crossPos, mainSize: it.main, crossSize: it.cross });
    });
    crossCursor += lineCross + gap;
  });

  return { main: frameMainOut, cross: frameCrossOut, placed };
}

export function layout(frame: { w: number; h: number }, spec: LayoutSpec, children: LayoutChild[]): { w: number; h: number; children: Placed[] } {
  const horizontal = spec.mode === "horizontal";
  const [top, right, bottom, left] = spec.padding;
  const flow = children.filter((c) => c.visible !== false && !c.absolute);
  const items: Item[] = flow.map((c) => {
    const sh = c.sh ?? "fixed";
    const sv = c.sv ?? "fixed";
    const baseMain = Math.max(0, horizontal ? c.w : c.h);
    const baseCross = Math.max(0, horizontal ? c.h : c.w);
    const fillMain = (horizontal ? sh : sv) === "fill";
    const fillCross = (horizontal ? sv : sh) === "fill";
    return { id: c.id, baseMain, baseCross, fillMain, fillCross, main: baseMain, cross: baseCross };
  });
  const hugMain = (horizontal ? spec.sizing.h : spec.sizing.v) === "hug";
  const hugCross = (horizontal ? spec.sizing.v : spec.sizing.h) === "hug";
  const axis = layoutAxis(
    {
      gap: spec.gap,
      padMainStart: horizontal ? left : top,
      padMainEnd: horizontal ? right : bottom,
      padCrossStart: horizontal ? top : left,
      padCrossEnd: horizontal ? bottom : right,
      alignMain: spec.align.main,
      alignCross: spec.align.cross === "baseline" ? "start" : spec.align.cross,
      hugMain,
      hugCross,
      wrap: spec.wrap,
    },
    horizontal ? frame.w : frame.h,
    horizontal ? frame.h : frame.w,
    items,
  );
  const byId = new Map(axis.placed.map((p) => [p.id, p]));
  const out: Placed[] = children.map((c) => {
    const p = byId.get(c.id);
    if (!p) return { id: c.id, x: round2(c.x), y: round2(c.y), w: round2(c.w), h: round2(c.h) };
    if (horizontal) return { id: c.id, x: round2(p.main), y: round2(p.cross), w: round2(p.mainSize), h: round2(p.crossSize) };
    return { id: c.id, x: round2(p.cross), y: round2(p.main), w: round2(p.crossSize), h: round2(p.mainSize) };
  });
  const w = round2(horizontal ? axis.main : axis.cross);
  const h = round2(horizontal ? axis.cross : axis.main);
  return { w, h, children: out };
}

/** Порядок потока по центру на главной оси (для перетаскивания). */
export function orderByPrimary(children: LayoutChild[], mode: "horizontal" | "vertical"): string[] {
  const flow = children.filter((c) => c.visible !== false && !c.absolute);
  return [...flow]
    .sort((a, b) => {
      const am = mode === "horizontal" ? a.x + a.w / 2 : a.y + a.h / 2;
      const bm = mode === "horizontal" ? b.x + b.w / 2 : b.y + b.h / 2;
      if (Math.abs(am - bm) > 1e-6) return am - bm;
      const ai = a.index ?? "";
      const bi = b.index ?? "";
      if (ai < bi) return -1;
      if (ai > bi) return 1;
      return a.id < b.id ? -1 : 1;
    })
    .map((c) => c.id);
}
