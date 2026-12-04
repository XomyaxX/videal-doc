import * as Y from "yjs";
import {
  DEFAULT_TEXT_STYLE,
  LOCAL_ORIGIN,
  nodesMap,
  type NodeData,
  type TextStyle,
} from "@/lib/canvas-ydoc";
import { normalizeLink, sanitizeFeatures } from "./details";
import { styleOf } from "./metrics";

const RANGE_KEYS = ["fontFamily", "fontWeight", "italic", "fontSize", "letterSpacing", "lineHeight", "lineHeightUnit", "textCase", "decoration", "features", "underlineStyle", "underlineThickness", "underlineOffset", "underlineSkipInk", "underlineColor", "link"] as const;

type Range = { start: number; end: number } | null | undefined;

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

function textHasAttrs(ytext: Y.Text): boolean {
  for (const op of ytext.toDelta() as { attributes?: Record<string, unknown> }[]) {
    if (op.attributes && Object.keys(op.attributes).length) return true;
  }
  return false;
}

function styleAt(node: NodeData, index: number): TextStyle {
  let st = styleOf(node.style);
  for (const run of node.runs ?? []) {
    if (run.start <= index && index < run.end) st = { ...st, ...run.style };
  }
  return st;
}

const MIXED_KEYS = ["fontFamily", "fontWeight", "italic", "fontSize", "letterSpacing", "lineHeight", "lineHeightUnit", "textCase", "decoration", "features", "underlineStyle", "underlineThickness", "underlineOffset", "underlineSkipInk", "underlineColor", "link"] as const;

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a && b && typeof a === "object" && typeof b === "object") return JSON.stringify(a) === JSON.stringify(b);
  return false;
}

/** Стиль для панели. Без каретки — весь текст. Смешанные ключи — в mixed. */
export function styleOverRange(node: NodeData, range: Range): { style: TextStyle; mixed: Set<string> } {
  const text = String(node.text ?? "");
  const len = text.length;
  if (!len) return { style: styleOf(node.style), mixed: new Set() };
  if (range && range.start === range.end) {
    const i = Math.min(len - 1, Math.max(0, range.start > 0 ? range.start - 1 : 0));
    return { style: styleAt(node, i), mixed: new Set() };
  }
  const a = range ? Math.max(0, Math.min(range.start, range.end)) : 0;
  const b = range ? Math.min(len, Math.max(range.start, range.end)) : len;
  if (b <= a) return { style: styleOf(node.style), mixed: new Set() };
  const first = styleAt(node, a);
  const mixed = new Set<string>();
  for (let i = a + 1; i < b; i++) {
    const st = styleAt(node, i);
    for (const key of MIXED_KEYS) {
      if (!sameValue(st[key], first[key])) mixed.add(key);
    }
  }
  return { style: first, mixed };
}

/**
 * Стиль текста одним шагом undo.
 * Частичный диапазон — только Y.Text.format (база не меняется).
 * Весь текст или нет каретки — базовый style; если уже есть runs, тот же диапазон форматируется в этой транзакции.
 * Свёрнутая каретка — только базовый style.
 * verticalAlign, align, color, капитель, список, абзац, обрезка, перенос, висячие знаки и оси остаются на узле и в runs не пишутся.
 */
export function applyTextStyle(doc: Y.Doc, id: string, patch: Partial<TextStyle>, range?: Range) {
  const m = nodesMap(doc).get(id);
  if (!(m instanceof Y.Map)) return;
  const clean: Partial<TextStyle> = { ...patch };
  if (typeof clean.link === "string") {
    const link = normalizeLink(clean.link);
    if (!clean.link.trim()) clean.link = "";
    else if (link) clean.link = link;
    else delete clean.link;
  }
  if (Object.prototype.hasOwnProperty.call(clean, "features")) {
    const features = sanitizeFeatures(clean.features);
    if (features) clean.features = features;
    else delete clean.features;
  }
  patch = clean;
  doc.transact(() => {
    const ytext = m.get("text");
    const len = ytext instanceof Y.Text ? ytext.length : 0;
    const rangePatch: Record<string, unknown> = {};
    for (const key of RANGE_KEYS) {
      if (Object.prototype.hasOwnProperty.call(patch, key) && patch[key] !== undefined) rangePatch[key] = patch[key];
    }
    const nodePatch: Partial<TextStyle> = {};
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined) continue;
      if (!(RANGE_KEYS as readonly string[]).includes(key)) (nodePatch as Record<string, unknown>)[key] = value;
    }
    let kind: "partial" | "all" | "base" = "base";
    let start = 0;
    let end = len;
    if (range && range.start !== range.end && len > 0) {
      start = Math.max(0, Math.min(range.start, range.end, len));
      end = Math.min(len, Math.max(range.start, range.end));
      kind = end - start >= len ? "all" : end > start ? "partial" : "base";
    }
    // Капитель — на весь слой. Иначе runs с регистром рисуются вместо неё.
    if (patch.smallCaps === true) {
      nodePatch.textCase = "none";
      if (kind === "partial") delete rangePatch.textCase;
    }
    const formatAll = kind === "all" || (kind === "base" && range == null);
    if (patch.smallCaps === true && kind === "partial" && ytext instanceof Y.Text && len > 0 && textHasAttrs(ytext)) {
      ytext.format(0, len, { textCase: "none" });
    } else if (kind === "partial" && ytext instanceof Y.Text && Object.keys(rangePatch).length) {
      ytext.format(start, end - start, rangePatch);
    } else if (formatAll && ytext instanceof Y.Text && len > 0 && textHasAttrs(ytext) && Object.keys(rangePatch).length) {
      ytext.format(0, len, rangePatch);
    }
    if (kind !== "partial" || Object.keys(nodePatch).length) {
      const cur = (m.get("style") as Partial<TextStyle> | undefined) ?? {};
      const next: TextStyle = { ...DEFAULT_TEXT_STYLE, ...cur, ...(kind === "partial" ? nodePatch : patch) };
      if (JSON.stringify(cur) !== JSON.stringify(next)) m.set("style", clone(next));
    }
  }, LOCAL_ORIGIN);
}


