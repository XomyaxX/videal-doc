/**
 * Общий API плагинов Холста.
 * Любая правка документа — функции canvas-ydoc внутри одной транзакции LOCAL_ORIGIN,
 * чтобы получился один шаг undo и правка ушла второму участнику через Yjs.
 */
import type * as Y from "yjs";
import {
  LOCAL_ORIGIN,
  absBounds,
  buildIndex,
  docToSnapshot,
  indicesBetween,
  insertNodes,
  lastChildIndex,
  pageOf,
  updateNodes,
  type NodeData,
  type NodeIndex,
} from "@/lib/canvas-ydoc";

export type PluginContext = {
  doc: Y.Doc;
  ix: NodeIndex;
  selected: string[];
  pageId: string;
  canvasId: string;
  setSelected: (ids: string[]) => void;
  say: (text: string) => void;
  /** Сбросить склейку UndoManager (captureTimeout 400 мс), до и после шага плагина. */
  stopUndo?: () => void;
};

/** Одна локальная транзакция = один шаг undo. Вложенные insert/update сливаются в неё. */
export function commitLocal(doc: Y.Doc, fn: () => void, stopUndo?: () => void) {
  stopUndo?.();
  doc.transact(fn, LOCAL_ORIGIN);
  stopUndo?.();
}

export function commitInsert(doc: Y.Doc, nodes: NodeData[], stopUndo?: () => void) {
  commitLocal(doc, () => insertNodes(doc, nodes, LOCAL_ORIGIN), stopUndo);
}

export function commitUpdate(doc: Y.Doc, patches: Record<string, Partial<NodeData>>, stopUndo?: () => void) {
  commitLocal(doc, () => updateNodes(doc, patches, LOCAL_ORIGIN), stopUndo);
}

/** Куда класть новый объект: справа от выделения на текущей странице, иначе у левого верхнего поля. */
export function insertAnchor(ix: NodeIndex, ids: string[], pageId: string): { x: number; y: number } {
  let top = Infinity;
  let right = -Infinity;
  for (const id of ids) {
    if (pageOf(ix, id) !== pageId) continue;
    const b = absBounds(ix, id);
    if (!b) continue;
    top = Math.min(top, b.y);
    right = Math.max(right, b.x + b.w);
  }
  if (!Number.isFinite(top) || !Number.isFinite(right)) return { x: 120, y: 120 };
  return { x: Math.round(right + 24), y: Math.round(top) };
}

export function freshIndex(doc: Y.Doc): NodeIndex {
  return buildIndex(docToSnapshot(doc).nodes);
}

/** Следующие индексы детей родителя (поверх существующих). */
export function appendIndexes(doc: Y.Doc, parentId: string, count: number): string[] {
  const ix = freshIndex(doc);
  return indicesBetween(lastChildIndex(ix, parentId), null, count);
}
