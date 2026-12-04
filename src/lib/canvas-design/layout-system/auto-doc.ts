/**
 * Включение авто-раскладки: у фрейма — переключатель поля layout,
 * у нескольких объектов или у фигуры — новая рамка вокруг (как группа) с layout.
 * В той же транзакции сразу считается reflow, чтобы undo был одним шагом.
 */
import {
  LOCAL_ORIGIN,
  absBounds,
  absMatrix,
  apply,
  buildIndex,
  childrenOf,
  compareNodes,
  defaultNode,
  docToSnapshot,
  indexBetween,
  indicesBetween,
  insertNodes,
  invert,
  moveNode,
  unionBounds,
  updateNode,
  updateNodes,
  type NodeData,
  type NodeIndex,
} from "@/lib/canvas-ydoc";
import * as Y from "yjs";
import { defaultAutoLayout, readLayout, type LayoutSpec, type Sizing } from "./layout";
import { reflowAutoLayout } from "./reflow";
import { round2 } from "./mixed";

const TOGGLE_TYPES = new Set(["frame", "component", "instance"]);

function nextSiblingIndex(ix: NodeIndex, n: NodeData) {
  const sib = childrenOf(ix, n.parentId!);
  const i = sib.findIndex((s) => s.id === n.id);
  return sib[i + 1]?.index ?? null;
}

function finish(doc: Y.Doc) {
  const patches = reflowAutoLayout(docToSnapshot(doc).nodes);
  if (Object.keys(patches).length) updateNodes(doc, patches, LOCAL_ORIGIN);
}

export function toggleAutoLayout(doc: Y.Doc, ids: string[]): { selected: string[] } | { error: string } {
  const ix = buildIndex(docToSnapshot(doc).nodes);
  const list = ids
    .map((id) => ix.byId[id])
    .filter((n): n is NodeData => Boolean(n && n.type !== "page" && !n.locked));
  if (!list.length) return { error: "Нет объектов для авто-раскладки" };
  if (list.length === 1 && TOGGLE_TYPES.has(list[0].type)) {
    const n = list[0];
    doc.transact(() => {
      updateNode(doc, n.id, { layout: readLayout(n.layout) ? null : { ...defaultAutoLayout() } }, LOCAL_ORIGIN);
      finish(doc);
    }, LOCAL_ORIGIN);
    return { selected: [n.id] };
  }
  const parentId = list[0].parentId;
  if (!parentId || list.some((n) => n.parentId !== parentId)) return { error: "Авто-раскладка — у объектов одного родителя" };
  const same = [...list].sort(compareNodes);
  const pInv = invert(absMatrix(ix, parentId));
  const boxes = same.map((n) => {
    const b = absBounds(ix, n.id)!;
    const p1 = apply(pInv, { x: b.x, y: b.y });
    const p2 = apply(pInv, { x: b.x + b.w, y: b.y + b.h });
    return { x: Math.min(p1.x, p2.x), y: Math.min(p1.y, p2.y), w: Math.abs(p2.x - p1.x), h: Math.abs(p2.y - p1.y) };
  });
  const bb = unionBounds(boxes);
  if (!bb) return { error: "Не удалось посчитать рамку" };
  const top = same[same.length - 1];
  const fr = defaultNode("frame", {
    parentId,
    index: indexBetween(top.index, nextSiblingIndex(ix, top)),
    x: round2(bb.x),
    y: round2(bb.y),
    w: round2(Math.max(1, bb.w)),
    h: round2(Math.max(1, bb.h)),
    name: "Авто-раскладка",
    layout: { ...defaultAutoLayout() },
  });
  doc.transact(() => {
    insertNodes(doc, [fr], LOCAL_ORIGIN);
    const ix2 = buildIndex(docToSnapshot(doc).nodes);
    const keys = indicesBetween(null, null, same.length);
    same.forEach((n, i) => moveNode(doc, n.id, fr.id, keys[i], LOCAL_ORIGIN, ix2));
    finish(doc);
  }, LOCAL_ORIGIN);
  return { selected: [fr.id] };
}

export function patchLayout(current: unknown, patch: Partial<LayoutSpec> & { padding?: [number, number, number, number] }): LayoutSpec {
  const base = readLayout(current) ?? defaultAutoLayout();
  return {
    ...base,
    ...patch,
    align: { ...base.align, ...(patch.align ?? {}) },
    sizing: { ...base.sizing, ...(patch.sizing ?? {}) },
    padding: patch.padding ?? base.padding,
  };
}

export function patchChildSizing(current: unknown, patch: { h?: Sizing; v?: Sizing; absolute?: boolean }): Record<string, unknown> {
  const base = current && typeof current === "object" ? { ...(current as Record<string, unknown>) } : {};
  const sizing = base.sizing && typeof base.sizing === "object" ? { ...(base.sizing as Record<string, unknown>) } : { h: "fixed", v: "fixed" };
  if (patch.h) sizing.h = patch.h;
  if (patch.v) sizing.v = patch.v;
  const next: Record<string, unknown> = { ...base, sizing };
  if (patch.absolute !== undefined) next.absolute = patch.absolute;
  return next;
}
