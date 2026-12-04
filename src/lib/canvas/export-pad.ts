import { effectCachePad } from "@/lib/canvas-design/layout-system/effects";

type RawNode = { type?: unknown; parentId?: unknown; effects?: unknown };

/**
 * Поля SVG/PNG-экспорта под тень и размытие (QA P2-14): пакет считает рамку по узлам без эффектов,
 * и тень обрезалась (PNG 61×41 без тени). Берём наибольшие поля среди выгружаемых узлов и их детей.
 */
/** id выгружаемых узлов (корни цели + все потомки) — как exportTargets пакета. */
export function exportNodeIds(nodes: Record<string, RawNode>, t: { rootId?: string; nodeIds?: string[] }): Set<string> {
  const kids = new Map<string, string[]>();
  for (const [id, n] of Object.entries(nodes)) {
    const p = typeof n?.parentId === "string" ? n.parentId : "";
    if (!p) continue;
    const list = kids.get(p);
    if (list) list.push(id);
    else kids.set(p, [id]);
  }
  let roots: string[];
  if (t.nodeIds?.length) roots = t.nodeIds;
  else if (t.rootId && nodes[t.rootId]) roots = nodes[t.rootId].type === "page" ? kids.get(t.rootId) ?? [] : [t.rootId];
  else {
    const page = Object.entries(nodes).find(([, n]) => n?.type === "page");
    roots = page ? kids.get(page[0]) ?? [] : Object.keys(nodes).filter((id) => !nodes[id]?.parentId);
  }
  const stack = [...roots];
  const seen = new Set<string>();
  while (stack.length) {
    const id = stack.pop()!;
    if (seen.has(id) || !nodes[id]) continue;
    seen.add(id);
    stack.push(...(kids.get(id) ?? []));
  }
  return seen;
}

export function exportPadFor(nodes: Record<string, RawNode>, t: { rootId?: string; nodeIds?: string[] }): number {
  let pad = 0;
  for (const id of exportNodeIds(nodes, t)) pad = Math.max(pad, effectCachePad(nodes[id].effects));
  return pad;
}

/** QA P2-14: шрифты в SVG — только с выгружаемых узлов (раньше весь документ: Golos 43 КБ у пустого прямоугольника). */
export function exportSubset<T>(nodes: Record<string, T>, t: { rootId?: string; nodeIds?: string[] }): Record<string, T> {
  const out: Record<string, T> = {};
  for (const id of exportNodeIds(nodes as Record<string, RawNode>, t)) out[id] = nodes[id];
  return out;
}

/**
 * N1: запас под выносные элементы глифов (широкие шрифты вроде Unbounded выходят за рамку текста,
 * PDF-лист по рамке выделения резал последнюю букву; C-10: у Lobster в PNG — точки Ё, хвост Л). 0.35 кегля самого крупного текста, не больше 64 px.
 */
export function textGlyphPad(nodes: Record<string, unknown>, t: { rootId?: string; nodeIds?: string[] }): number {
  let pad = 0;
  for (const id of exportNodeIds(nodes as Record<string, RawNode>, t)) {
    const n = nodes[id] as { type?: unknown; style?: { fontSize?: unknown }; runs?: unknown } | undefined;
    if (!n || n.type !== "text") continue;
    let size = Number(n.style?.fontSize) || 16;
    if (Array.isArray(n.runs)) for (const r of n.runs as { style?: { fontSize?: unknown }; fontSize?: unknown }[]) size = Math.max(size, Number(r?.style?.fontSize ?? r?.fontSize) || 0);
    pad = Math.max(pad, Math.ceil(size * 0.35));
  }
  return Math.min(64, pad);
}

/** Поля экспорта выделения (PNG/SVG/PDF): под эффекты и под выносные глифы (N1, C-10). Страница/фрейм — только эффекты. */
export function selectionPad(nodes: Record<string, unknown>, t: { rootId?: string; nodeIds?: string[] }): number {
  const fx = exportPadFor(nodes as Record<string, RawNode>, t);
  return t.nodeIds?.length ? Math.max(fx, textGlyphPad(nodes, t)) : fx;
}
