/** Привязка комментария к узлу дизайна: подпись «Слайд 1 · Заголовок», мировая точка пина, узел под точкой. */
import { absMatrix, ancestors, apply, childrenOf, invert, type NodeIndex } from "@/lib/canvas-ydoc";
import { pointInNode } from "../[id]/design/geom";
import type { CanvasCommentDto } from "@/lib/canvas-comments";

export function describeNode(ix: NodeIndex | null, nodeId: string | null): string {
  if (!ix || !nodeId) return "";
  const n = ix.byId[nodeId];
  if (!n) return "объект удалён";
  const chain = ancestors(ix, nodeId).map((id) => ix.byId[id]).filter((a) => a && a.type !== "page");
  const top = chain.at(-1);
  return top && top.id !== n.id ? `${top.name} · ${n.name}` : n.name;
}

/** Мировая точка пина: anchor=node — от левого верхнего угла узла + (dx,dy) в его координатах; иначе x/y. */
export function pinPoint(ix: NodeIndex | null, c: Pick<CanvasCommentDto, "anchor" | "nodeId" | "dx" | "dy" | "x" | "y">) {
  if (ix && c.anchor === "node" && c.nodeId && ix.byId[c.nodeId]) {
    return apply(absMatrix(ix, c.nodeId), { x: c.dx ?? 0, y: c.dy ?? 0 });
  }
  return { x: c.x, y: c.y };
}

/** Самый глубокий видимый узел страницы под точкой (для привязки нового комментария). */
export function nodeAt(ix: NodeIndex, pageId: string, p: { x: number; y: number }): string | null {
  let cur = pageId;
  let hit: string | null = null;
  for (let depth = 0; depth < 32; depth++) {
    const kids = childrenOf(ix, cur).filter((c) => c.visible !== false);
    const k = [...kids].reverse().find((c) => pointInNode(ix, c.id, p));
    if (!k) break;
    hit = k.id;
    cur = k.id;
  }
  return hit;
}

/** Смещение точки p в координатах узла (для anchor=node). */
export function localOffset(ix: NodeIndex, nodeId: string, p: { x: number; y: number }) {
  const l = apply(invert(absMatrix(ix, nodeId)), p);
  return { dx: l.x, dy: l.y };
}
