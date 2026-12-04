/** Дублирование выделения: Alt+перетаскивание (волна 2, на месте) и Ctrl+D (со сдвигом). */
import { childrenOf, cloneSubtrees, indexBetween, type NodeData, type NodeIndex } from "@/lib/canvas-ydoc";

/** Копии корней выделения: каждая — сразу над своим оригиналом по z, в том же родителе, со сдвигом dx/dy. */
export function duplicateInPlace(ix: NodeIndex, rootIds: string[], offset: { dx: number; dy: number } = { dx: 0, dy: 0 }) {
  const nodes: NodeData[] = [];
  const newRoots: string[] = [];
  for (const r of rootIds) {
    const n = ix.byId[r];
    if (!n?.parentId) continue;
    const { nodes: copies, rootIds: ids } = cloneSubtrees(ix, [r], offset);
    const root = copies.find((c) => c.id === ids[0]);
    if (!root) continue;
    const sibs = childrenOf(ix, n.parentId);
    const next = sibs[sibs.findIndex((s) => s.id === r) + 1];
    root.index = indexBetween(n.index, next?.index ?? null);
    nodes.push(...copies);
    newRoots.push(...ids);
  }
  return { nodes, rootIds: newRoots };
}
