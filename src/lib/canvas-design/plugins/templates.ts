// Холст, дизайн, волна 5, п.52: плагин «Шаблоны» — вставка шаблона в текущую страницу одной транзакцией (один шаг undo).
// Куда: справа от выделения; без выделения — справа от содержимого страницы; на пустой странице — в (120, 120).
import type * as Y from "yjs";
import { absBounds, lastChildIndex, pageOf, childrenOf, type NodeIndex } from "@/lib/canvas-ydoc";
import { buildDesignNodes } from "@/lib/canvas-templates/design";
import type { CanvasTemplate } from "@/lib/canvas-templates/catalog";
import { commitInsert, freshIndex, insertAnchor } from "./api";

export const GAP = 120;

export function templateOrigin(ix: NodeIndex, selected: string[], pageId: string): { x: number; y: number } {
  const onPage = selected.filter((id) => pageOf(ix, id) === pageId);
  if (onPage.length) {
    const a = insertAnchor(ix, onPage, pageId);
    return { x: a.x + GAP - 24, y: a.y };
  }
  let top = Infinity;
  let right = -Infinity;
  for (const c of childrenOf(ix, pageId)) {
    const b = absBounds(ix, c.id);
    if (!b) continue;
    top = Math.min(top, b.y);
    right = Math.max(right, b.x + b.w);
  }
  if (!Number.isFinite(top)) return { x: GAP, y: GAP };
  return { x: Math.round(right + GAP), y: Math.round(top) };
}

/** Вставляет шаблон и возвращает id корневых слоёв (их и выделяем). */
export function insertTemplate(doc: Y.Doc, pageId: string, selected: string[], tpl: CanvasTemplate, stopUndo?: () => void): string[] {
  const ix = freshIndex(doc);
  if (!ix.byId[pageId] || ix.byId[pageId].type !== "page") return [];
  const o = templateOrigin(ix, selected, pageId);
  const { nodes, rootIds } = buildDesignNodes(tpl, { pageId, dx: o.x, dy: o.y, afterIndex: lastChildIndex(ix, pageId) });
  commitInsert(doc, nodes, stopUndo);
  return rootIds;
}
