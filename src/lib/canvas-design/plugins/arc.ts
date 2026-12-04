/**
 * Текст по дуге: каждая буква — узел text в группе.
 * Угол — раствор дуги в градусах. По часовой дуга сверху (арка), против часовой — снизу.
 * Центр буквы на окружности, поворот — касательная, базовая линия смотрит к центру у арки
 * и от центра у нижней дуги. Ширина глифа снаружи (в UI — measureText), иначе 0.56em.
 */
import {
  DEFAULT_TEXT_STYLE,
  ancestors,
  childrenOf,
  defaultNode,
  deleteNodes,
  indicesBetween,
  insertNodes,
  newId,
  normDeg,
  updateNodes,
  type NodeData,
  type NodeIndex,
} from "@/lib/canvas-ydoc";
import type * as Y from "yjs";
import { appendIndexes, commitInsert, commitLocal, freshIndex } from "./api";

export type ArcDirection = "cw" | "ccw";

export type ArcParams = {
  text: string;
  radius: number;
  angle: number;
  direction: ArcDirection;
  fontSize: number;
  fontFamily: string;
  fontWeight: number;
  color: string;
};

/** Доля em, если ширину глифа не измерили. */
export const ARC_EM = 0.56;
/** Как AUTO_LH в NodeView: кегль × 1.2 — высота рамки буквы. */
export const ARC_LINE = 1.2;

export type ArcGlyph = {
  ch: string;
  cx: number;
  cy: number;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
};

const rad = (deg: number) => (deg * Math.PI) / 180;

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function num(value: unknown, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function normalizeArcParams(partial: Partial<ArcParams> = {}): ArcParams {
  const text = (typeof partial.text === "string" ? partial.text : "Видеаль").replace(/\r\n/g, "\n").replace(/\n/g, " ");
  return {
    text,
    radius: clamp(num(partial.radius, 120), 8, 4000),
    angle: clamp(num(partial.angle, 180), 1, 360),
    direction: partial.direction === "ccw" ? "ccw" : "cw",
    fontSize: clamp(num(partial.fontSize, DEFAULT_TEXT_STYLE.fontSize), 1, 512),
    fontFamily: typeof partial.fontFamily === "string" && partial.fontFamily.trim() ? partial.fontFamily : DEFAULT_TEXT_STYLE.fontFamily,
    fontWeight: clamp(Math.round(num(partial.fontWeight, DEFAULT_TEXT_STYLE.fontWeight)), 1, 1000),
    color: typeof partial.color === "string" && partial.color.trim() ? partial.color : DEFAULT_TEXT_STYLE.color,
  };
}

export function arcChars(text: string): string[] {
  return Array.from(normalizeArcParams({ text }).text);
}

/** Ширины по порядку букв. Пустая и нечисловая — оценка 0.56em. */
export function resolveWidths(chars: string[], fontSize: number, measured?: number[]): number[] {
  return chars.map((_, i) => {
    const m = measured?.[i];
    if (typeof m === "number" && Number.isFinite(m) && m > 0) return m;
    return fontSize * ARC_EM;
  });
}

function corners(g: Pick<ArcGlyph, "x" | "y" | "w" | "h" | "rotation">): { x: number; y: number }[] {
  const cx = g.x + g.w / 2;
  const cy = g.y + g.h / 2;
  const c = Math.cos(rad(g.rotation));
  const s = Math.sin(rad(g.rotation));
  return [
    [0, 0],
    [g.w, 0],
    [g.w, g.h],
    [0, g.h],
  ].map(([px, py]) => {
    const dx = px - g.w / 2;
    const dy = py - g.h / 2;
    return { x: cx + dx * c - dy * s, y: cy + dx * s + dy * c };
  });
}

/**
 * Раскладка в координатах группы: левый верх рамки всех повёрнутых букв — (0, 0).
 * cw: середина дуги сверху. ccw: середина снизу. Буквы идут слева направо.
 */
export function layoutArc(partial: Partial<ArcParams>, measured?: number[]): { glyphs: ArcGlyph[]; w: number; h: number; circle: { x: number; y: number } } {
  const params = normalizeArcParams(partial);
  const chars = Array.from(params.text);
  if (!chars.length) return { glyphs: [], w: 0, h: 0, circle: { x: 0, y: 0 } };
  const widths = resolveWidths(chars, params.fontSize, measured);
  const total = widths.reduce((sum, w) => sum + w, 0);
  const h = params.fontSize * ARC_LINE;
  const mid = params.direction === "ccw" ? 90 : -90;
  const sweep = params.angle;
  let before = 0;
  const raw: ArcGlyph[] = chars.map((ch, i) => {
    const w = widths[i];
    const frac = (before + w / 2) / total;
    before += w;
    const theta = params.direction === "ccw" ? mid + sweep / 2 - sweep * frac : mid - sweep / 2 + sweep * frac;
    const cx = params.radius * Math.cos(rad(theta));
    const cy = params.radius * Math.sin(rad(theta));
    const rotation = params.direction === "ccw" ? theta - 90 : theta + 90;
    return { ch, cx, cy, x: cx - w / 2, y: cy - h / 2, w, h, rotation };
  });
  const pts = raw.flatMap((g) => corners(g));
  const minX = Math.min(...pts.map((p) => p.x));
  const minY = Math.min(...pts.map((p) => p.y));
  const maxX = Math.max(...pts.map((p) => p.x));
  const maxY = Math.max(...pts.map((p) => p.y));
  const glyphs = raw.map((g) => ({ ...g, x: g.x - minX, y: g.y - minY, cx: g.cx - minX, cy: g.cy - minY }));
  return { glyphs, w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY), circle: { x: -minX, y: -minY } };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function arcParamsFromNode(n: NodeData | undefined): ArcParams | null {
  if (!n || n.pluginKind !== "arc-text" || typeof n.arcText !== "string") return null;
  return normalizeArcParams({
    text: n.arcText,
    radius: num(n.arcRadius, 120),
    angle: num(n.arcAngle, 180),
    direction: n.arcDirection === "ccw" ? "ccw" : "cw",
    fontSize: num(n.arcFontSize, DEFAULT_TEXT_STYLE.fontSize),
    fontFamily: typeof n.arcFontFamily === "string" ? n.arcFontFamily : undefined,
    fontWeight: num(n.arcFontWeight, DEFAULT_TEXT_STYLE.fontWeight),
    color: typeof n.arcColor === "string" ? n.arcColor : undefined,
  });
}

/** Выделенная группа дуги или группа предка. */
export function selectedArcGroup(ix: NodeIndex, selected: string[]): NodeData | null {
  for (const id of selected) {
    for (const cid of [id, ...ancestors(ix, id)]) {
      const n = ix.byId[cid];
      if (n && arcParamsFromNode(n)) return n;
    }
  }
  return null;
}

export function arcSeedFromSelection(ix: NodeIndex, selected: string[]): { groupId: string | null; params: ArcParams } {
  const group = selectedArcGroup(ix, selected);
  const stored = arcParamsFromNode(group ?? undefined);
  if (group && stored) return { groupId: group.id, params: stored };
  for (const id of selected) {
    const n = ix.byId[id];
    if (!n || (n.type !== "text" && n.type !== "sticky") || n.pluginKind === "arc-text") continue;
    const st = { ...DEFAULT_TEXT_STYLE, ...(n.style ?? {}) };
    return {
      groupId: null,
      params: normalizeArcParams({
        text: n.text || "Текст",
        fontSize: st.fontSize,
        fontFamily: st.fontFamily,
        fontWeight: st.fontWeight,
        color: st.color,
      }),
    };
  }
  return { groupId: null, params: normalizeArcParams({ text: "Видеаль" }) };
}

export function arcNodes(
  partial: Partial<ArcParams>,
  measured: number[] | undefined,
  place: { groupId: string; parentId: string; origin: { x: number; y: number }; groupIndex: string; letterIds: string[]; letterIndexes: string[] },
): NodeData[] {
  const params = normalizeArcParams(partial);
  const lay = layoutArc(params, measured);
  const label = params.text.trim().slice(0, 24) || "Текст по дуге";
  const group = defaultNode("group", {
    id: place.groupId,
    parentId: place.parentId,
    index: place.groupIndex,
    name: label,
    x: round2(place.origin.x),
    y: round2(place.origin.y),
    w: round2(lay.w),
    h: round2(lay.h),
    pluginKind: "arc-text",
    arcText: params.text,
    arcRadius: params.radius,
    arcAngle: params.angle,
    arcDirection: params.direction,
    arcFontSize: params.fontSize,
    arcFontFamily: params.fontFamily,
    arcFontWeight: params.fontWeight,
    arcColor: params.color,
  });
  const letters = lay.glyphs.map((g, i) =>
    defaultNode("text", {
      id: place.letterIds[i] ?? newId(),
      parentId: place.groupId,
      index: place.letterIndexes[i] ?? "a0",
      name: g.ch === " " ? "Пробел" : g.ch,
      x: round2(g.x),
      y: round2(g.y),
      w: round2(g.w),
      h: round2(g.h),
      rotation: normDeg(round2(g.rotation)),
      text: g.ch,
      textAutoResize: "width",
      style: {
        ...DEFAULT_TEXT_STYLE,
        fontSize: params.fontSize,
        fontFamily: params.fontFamily,
        fontWeight: params.fontWeight,
        color: params.color,
        align: "left",
      },
    }),
  );
  return [group, ...letters];
}

/** Новая группа на странице. Пустой текст не вставляет ничего. */
export function insertArc(
  doc: Y.Doc,
  pageId: string,
  origin: { x: number; y: number },
  partial: Partial<ArcParams>,
  measured?: number[],
  stopUndo?: () => void,
): string | null {
  const params = normalizeArcParams(partial);
  if (!Array.from(params.text).length) return null;
  const lay = layoutArc(params, measured);
  const groupId = newId();
  const nodes = arcNodes(params, measured, {
    groupId,
    parentId: pageId,
    origin,
    groupIndex: appendIndexes(doc, pageId, 1)[0] ?? "a0",
    letterIds: lay.glyphs.map(() => newId()),
    letterIndexes: indicesBetween(null, null, lay.glyphs.length),
  });
  commitInsert(doc, nodes, stopUndo);
  return groupId;
}

/** Пересобрать буквы существующей группы. x/y группы не двигаются. Один шаг undo. */
export function updateArc(doc: Y.Doc, groupId: string, partial: Partial<ArcParams>, measured?: number[], stopUndo?: () => void): boolean {
  const ix = freshIndex(doc);
  const group = ix.byId[groupId];
  if (!group || !arcParamsFromNode(group)) return false;
  const params = normalizeArcParams(partial);
  const lay = layoutArc(params, measured);
  const oldIds = childrenOf(ix, groupId).map((n) => n.id);
  const letters = arcNodes(params, measured, {
    groupId,
    parentId: group.parentId ?? "",
    origin: { x: group.x, y: group.y },
    groupIndex: group.index,
    letterIds: lay.glyphs.map(() => newId()),
    letterIndexes: indicesBetween(null, null, lay.glyphs.length),
  }).slice(1);
  const label = params.text.trim().slice(0, 24) || "Текст по дуге";
  commitLocal(
    doc,
    () => {
      if (oldIds.length) deleteNodes(doc, oldIds);
      updateNodes(
        doc,
        {
          [groupId]: {
            name: label,
            w: round2(lay.w),
            h: round2(lay.h),
            arcText: params.text,
            arcRadius: params.radius,
            arcAngle: params.angle,
            arcDirection: params.direction,
            arcFontSize: params.fontSize,
            arcFontFamily: params.fontFamily,
            arcFontWeight: params.fontWeight,
            arcColor: params.color,
          },
        },
      );
      if (letters.length) insertNodes(doc, letters);
    },
    stopUndo,
  );
  return true;
}
