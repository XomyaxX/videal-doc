/**
 * Локальные стили и переменные в meta документа (undo уже следит за meta).
 * Привязка не сбрасывает ручную правку само: значения пишутся, когда меняется стиль, переменная или режим.
 */
import { DEFAULT_TEXT_STYLE, LOCAL_ORIGIN, docToSnapshot, metaMap, updateNodes, type NodeData, type Paint, type StrokePaint, type TextStyle } from "@/lib/canvas-ydoc";
import * as Y from "yjs";
import { supportsStroke } from "./mixed";
import { strokeWidthPatch } from "./stroke-sides";
import { textFillPatch } from "./text-paint";
import { textStylePayload } from "./text-style";

export type ColorStyle = { id: string; name: string; kind: "color"; paint: Paint };
export type TextStyleDef = { id: string; name: string; kind: "text"; style: Partial<TextStyle> };
export type EffectStyle = { id: string; name: string; kind: "effect"; effects: unknown[] };
export type DesignStyle = ColorStyle | TextStyleDef | EffectStyle;

export type DesignVariable = {
  id: string;
  name: string;
  kind: "color" | "number";
  light: string | number;
  dark: string | number;
};

export type DesignLibrary = {
  styles: DesignStyle[];
  variables: DesignVariable[];
  mode: "light" | "dark";
};

export type NodeBindings = { colorStyleId?: string; textStyleId?: string; effectStyleId?: string; variables?: Record<string, string> };

export function readLibrary(meta: Record<string, unknown> | null | undefined): DesignLibrary {
  const styles = Array.isArray(meta?.designStyles) ? (meta!.designStyles as DesignStyle[]) : [];
  const variables = Array.isArray(meta?.designVariables) ? (meta!.designVariables as DesignVariable[]) : [];
  const mode = meta?.designMode === "dark" ? "dark" : "light";
  return { styles, variables, mode };
}

export function libraryFromDoc(doc: Y.Doc): DesignLibrary {
  return readLibrary(metaMap(doc).toJSON() as Record<string, unknown>);
}

function bindings(n: NodeData): NodeBindings {
  const raw = n as NodeData & NodeBindings;
  return {
    colorStyleId: typeof raw.colorStyleId === "string" ? raw.colorStyleId : undefined,
    textStyleId: typeof raw.textStyleId === "string" ? raw.textStyleId : undefined,
    effectStyleId: typeof raw.effectStyleId === "string" ? raw.effectStyleId : undefined,
    variables: raw.variables && typeof raw.variables === "object" ? raw.variables : undefined,
  };
}

export function applyColorPaint(n: NodeData, paint: Paint): Partial<NodeData> {
  if ((n.type === "text" || n.type === "sticky") && paint.type === "solid") {
    const style = { ...(n.style ?? {}), color: paint.color } as TextStyle;
    if (n.type !== "text" || !n.fills?.length) return { style };
    const fills = n.fills.map((p) => ({ ...p }));
    const i = fills.findIndex((p) => p.type === "solid");
    if (i >= 0 && fills[i].type === "solid") fills[i] = { ...fills[i], color: paint.color };
    else fills.unshift(paint);
    return textFillPatch({ ...n, style }, fills);
  }
  const fills = [...(n.fills ?? [])];
  const i = fills.findIndex((f) => f.type === "solid");
  if (i >= 0) fills[i] = paint;
  else fills.unshift(paint);
  return { fills };
}

function valueOf(v: DesignVariable, mode: "light" | "dark") {
  return mode === "dark" ? v.dark : v.light;
}

/** Подставляет стили и переменные. Узлы без привязок не входят в патч. */
export function applyBindings(nodes: Record<string, NodeData>, lib: DesignLibrary): Record<string, Partial<NodeData>> {
  const byId = new Map(lib.styles.map((s) => [s.id, s]));
  const varById = new Map(lib.variables.map((v) => [v.id, v]));
  const patches: Record<string, Partial<NodeData>> = {};
  for (const n of Object.values(nodes)) {
    if (n.type === "page") continue;
    const b = bindings(n);
    let patch: Partial<NodeData> = {};
    const color = b.colorStyleId ? byId.get(b.colorStyleId) : undefined;
    if (color && color.kind === "color") patch = { ...patch, ...applyColorPaint({ ...n, ...patch }, color.paint) };
    const text = b.textStyleId ? byId.get(b.textStyleId) : undefined;
    if (text && text.kind === "text") {
      patch = { ...patch, style: { ...DEFAULT_TEXT_STYLE, ...(n.style ?? {}), ...(patch.style ?? {}), ...textStylePayload(text.style) } };
    }
    const effect = b.effectStyleId ? byId.get(b.effectStyleId) : undefined;
    if (effect && effect.kind === "effect") patch = { ...patch, effects: effect.effects };
    const fillVar = b.variables?.fill ? varById.get(b.variables.fill) : undefined;
    if (fillVar && fillVar.kind === "color" && typeof valueOf(fillVar, lib.mode) === "string") {
      patch = { ...patch, ...applyColorPaint({ ...n, ...patch }, { type: "solid", color: String(valueOf(fillVar, lib.mode)) }) };
    }
    const textVar = b.variables?.textColor ? varById.get(b.variables.textColor) : undefined;
    if (textVar && textVar.kind === "color" && typeof valueOf(textVar, lib.mode) === "string") {
      patch = { ...patch, style: { ...(n.style ?? {}), ...(patch.style ?? {}), color: String(valueOf(textVar, lib.mode)) } as TextStyle };
    }
    const opVar = b.variables?.opacity ? varById.get(b.variables.opacity) : undefined;
    if (opVar && opVar.kind === "number") {
      const num = Number(valueOf(opVar, lib.mode));
      if (Number.isFinite(num)) patch = { ...patch, opacity: Math.max(0, Math.min(1, num)) };
    }
    const strokeColorVar = b.variables?.stroke ? varById.get(b.variables.stroke) : undefined;
    const strokeWidthVar = b.variables?.strokeWidth ? varById.get(b.variables.strokeWidth) : undefined;
    const strokeColor = strokeColorVar && strokeColorVar.kind === "color" && typeof valueOf(strokeColorVar, lib.mode) === "string" ? String(valueOf(strokeColorVar, lib.mode)) : null;
    const strokeWidth = strokeWidthVar && strokeWidthVar.kind === "number" ? Number(valueOf(strokeWidthVar, lib.mode)) : NaN;
    if (supportsStroke(n) && (strokeColor || Number.isFinite(strokeWidth))) {
      const align: StrokePaint["align"] = n.type === "line" || n.type === "arrow" || n.type === "text" ? "center" : "inside";
      let strokes = (n.strokes ?? []).map((s) => ({ ...s }));
      if (!strokes.length) strokes = [{ color: strokeColor ?? "#111111", width: 1, align }];
      if (strokeColor) strokes[0] = { ...strokes[0], color: strokeColor };
      if (Number.isFinite(strokeWidth)) strokes[0] = strokeWidthPatch(strokes[0], strokeWidth);
      patch = { ...patch, strokes };
    }
    if (Object.keys(patch).length) patches[n.id] = patch;
  }
  return patches;
}

export function writeLibrary(doc: Y.Doc, lib: DesignLibrary) {
  const patches = applyBindings(docToSnapshot(doc).nodes, lib);
  doc.transact(() => {
    const meta = metaMap(doc);
    meta.set("designStyles", JSON.parse(JSON.stringify(lib.styles)));
    meta.set("designVariables", JSON.parse(JSON.stringify(lib.variables)));
    meta.set("designMode", lib.mode);
    if (Object.keys(patches).length) updateNodes(doc, patches, LOCAL_ORIGIN);
  }, LOCAL_ORIGIN);
}

export function newStyleId() {
  return `st-${Math.random().toString(36).slice(2, 10)}`;
}

export function primarySolid(n: NodeData): string {
  if (n.type === "text" || n.type === "sticky") return n.style?.color || "#111111";
  const solid = (n.fills ?? []).find((f) => f.type === "solid");
  return solid && solid.type === "solid" ? solid.color : "#D9D9D9";
}

export function styleById(lib: DesignLibrary, id: string | undefined) {
  return id ? lib.styles.find((s) => s.id === id) : undefined;
}

/** Список стилей цвета у иконки заливки и привязанный стиль, если он ещё в библиотеке. */
export function fillStyleMenu(styles: DesignStyle[], colorStyleId: string | undefined) {
  const list = styles.filter((s): s is ColorStyle => s.kind === "color");
  const linked = colorStyleId ? (list.find((s) => s.id === colorStyleId) ?? null) : null;
  return { list, linked };
}

export function bindPatch(n: NodeData, patch: NodeBindings): Partial<NodeData> {
  const cur = bindings(n);
  return { ...cur, ...patch, variables: patch.variables ?? cur.variables } as Partial<NodeData>;
}
