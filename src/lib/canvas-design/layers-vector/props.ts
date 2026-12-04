/**
 * Копирование свойств (без рамки и текста) и короткий CSS узла.
 */
import * as Y from "yjs";
import { LOCAL_ORIGIN, buildIndex, docToSnapshot, updateNodes, type NodeData, type Paint } from "@/lib/canvas-ydoc";

export const PROP_KEYS = ["opacity", "blendMode", "fills", "strokes", "effects", "cornerRadius"] as const;

export function propertiesOf(n: NodeData): Partial<NodeData> {
  const out: Partial<NodeData> = {};
  for (const k of PROP_KEYS) (out as Record<string, unknown>)[k] = n[k];
  return out;
}

export function encodeProperties(n: NodeData): string {
  return JSON.stringify({ vdProps: 1, props: propertiesOf(n) });
}

export function applyProperties(doc: Y.Doc, ids: string[], text: string): boolean {
  let data: { vdProps?: number; props?: Partial<NodeData> };
  try {
    data = JSON.parse(text) as { vdProps?: number; props?: Partial<NodeData> };
  } catch {
    return false;
  }
  if (data?.vdProps !== 1 || !data.props) return false;
  const ix = buildIndex(docToSnapshot(doc).nodes);
  const patches: Record<string, Partial<NodeData>> = {};
  for (const id of ids) {
    const n = ix.byId[id];
    if (!n || n.type === "page" || n.locked) continue;
    const patch: Partial<NodeData> = {};
    for (const k of PROP_KEYS) {
      if (k in data.props) (patch as Record<string, unknown>)[k] = data.props[k];
    }
    patches[id] = patch;
  }
  if (!Object.keys(patches).length) return false;
  updateNodes(doc, patches, LOCAL_ORIGIN);
  return true;
}

function solid(fills: Paint[] | undefined): string | null {
  const f = fills?.find((p) => p.visible !== false && p.type === "solid");
  return f && f.type === "solid" ? f.color : null;
}

/** Короткий CSS геометрии и краски. Несколько узлов склеивает вызывающий. */
export function nodeToCss(n: NodeData): string {
  const lines = [`width: ${Math.round(n.w)}px;`, `height: ${Math.round(n.h)}px;`];
  if (n.rotation) lines.push(`transform: rotate(${Math.round(n.rotation * 1000) / 1000}deg);`);
  if (n.opacity !== 1) lines.push(`opacity: ${n.opacity};`);
  const bg = solid(n.fills);
  if (bg) lines.push(`background: ${bg};`);
  const stroke = (n.strokes ?? []).find((s) => s.visible !== false && s.width > 0);
  if (stroke) lines.push(`border: ${stroke.width}px solid ${stroke.color};`);
  const rad = n.cornerRadius;
  if (rad?.some((v) => v > 0)) lines.push(`border-radius: ${rad.map((v) => `${v}px`).join(" ")};`);
  return lines.join("\n");
}
