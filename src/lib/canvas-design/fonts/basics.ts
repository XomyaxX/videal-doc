import { layoutText, type RawDoc } from "@videal-doc/canvas-export-import";
import type { NodeData, TextRun, TextStyle } from "@/lib/canvas-ydoc";
import { chooseWrapWidth, shapePiece, splitHanging } from "./details";
import { expandNodeMetrics, expandRawMetrics, measureStyleWidth, styleOf } from "./metrics";

export type DrawPiece = {
  x: number;
  y: number;
  text: string;
  style: TextStyle;
  decoration: "none" | "underline" | "line-through";
  /** Сдвиг надстрочных и подстрочных относительно верха строки. */
  dy?: number;
};

export type BlockLayout = { pieces: DrawPiece[]; width: number; height: number };

type Para = { text: string; start: number; end: number };

export function paragraphsOf(text: string): Para[] {
  const out: Para[] = [];
  let i = 0;
  while (i <= text.length) {
    let j = i;
    while (j < text.length && text[j] !== "\n" && text[j] !== "\r") j++;
    out.push({ text: text.slice(i, j), start: i, end: j });
    if (j >= text.length) break;
    i = text[j] === "\r" && text[j + 1] === "\n" ? j + 2 : j + 1;
  }
  if (!out.length) out.push({ text: "", start: 0, end: 0 });
  return out;
}

export function applyCase(text: string, mode: TextStyle["textCase"]): string {
  if (mode === "upper") return text.toLocaleUpperCase("ru");
  if (mode === "lower") return text.toLocaleLowerCase("ru");
  if (mode === "title") return text.replace(/(^|[\s\-«"(])(\p{L})/gu, (_, a: string, b: string) => a + b.toLocaleUpperCase("ru"));
  return text;
}

/** Капитель: прописные как есть, строчные — уменьшенные прописные. Исходная строка не нужна вызывающему. */
export function smallCapsParts(text: string, style: TextStyle): { text: string; style: TextStyle }[] {
  const parts: { text: string; style: TextStyle }[] = [];
  let buf = "";
  let lower = false;
  const small: TextStyle = { ...style, fontSize: Math.max(1, style.fontSize * 0.75) };
  const flush = (isLower: boolean) => {
    if (!buf) return;
    parts.push({ text: buf, style: isLower ? small : style });
    buf = "";
  };
  for (const ch of text) {
    const isLower = ch.toLocaleLowerCase("ru") === ch && ch.toLocaleUpperCase("ru") !== ch;
    if (buf && isLower !== lower) flush(lower);
    lower = isLower;
    buf += isLower ? ch.toLocaleUpperCase("ru") : ch;
  }
  flush(lower);
  return parts.length ? parts : [{ text: "", style }];
}

export function hasBasics(node: { style?: Partial<TextStyle> | null; runs?: { style: Partial<TextStyle> }[] | null }): boolean {
  const s = node.style ?? {};
  if (s.textCase && s.textCase !== "none") return true;
  if (s.smallCaps) return true;
  if (s.decoration && s.decoration !== "none") return true;
  if (s.listType && s.listType !== "none") return true;
  if ((s.listSpacing ?? 0) !== 0) return true;
  if ((s.paragraphSpacing ?? 0) !== 0) return true;
  if ((s.paragraphIndent ?? 0) !== 0) return true;
  if (s.truncate) return true;
  return (node.runs ?? []).some((r) => {
    const st = r.style;
    return (st.textCase && st.textCase !== "none") || st.smallCaps || (st.decoration && st.decoration !== "none");
  });
}

function sliceNode(node: NodeData, start: number, end: number): NodeData {
  const text = String(node.text ?? "").slice(start, end);
  const runs: TextRun[] = [];
  for (const run of node.runs ?? []) {
    const a = Math.max(run.start, start);
    const b = Math.min(run.end, end);
    if (b > a) runs.push({ start: a - start, end: b - start, style: run.style });
  }
  return { ...node, text, runs };
}

function segWidth(text: string, style: TextStyle, measure: (text: string, style: TextStyle) => number) {
  return measure(text, style) + text.length * (style.letterSpacing || 0);
}

function decorationOf(style: TextStyle): DrawPiece["decoration"] {
  return style.decoration === "underline" || style.decoration === "line-through" ? style.decoration : "none";
}

function markerOf(list: TextStyle["listType"], index: number) {
  if (list === "bullet") return "• ";
  if (list === "numbered") return `${index + 1}. `;
  return "";
}

/** Раскладка для холста. Строка документа не меняется: регистр, список и многоточие только в кусках отрисовки. */
export function blockLayout(node: NodeData, measure: (text: string, style: TextStyle) => number = measureStyleWidth): BlockLayout {
  const expanded = expandNodeMetrics(node);
  const base = styleOf(expanded.style);
  const text = String(expanded.text ?? "");
  const paras = paragraphsOf(text);
  const mode = expanded.textAutoResize ?? "width";
  const indent = Math.max(0, base.paragraphIndent || 0);
  const boxW = Math.max(1, expanded.w || 1);
  const lines: { pieces: DrawPiece[]; lh: number; fs: number; y: number }[] = [];
  let y = 0;
  paras.forEach((para, pi) => {
    const marker = markerOf(base.listType, pi);
    const markerW = marker ? segWidth(marker, base, measure) : 0;
    const hangList = Boolean(base.hangingLists) && Boolean(marker);
    let inner = mode === "width" ? undefined : Math.max(8, boxW - indent - (hangList ? 0 : markerW));
    const slice = sliceNode(expanded, para.start, para.end);
    if (inner && (base.wrapMode === "balance" || base.wrapMode === "pretty")) inner = chooseWrapWidth(slice, base, measure, inner, base.wrapMode);
    const laid = layoutText(slice as never, base as never, mode === "width" ? undefined : measure, inner);
    const rows = laid.length ? laid : [{ segs: [], lh: Math.max(1, base.fontSize * 1.2), fs: base.fontSize }];
    rows.forEach((line, li) => {
      const visual: { text: string; style: TextStyle; dy: number; hung?: boolean }[] = [];
      for (const seg of line.segs) {
        const st = seg.style as TextStyle;
        const useSmall = Boolean(st.smallCaps) && st.textCase !== "upper" && st.textCase !== "lower" && st.textCase !== "title";
        const parts = useSmall ? smallCapsParts(seg.text, st) : seg.text ? [{ text: seg.text, style: st }] : [];
        for (const part of parts) {
          const shaped = shapePiece(part.text, part.style);
          if (shaped.text) visual.push(shaped);
        }
      }
      if (base.hangingQuotes) {
        const at = visual.findIndex((p) => p.text);
        if (at >= 0) {
          const hang = splitHanging(visual[at].text);
          if (hang) {
            const hung = { ...visual[at], text: hang.hung, hung: true };
            visual.splice(at, 1, hung, { ...visual[at], text: hang.rest });
          }
        }
      }
      const body = visual.filter((p) => p.text && !p.hung);
      const widths = body.map((p) => segWidth(p.text, p.style, measure));
      const lineW = widths.reduce((a, b) => a + b, 0) + (hangList ? 0 : markerW);
      const contentW = mode === "width" ? lineW : Math.max(0, boxW - indent);
      let x = indent;
      if (mode !== "width" && base.align === "center") x = indent + Math.max(0, contentW - lineW) / 2;
      if (mode !== "width" && base.align === "right") x = indent + Math.max(0, contentW - lineW);
      const gapN = body.length + (li === 0 && marker && !hangList ? 1 : 0);
      const gap = mode !== "width" && base.align === "justify" && gapN > 1 ? Math.max(0, contentW - lineW) / (gapN - 1) : 0;
      const pieces: DrawPiece[] = [];
      if (li === 0 && marker) {
        const mx = hangList ? x - markerW : x;
        pieces.push({ x: mx, y, text: marker, style: base, decoration: decorationOf(base), dy: 0 });
        if (!hangList) x += markerW + gap;
      }
      const hung = visual.find((p) => p.hung && p.text);
      if (hung) pieces.push({ x: x - segWidth(hung.text, hung.style, measure), y, text: hung.text, style: hung.style, decoration: decorationOf(hung.style), dy: hung.dy });
      body.forEach((p, i) => {
        pieces.push({ x, y, text: p.text, style: p.style, decoration: decorationOf(p.style), dy: p.dy });
        x += widths[i] + gap;
      });
      const lh = line.lh || base.fontSize * 1.2;
      lines.push({ pieces, lh, fs: line.fs || base.fontSize, y });
      y += lh;
    });
    if (pi < paras.length - 1) y += Math.max(0, base.paragraphSpacing || 0) + (base.listType && base.listType !== "none" ? Math.max(0, base.listSpacing || 0) : 0);
  });

  let kept = lines;
  if (base.truncate) {
    const limit = base.maxLines && base.maxLines > 0 ? Math.floor(base.maxLines) : 1;
    if (lines.length > limit) {
      kept = lines.slice(0, limit);
      const last = kept[kept.length - 1];
      const tail = last.pieces[last.pieces.length - 1];
      const st = tail?.style ?? base;
      const dot = "…";
      const x = tail ? tail.x + segWidth(tail.text, tail.style, measure) : indent;
      last.pieces.push({ x, y: last.y, text: dot, style: st, decoration: "none" });
    }
  }
  const pieces = kept.flatMap((line) => line.pieces);
  let height = kept.length ? kept[kept.length - 1].y + kept[kept.length - 1].lh : base.fontSize * 1.2;
  if (base.verticalTrim && kept.length) {
    const first = kept[0];
    const last = kept[kept.length - 1];
    height -= Math.max(0, (first.lh - first.fs) / 2) + Math.max(0, (last.lh - last.fs) / 2);
  }
  let width = indent;
  for (const p of pieces) width = Math.max(width, p.x + segWidth(p.text, p.style, measure));
  return { pieces, width: Math.max(1, width), height: Math.max(1, height) };
}

function shiftRuns(runs: TextRun[] | undefined, inserts: { at: number; len: number }[]): TextRun[] {
  return (runs ?? []).map((run) => {
    const shift = (index: number) => inserts.reduce((acc, ins) => (ins.at <= index ? acc + ins.len : acc), index);
    return { ...run, start: shift(run.start), end: shift(run.end) };
  });
}

/** Копия для SVG/PDF: маркеры списка, многоточие по числу абзацев и капитель, которую пакет сам не рисует. Документ не меняется. */
export function bakeBasics(node: NodeData): NodeData {
  const base = styleOf(node.style);
  const needsList = base.listType === "bullet" || base.listType === "numbered";
  const needsSmall = Boolean(base.smallCaps) || (node.runs ?? []).some((r) => r.style.smallCaps);
  if (!base.truncate && !needsList && !needsSmall) return node;

  let text = String(node.text ?? "");
  let runs = node.runs ? node.runs.map((r) => ({ ...r, style: { ...r.style } })) : undefined;
  let style: TextStyle = { ...base };

  if (style.truncate) {
    const limit = style.maxLines && style.maxLines > 0 ? Math.floor(style.maxLines) : 1;
    const paras = paragraphsOf(text);
    if (paras.length > limit) {
      const end = paras[limit - 1].end;
      text = text.slice(0, end) + "…";
      runs = (runs ?? []).flatMap((r) => (r.start >= end ? [] : [{ ...r, end: Math.min(r.end, end) }]));
    }
  }

  if (style.listType === "bullet" || style.listType === "numbered") {
    const paras = paragraphsOf(text);
    const inserts: { at: number; len: number }[] = [];
    let built = "";
    paras.forEach((para, i) => {
      const marker = markerOf(style.listType, i);
      inserts.push({ at: para.start, len: marker.length });
      built += marker + para.text;
      if (i < paras.length - 1) built += "\n";
    });
    runs = shiftRuns(runs, inserts);
    text = built;
  }

  if (needsSmall) {
    if (base.smallCaps) {
      style = { ...style, smallCaps: false, textCase: "upper", fontSize: Math.max(1, style.fontSize * 0.75) };
    }
    runs = (runs ?? []).map((r) => {
      const on = r.style.smallCaps === true || (base.smallCaps && r.style.smallCaps !== false);
      if (!on) return r;
      const fs = r.style.fontSize ?? base.fontSize;
      return { ...r, style: { ...r.style, smallCaps: false, textCase: "upper", fontSize: Math.max(1, fs * 0.75) } };
    });
  }

  return { ...node, text, style, runs };
}

export function prepareExportDoc(doc: RawDoc): RawDoc {
  const expanded = expandRawMetrics(doc);
  if (!expanded || typeof expanded !== "object" || !("nodes" in expanded) || !expanded.nodes) return expanded;
  const nodes: Record<string, unknown> = {};
  for (const [id, node] of Object.entries(expanded.nodes as Record<string, unknown>)) {
    nodes[id] = node && typeof node === "object" ? bakeBasics(node as NodeData) : node;
  }
  return { ...expanded, nodes };
}
