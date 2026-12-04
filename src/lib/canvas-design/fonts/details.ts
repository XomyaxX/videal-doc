import { layoutText } from "@videal-doc/canvas-export-import";
import type { NodeData, TextRun, TextStyle } from "@/lib/canvas-ydoc";

export const OT_LIGATURES: [string, string][] = [
  ["liga", "Обычные лигатуры"],
  ["dlig", "Редкие лигатуры"],
  ["hlig", "Исторические лигатуры"],
  ["calt", "Контекстные замены"],
];

export const OT_FRACTIONS: [string, string][] = [
  ["frac", "Дроби"],
  ["afrc", "Вертикальные дроби"],
];

export const OT_POSITION: [string, string][] = [
  ["sups", "Надстрочные"],
  ["subs", "Подстрочные"],
  ["ordn", "Порядковые"],
];

const BASE_TAGS = new Set([...OT_LIGATURES, ...OT_FRACTIONS, ...OT_POSITION, ["lnum", ""], ["onum", ""], ["pnum", ""], ["tnum", ""], ["zero", ""]].map((pair) => pair[0]));

const UNDERLINE_STYLES = new Set(["solid", "double", "dotted", "dashed", "wavy"]);

export function isFeatureTag(tag: string): boolean {
  if (BASE_TAGS.has(tag)) return true;
  const ss = /^ss(\d\d)$/.exec(tag);
  if (ss) return Number(ss[1]) >= 1 && Number(ss[1]) <= 20;
  const cv = /^cv(\d\d)$/.exec(tag);
  if (cv) return Number(cv[1]) >= 1 && Number(cv[1]) <= 99;
  return false;
}

export function sanitizeFeatures(value: unknown): TextStyle["features"] | undefined {
  if (!value || typeof value !== "object") return undefined;
  const out: NonNullable<TextStyle["features"]> = {};
  for (const [tag, on] of Object.entries(value as Record<string, unknown>)) {
    if (!isFeatureTag(tag) || typeof on !== "boolean") continue;
    out[tag] = on;
  }
  return Object.keys(out).length ? out : undefined;
}

/** http(s) и mailto. Иначе null, чтобы в документ не попала произвольная схема. */
export function normalizeLink(raw: string): string | null {
  const s = raw.trim().slice(0, 2000);
  if (!s) return null;
  if (/^https?:\/\/\S+$/i.test(s)) return s;
  if (/^mailto:[^\s]+$/i.test(s)) return s;
  return null;
}

export function featureSettings(features: TextStyle["features"]): string {
  const clean = sanitizeFeatures(features);
  if (!clean) return "";
  return Object.entries(clean)
    .map(([tag, on]) => `'${tag}' ${on ? 1 : 0}`)
    .join(", ");
}

export function variationSettings(variation: TextStyle["variation"]): string {
  if (!variation) return "";
  return Object.entries(variation)
    .filter(([tag, n]) => /^[A-Za-z0-9]{4}$/.test(tag) && Number.isFinite(n))
    .map(([tag, n]) => `'${tag}' ${n}`)
    .join(", ");
}

const HANG_RE = /^[«„“”‘’"'‹›(]/u;

export function splitHanging(text: string): { hung: string; rest: string } | null {
  const m = HANG_RE.exec(text);
  if (!m) return null;
  return { hung: m[0], rest: text.slice(m[0].length) };
}

/** Надстрочные и подстрочные на холсте: пакет фич Canvas не применяет, поэтому кегль и сдвиг. */
export function shapePiece(text: string, style: TextStyle): { text: string; style: TextStyle; dy: number } {
  const fs = Math.max(1, style.fontSize || 1);
  if (style.features?.sups) return { text, style: { ...style, fontSize: Math.max(1, fs * 0.65) }, dy: -fs * 0.35 };
  if (style.features?.subs) return { text, style: { ...style, fontSize: Math.max(1, fs * 0.65) }, dy: fs * 0.2 };
  return { text, style, dy: 0 };
}

type Measure = (text: string, style: TextStyle) => number;

/** Ширина, при которой число строк не растёт, а длины ближе. pretty подтягивает короткое последнее слово. */
export function chooseWrapWidth(slice: NodeData, style: TextStyle, measure: Measure, full: number, mode: "balance" | "pretty"): number {
  const width = Math.max(8, full);
  const countAt = (w: number) => Math.max(1, layoutText(slice as never, style as never, measure, Math.max(8, w)).length);
  const fullCount = countAt(width);
  if (fullCount <= 1) return width;
  if (mode === "pretty") {
    const lines = layoutText(slice as never, style as never, measure, width);
    const last = lines[lines.length - 1]?.segs.map((seg) => seg.text).join("") ?? "";
    const trimmed = last.trim();
    if (!trimmed || /\s/.test(trimmed)) return width;
    const wordW = measure(trimmed, style) + trimmed.length * (style.letterSpacing || 0);
    const next = Math.max(8, width - wordW);
    if (countAt(next) <= fullCount + 1) return next;
    return width;
  }
  let lo = 8;
  let hi = width;
  for (let i = 0; i < 12 && hi - lo > 1; i++) {
    const mid = (lo + hi) / 2;
    if (countAt(mid) > fullCount) lo = mid;
    else hi = mid;
  }
  return hi;
}

export function customUnderline(style: TextStyle): boolean {
  if (style.decoration !== "underline") return false;
  return Boolean(
    (style.underlineStyle && style.underlineStyle !== "solid") ||
      style.underlineThickness ||
      style.underlineOffset ||
      style.underlineSkipInk != null ||
      style.underlineColor,
  );
}

export type UnderlineMark = { x: number; y: number; w: number; thickness: number; color: string; dash?: number[]; wavy?: boolean };

const DESCENDER = /[gjpqyQуУфФрРдДцЦщЩ,;]/u;

export function underlineMarks(text: string, style: TextStyle, measure: Measure): UnderlineMark[] {
  if (!customUnderline(style) || !text) return [];
  const fs = Math.max(1, style.fontSize || 1);
  const thick = style.underlineThickness && style.underlineThickness > 0 ? Math.min(50, style.underlineThickness) : Math.max(1, fs / 12);
  const y = fs * 0.92 + (style.underlineOffset || 0);
  const color = style.underlineColor && /^#[0-9a-fA-F]{6}$/.test(style.underlineColor) ? style.underlineColor : style.color;
  const kind = style.underlineStyle && UNDERLINE_STYLES.has(style.underlineStyle) ? style.underlineStyle : "solid";
  const dash = kind === "dotted" ? [thick, thick * 1.6] : kind === "dashed" ? [thick * 3, thick * 2] : undefined;
  const spans = inkSpans(text, style, measure, Boolean(style.underlineSkipInk));
  const out: UnderlineMark[] = [];
  for (const span of spans) {
    if (span.w <= 0) continue;
    if (kind === "double") {
      out.push({ x: span.x, y: y - thick, w: span.w, thickness: thick, color, dash });
      out.push({ x: span.x, y: y + thick, w: span.w, thickness: thick, color, dash });
    } else out.push({ x: span.x, y, w: span.w, thickness: thick, color, dash, wavy: kind === "wavy" });
  }
  return out;
}

function inkSpans(text: string, style: TextStyle, measure: Measure, skip: boolean): { x: number; w: number }[] {
  if (!skip) {
    const w = measure(text, style) + text.length * (style.letterSpacing || 0);
    return [{ x: 0, w }];
  }
  const spans: { x: number; w: number }[] = [];
  let x = 0;
  let runX = 0;
  let runW = 0;
  const flush = () => {
    if (runW > 0) spans.push({ x: runX, w: runW });
    runW = 0;
  };
  for (const ch of text) {
    const w = measure(ch, style) + (style.letterSpacing || 0);
    if (DESCENDER.test(ch)) flush();
    else {
      if (runW === 0) runX = x;
      runW += w;
    }
    x += w;
  }
  flush();
  return spans;
}

export function hasDetails(node: { style?: Partial<TextStyle> | null; runs?: { style: Partial<TextStyle> }[] | null }): boolean {
  return detailOn(node.style) || (node.runs ?? []).some((run) => detailOn(run.style));
}

function detailOn(style: Partial<TextStyle> | null | undefined): boolean {
  if (!style) return false;
  if (style.wrapMode && style.wrapMode !== "auto") return true;
  if (style.hangingQuotes || style.hangingLists || style.verticalTrim) return true;
  if (style.features && Object.keys(style.features).length) return true;
  if (style.variation && Object.keys(style.variation).length) return true;
  if (style.link) return true;
  if (style.underlineStyle && style.underlineStyle !== "solid") return true;
  if (style.underlineThickness || style.underlineOffset || style.underlineSkipInk != null || style.underlineColor) return true;
  return false;
}

function underlineOf(attrs: Record<string, unknown>): Partial<TextStyle> {
  const out: Partial<TextStyle> = {};
  if (typeof attrs.underlineStyle === "string" && UNDERLINE_STYLES.has(attrs.underlineStyle)) out.underlineStyle = attrs.underlineStyle as TextStyle["underlineStyle"];
  if (typeof attrs.underlineThickness === "number" && Number.isFinite(attrs.underlineThickness)) out.underlineThickness = Math.max(0, Math.min(50, attrs.underlineThickness));
  if (typeof attrs.underlineOffset === "number" && Number.isFinite(attrs.underlineOffset)) out.underlineOffset = Math.max(-50, Math.min(50, attrs.underlineOffset));
  if (typeof attrs.underlineSkipInk === "boolean") out.underlineSkipInk = attrs.underlineSkipInk;
  if (typeof attrs.underlineColor === "string" && /^#[0-9a-fA-F]{6}$/.test(attrs.underlineColor)) out.underlineColor = attrs.underlineColor.toUpperCase();
  return out;
}

function extrasOf(attrs: Record<string, unknown> | undefined): Partial<TextStyle> {
  if (!attrs) return {};
  const style: Partial<TextStyle> = underlineOf(attrs);
  if (typeof attrs.link === "string") {
    const link = normalizeLink(attrs.link);
    if (link) style.link = link;
  }
  const features = sanitizeFeatures(attrs.features);
  if (features) style.features = features;
  return style;
}

type DeltaOp = { insert?: unknown; attributes?: Record<string, unknown> };

/** deltaToRuns выкидывает неизвестные ключи и склеивает соседние куски. Вернуть ссылку, фичи и подчёркивание, разрезав склейку. */
export function mergeExtraAttrs(delta: DeltaOp[], runs: TextRun[]): TextRun[] {
  let pos = 0;
  const ops: { start: number; end: number; extra: Partial<TextStyle> }[] = [];
  const cuts = new Set<number>([0]);
  for (const op of delta) {
    const len = typeof op.insert === "string" ? op.insert.length : 1;
    ops.push({ start: pos, end: pos + len, extra: extrasOf(op.attributes) });
    cuts.add(pos);
    cuts.add(pos + len);
    pos += len;
  }
  for (const run of runs) {
    cuts.add(run.start);
    cuts.add(run.end);
  }
  const points = [...cuts].filter((n) => n >= 0 && n <= pos).sort((a, b) => a - b);
  const out: TextRun[] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i];
    const b = points[i + 1];
    if (b <= a) continue;
    const known = runs.find((run) => run.start <= a && a < run.end);
    const extra = ops.find((op) => op.start <= a && a < op.end)?.extra ?? {};
    const style = { ...(known?.style ?? {}), ...extra };
    if (!Object.keys(style).length) continue;
    const prev = out[out.length - 1];
    if (prev && prev.end === a && JSON.stringify(prev.style) === JSON.stringify(style)) prev.end = b;
    else out.push({ start: a, end: b, style });
  }
  return out;
}

function escapeAttr(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

export function textCssExtras(style: Partial<TextStyle> | null | undefined): string {
  const s = style ?? {};
  const parts: string[] = [];
  const feat = featureSettings(s.features);
  if (feat) parts.push(`font-feature-settings:${feat}`);
  const vari = variationSettings(s.variation);
  if (vari) parts.push(`font-variation-settings:${vari}`);
  if (s.decoration === "underline") {
    if (s.underlineStyle && s.underlineStyle !== "solid") parts.push(`text-decoration-style:${s.underlineStyle}`);
    if (s.underlineThickness) parts.push(`text-decoration-thickness:${s.underlineThickness}px`);
    if (s.underlineOffset) parts.push(`text-underline-offset:${s.underlineOffset}px`);
    if (s.underlineColor && /^#[0-9a-fA-F]{6}$/.test(s.underlineColor)) parts.push(`text-decoration-color:${s.underlineColor}`);
    if (s.underlineSkipInk === false) parts.push("text-decoration-skip-ink:none");
    else if (s.underlineSkipInk) parts.push("text-decoration-skip-ink:auto");
  }
  return parts.join(";");
}

function uniformLink(node: { style?: Partial<TextStyle> | null; runs?: { style: Partial<TextStyle> }[] | null }): string | null {
  const base = normalizeLink(node.style?.link ?? "") ?? "";
  for (const run of node.runs ?? []) {
    if (run.style.link == null) continue;
    const link = normalizeLink(run.style.link) ?? "";
    if (link !== base) return null;
  }
  return base || null;
}

function patchGroup(svg: string, id: string, map: (inner: string) => string): string {
  const token = `data-node-id="${id}"`;
  const at = svg.indexOf(token);
  if (at < 0) return svg;
  const open = svg.lastIndexOf("<g", at);
  if (open < 0) return svg;
  let i = open;
  let depth = 0;
  while (i < svg.length) {
    const nextG = svg.indexOf("<g", i);
    const nextClose = svg.indexOf("</g>", i);
    if (nextClose < 0) return svg;
    if (nextG >= 0 && nextG < nextClose) {
      depth += 1;
      i = nextG + 2;
      continue;
    }
    depth -= 1;
    i = nextClose + 4;
    if (depth === 0) return svg.slice(0, open) + map(svg.slice(open, i)) + svg.slice(i);
  }
  return svg;
}

/** Дописывает в SVG фичи, оси, детали подчёркивания и одну ссылку на весь слой. Документ не меняет. */
export function injectSvgTextExtras(svg: string, nodes: Record<string, unknown>): string {
  let out = svg;
  for (const node of Object.values(nodes)) {
    if (!node || typeof node !== "object") continue;
    const n = node as NodeData;
    if (n.type !== "text" || !n.id) continue;
    const css = textCssExtras(n.style);
    const link = uniformLink(n);
    if (!css && !link) continue;
    out = patchGroup(out, n.id, (inner) => {
      let next = inner;
      if (css) next = next.replace(/<text\b(?![^>]*\bstyle=)/, `<text style="${escapeAttr(css)}"`);
      if (link) next = next.replace(/^(<g\b[^>]*>)/, `$1<a href="${escapeAttr(link)}">`).replace(/<\/g>$/, "</a></g>");
      return next;
    });
  }
  return out;
}
