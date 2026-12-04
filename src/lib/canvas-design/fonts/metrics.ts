import { deltaToRuns, layoutText, type RawDoc } from "@videal-doc/canvas-export-import";
import { DEFAULT_TEXT_STYLE, type NodeData, type TextRun, type TextStyle } from "@/lib/canvas-ydoc";
import { mergeExtraAttrs } from "./details";

export const SIZE_PRESETS = [8, 10, 12, 14, 16, 18, 24, 32, 48, 64, 96, 128];

export type LineHeightMode = "auto" | "px" | "percent";

type DeltaOp = { insert?: unknown; attributes?: Record<string, unknown> };

export function styleOf(style: Partial<TextStyle> | null | undefined): TextStyle {
  return { ...DEFAULT_TEXT_STYLE, ...(style ?? {}) };
}

/** Доля межстрочного интервала для Konva (множитель к кеглю). Число без единицы — пиксели. */
export function lineHeightRatio(style: Pick<TextStyle, "lineHeight" | "fontSize" | "lineHeightUnit">): number {
  if (style.lineHeight === "auto") return 1.2;
  const n = Number(style.lineHeight);
  const fs = Math.max(1, style.fontSize);
  if (!Number.isFinite(n) || n <= 0) return 1.2;
  if (style.lineHeightUnit === "percent") return n / 100;
  return n / fs;
}

export function letterPxToPercent(px: number, fontSize: number): number {
  return (px / Math.max(1, fontSize)) * 100;
}

export function letterPercentToPx(percent: number, fontSize: number): number {
  return (percent / 100) * Math.max(1, fontSize);
}

export function lineHeightMode(style: Pick<TextStyle, "lineHeight" | "lineHeightUnit">): LineHeightMode {
  if (style.lineHeight === "auto") return "auto";
  return style.lineHeightUnit === "percent" ? "percent" : "px";
}

/** Смена единицы. Проценты хранятся числом (120 = 120%), пиксели — как раньше. */
export function setLineHeightMode(style: TextStyle, mode: LineHeightMode): Partial<TextStyle> {
  const fs = Math.max(1, style.fontSize);
  if (mode === "auto") return { lineHeight: "auto", lineHeightUnit: "px" };
  if (mode === "px") {
    if (style.lineHeight === "auto") return { lineHeight: round1(fs * 1.2), lineHeightUnit: "px" };
    if (style.lineHeightUnit === "percent") return { lineHeight: round1((Number(style.lineHeight) / 100) * fs), lineHeightUnit: "px" };
    return { lineHeight: style.lineHeight, lineHeightUnit: "px" };
  }
  if (style.lineHeight === "auto") return { lineHeight: 120, lineHeightUnit: "percent" };
  if (style.lineHeightUnit === "percent") return { lineHeight: style.lineHeight, lineHeightUnit: "percent" };
  return { lineHeight: round1((Number(style.lineHeight) / fs) * 100), lineHeightUnit: "percent" };
}

function round1(n: number) {
  return Math.round(n * 10) / 10;
}

/** Процентный интерлиньяж → пиксели для пакета экспорта. Документ-источник не меняется. */
export function expandStyle(style: TextStyle): TextStyle {
  const next: TextStyle = { ...style };
  delete next.lineHeightUnit;
  if (style.lineHeight === "auto" || style.lineHeightUnit !== "percent") return next;
  next.lineHeight = (Number(style.lineHeight) / 100) * Math.max(1, style.fontSize);
  return next;
}

export function expandNodeMetrics<T extends { style?: Partial<TextStyle>; runs?: TextRun[]; fontSize?: never }>(node: T): T {
  const baseIn = styleOf(node.style);
  const runs = node.runs ?? [];
  const percentBase = baseIn.lineHeight !== "auto" && baseIn.lineHeightUnit === "percent";
  const percentRun = runs.some((r) => r.style.lineHeightUnit === "percent" || (percentBase && r.style.fontSize != null && r.style.lineHeight == null && r.style.lineHeight !== "auto"));
  if (!percentBase && !percentRun && baseIn.lineHeightUnit == null && !runs.some((r) => r.style.lineHeightUnit)) return node;
  const copy = structuredClone(node) as T;
  const nextRuns = (copy.runs ?? []).map((run) => {
    const st: TextRun["style"] = { ...run.style };
    if (st.lineHeight === "auto") {
      delete st.lineHeightUnit;
      return { ...run, style: st };
    }
    const unit = st.lineHeightUnit ?? baseIn.lineHeightUnit;
    const fs = st.fontSize ?? baseIn.fontSize;
    if (st.lineHeight == null && percentBase && st.fontSize != null) {
      st.lineHeight = (Number(baseIn.lineHeight) / 100) * Math.max(1, st.fontSize);
    } else if (st.lineHeight != null && unit === "percent") {
      st.lineHeight = (Number(st.lineHeight) / 100) * Math.max(1, fs);
    }
    delete st.lineHeightUnit;
    return { ...run, style: st };
  });
  if (nextRuns.length) copy.runs = nextRuns;
  copy.style = expandStyle(baseIn);
  return copy;
}

export function expandRawMetrics(doc: RawDoc): RawDoc {
  if (!doc || typeof doc !== "object" || !("nodes" in doc) || !doc.nodes || typeof doc.nodes !== "object") return doc;
  const nodes: Record<string, unknown> = {};
  for (const [id, node] of Object.entries(doc.nodes as Record<string, unknown>)) {
    nodes[id] = node && typeof node === "object" ? expandNodeMetrics(node as NodeData) : node;
  }
  return { ...doc, nodes };
}

/** deltaToRuns выкидывает неизвестный ключ. Вернуть lineHeightUnit на runs с тем же диапазоном. */
export function mergeLineHeightUnits(delta: DeltaOp[], runs: TextRun[]) {
  let pos = 0;
  const spans: { start: number; end: number; unit: "px" | "percent" }[] = [];
  for (const op of delta) {
    const len = typeof op.insert === "string" ? op.insert.length : 1;
    const unit = op.attributes?.lineHeightUnit;
    if (unit === "px" || unit === "percent") spans.push({ start: pos, end: pos + len, unit });
    pos += len;
  }
  for (const run of runs) {
    const hit = spans.find((s) => s.start <= run.start && s.end >= run.end);
    if (hit) run.style = { ...run.style, lineHeightUnit: hit.unit };
  }
}

export function assignTextWithUnits(node: Record<string, unknown>, delta: DeltaOp[]) {
  const parts = deltaToRuns(delta);
  const base = (parts.runs ?? []) as TextRun[];
  if (base.length) mergeLineHeightUnits(delta, base);
  const runs = mergeExtraAttrs(delta, base);
  Object.assign(node, parts, { runs: runs.length ? runs : undefined });
}

let widthCanvas: HTMLCanvasElement | null = null;

/** Ширина строки. В браузере — canvas, иначе грубая оценка. Трекинг сюда не входит: его добавляет раскладка. */
export function measureStyleWidth(text: string, style: TextStyle): number {
  if (typeof document !== "undefined") {
    widthCanvas ??= document.createElement("canvas");
    const ctx = widthCanvas.getContext("2d");
    if (ctx) {
      ctx.font = `${style.italic ? "italic " : ""}${style.fontWeight || 400} ${style.fontSize}px ${style.fontFamily}`;
      return ctx.measureText(text).width;
    }
  }
  return text.length * style.fontSize * 0.5;
}

export function measureTextBox(node: NodeData, measure?: (text: string, style: TextStyle) => number): { w: number; h: number } {
  const expanded = expandNodeMetrics(node);
  const style = styleOf(expanded.style);
  const mode = node.textAutoResize ?? "width";
  const width = mode === "width" ? undefined : Math.max(1, node.w);
  const m = measure ?? measureStyleWidth;
  const lines = layoutText(expanded as never, style as never, mode === "width" ? undefined : m, width);
  let w = 0;
  let h = 0;
  for (const line of lines) {
    let lw = 0;
    for (const seg of line.segs) lw += m(seg.text, seg.style as TextStyle) + seg.text.length * (seg.style.letterSpacing || 0);
    w = Math.max(w, lw);
    h += line.lh || style.fontSize * 1.2;
  }
  if (!lines.length) h = style.fontSize * 1.2;
  return { w: Math.max(1, Math.ceil(w)), h: Math.max(1, Math.ceil(h)) };
}
