/**
 * Панель слоёв: поиск по имени и план перетаскивания (родитель + место в порядке).
 * Порядок детей — index по возрастанию (низ списка = верх холста, как в Figma).
 * «above» в списке = выше по z = больший index.
 */
import { ancestors, childrenOf, descendants, isContainer, type NodeIndex } from "@/lib/canvas-ydoc";

export type DropPos = "above" | "below" | "inside";

/** Корни перетаскивания: если в наборе есть предок, потомка не двигаем. */
export function layerTopLevel(ix: NodeIndex, ids: string[]): string[] {
  const s = new Set(ids);
  return ids.filter((id) => !ancestors(ix, id).some((a) => s.has(a)));
}

/**
 * Кого показать при поиске. null — фильтр выключен.
 * Совпадение по подписи (имя или тип): сам узел, предки (чтобы строка была видна) и потомки (ветку можно раскрыть).
 */
export function layerMatchSet(ix: NodeIndex, pageId: string, query: string): Set<string> | null {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  const shown = new Set<string>();
  const walk = (id: string) => {
    for (const c of childrenOf(ix, id)) {
      const label = (c.name || c.type).toLowerCase();
      if (label.includes(q)) {
        shown.add(c.id);
        for (const a of ancestors(ix, c.id)) {
          if (ix.byId[a] && ix.byId[a].type !== "page") shown.add(a);
        }
        for (const d of descendants(ix, c.id)) shown.add(d);
      }
      walk(c.id);
    }
  };
  walk(pageId);
  return shown;
}

export type LayerDropPlan = {
  parentId: string;
  ordered: string[];
  lo: string | null;
  hi: string | null;
};

/**
 * Куда положить слои. null — нельзя (нет цели, цикл, страница как объект).
 * lo/hi — границы fractional-index для indicesBetween (как раньше в DesignHost).
 */
export function planLayerDrop(ix: NodeIndex, dragIds: string[], targetId: string, pos: DropPos): LayerDropPlan | null {
  const target = ix.byId[targetId];
  if (!target) return null;
  const ids = layerTopLevel(ix, dragIds).filter(
    (id) => id !== targetId && ix.byId[id] && ix.byId[id].type !== "page" && !ancestors(ix, targetId).includes(id),
  );
  if (!ids.length) return null;
  let parentId: string;
  let lo: string | null;
  let hi: string | null;
  if (pos === "inside" || target.type === "page") {
    if (target.type !== "page" && !isContainer(target)) return null;
    parentId = targetId;
    lo = childrenOf(ix, targetId).filter((s) => !ids.includes(s.id)).slice(-1)[0]?.index ?? null;
    hi = null;
  } else {
    if (!target.parentId) return null;
    parentId = target.parentId;
    const sibs = childrenOf(ix, parentId).filter((s) => !ids.includes(s.id));
    const at = sibs.findIndex((s) => s.id === targetId);
    if (at < 0) return null;
    if (pos === "above") {
      lo = target.index;
      hi = sibs[at + 1]?.index ?? null;
    } else {
      lo = sibs[at - 1]?.index ?? null;
      hi = target.index;
    }
  }
  const ordered = [...ids].sort((a, b) => (ix.byId[a].index < ix.byId[b].index ? -1 : ix.byId[a].index > ix.byId[b].index ? 1 : 0));
  return { parentId, ordered, lo, hi };
}
