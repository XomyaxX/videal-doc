/**
 * Команды меню, которые пишут документ: группа, порядок, видимость, замок.
 * Копирование и вставка остаются в DesignHost (буфер и абсолютные координаты).
 * Отражение, маска и булевы — отдельные функции потока, сюда не входят.
 */
import * as Y from "yjs";
import {
  LOCAL_ORIGIN,
  buildIndex,
  childrenOf,
  docToSnapshot,
  groupNodes,
  reorder,
  ungroupNode,
  updateNodes,
  type NodeData,
} from "@/lib/canvas-ydoc";
import { layerTopLevel } from "./layer-tree";

export type MenuCommand = "group" | "ungroup" | "front" | "back" | "forward" | "backward" | "hide" | "lock";

function rootsOf(doc: Y.Doc, ids: string[]): { roots: NodeData[] } | null {
  const ix = buildIndex(docToSnapshot(doc).nodes);
  const roots = layerTopLevel(ix, ids)
    .map((id) => ix.byId[id])
    .filter((n): n is NodeData => Boolean(n && n.type !== "page"));
  if (!roots.length) return null;
  return { roots };
}

/**
 * Одна команда — одна транзакция LOCAL_ORIGIN (один шаг undo).
 * Возвращает id, которые стоит выделить, либо null, если сделать нельзя.
 */
export function runMenuCommand(doc: Y.Doc, command: MenuCommand, ids: string[]): string[] | null {
  const got = rootsOf(doc, ids);
  if (!got) return null;
  const { roots } = got;
  if (command === "group") {
    if (roots.length < 2) return null;
    const parent = roots[0].parentId;
    if (roots.some((n) => n.parentId !== parent)) return null;
    const g = groupNodes(doc, roots.map((n) => n.id), LOCAL_ORIGIN);
    return g ? [g] : null;
  }
  if (command === "ungroup") {
    const groups = roots.filter((n) => n.type === "group");
    if (!groups.length) return null;
    const out: string[] = [];
    doc.transact(() => {
      for (const g of groups) out.push(...ungroupNode(doc, g.id, LOCAL_ORIGIN));
    }, LOCAL_ORIGIN);
    return out;
  }
  if (command === "front" || command === "back" || command === "forward" || command === "backward") {
    reorder(doc, roots.map((n) => n.id), command, LOCAL_ORIGIN);
    return roots.map((n) => n.id);
  }
  if (command === "hide") {
    const show = roots.every((n) => n.visible === false);
    const patches: Record<string, Partial<NodeData>> = {};
    for (const n of roots) patches[n.id] = { visible: show };
    updateNodes(doc, patches, LOCAL_ORIGIN);
    return roots.map((n) => n.id);
  }
  const unlock = roots.every((n) => n.locked);
  const patches: Record<string, Partial<NodeData>> = {};
  for (const n of roots) patches[n.id] = { locked: !unlock };
  updateNodes(doc, patches, LOCAL_ORIGIN);
  return roots.map((n) => n.id);
}

export function childOrder(doc: Y.Doc, parentId: string): string[] {
  const ix = buildIndex(docToSnapshot(doc).nodes);
  return childrenOf(ix, parentId).map((n) => n.id);
}

/** Ctrl+Alt+G: фрейм по той же рамке, что и группа. Один шаг undo. */
export function frameSelection(doc: Y.Doc, ids: string[]): string | null {
  const ix = buildIndex(docToSnapshot(doc).nodes);
  const roots = layerTopLevel(ix, ids)
    .map((id) => ix.byId[id])
    .filter((n): n is NodeData => Boolean(n && n.type !== "page"));
  if (!roots.length) return null;
  const parent = roots[0].parentId;
  if (!parent || roots.some((n) => n.parentId !== parent)) return null;
  let id: string | null = null;
  doc.transact(() => {
    const g = groupNodes(doc, roots.map((n) => n.id), LOCAL_ORIGIN);
    if (!g) return;
    updateNodes(
      doc,
      { [g]: { type: "frame", name: "Фрейм", fills: [{ type: "solid", color: "#FFFFFF" }], clipContent: true } },
      LOCAL_ORIGIN,
    );
    id = g;
  }, LOCAL_ORIGIN);
  return id;
}
