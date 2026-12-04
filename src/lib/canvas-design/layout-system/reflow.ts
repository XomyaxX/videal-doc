/**
 * Пересчёт всех auto layout в снимке узлов: снизу вверх.
 * Если дети сдвинуты относительно порядка index, порядок берётся по центру главной оси
 * (перетаскивание внутри раскладки меняет index).
 * Повторный вызов на уже разложенном снимке ничего не пишет.
 */
import { ancestors, buildIndex, childrenOf, type NodeData } from "@/lib/canvas-ydoc";
import { layout, orderByPrimary, readLayout, type LayoutChild } from "./layout";

function childSpec(n: NodeData): Pick<LayoutChild, "sh" | "sv" | "absolute"> {
  const raw = n.layout;
  if (!raw || typeof raw !== "object") return {};
  const sizing = (raw as { sizing?: { h?: LayoutChild["sh"]; v?: LayoutChild["sv"] } }).sizing;
  return {
    sh: sizing?.h,
    sv: sizing?.v,
    absolute: Boolean((raw as { absolute?: boolean }).absolute),
  };
}

function toChild(n: NodeData): LayoutChild {
  return { id: n.id, x: n.x, y: n.y, w: n.w, h: n.h, visible: n.visible !== false, index: n.index, ...childSpec(n) };
}

function near(a: number, b: number) {
  return Math.abs(a - b) < 0.02;
}

export function reflowAutoLayout(nodes: Record<string, NodeData>): Record<string, Partial<NodeData>> {
  const work: Record<string, NodeData> = {};
  for (const [id, n] of Object.entries(nodes)) work[id] = { ...n, layout: n.layout };
  const patches: Record<string, Partial<NodeData>> = {};
  const put = (id: string, patch: Partial<NodeData>) => {
    const cur = work[id];
    const next: Partial<NodeData> = {};
    for (const [k, v] of Object.entries(patch) as [keyof NodeData, NodeData[keyof NodeData]][]) {
      if (cur[k] !== v) next[k] = v as never;
    }
    if (!Object.keys(next).length) return;
    work[id] = { ...cur, ...next };
    patches[id] = { ...(patches[id] ?? {}), ...next };
  };

  const depthOf = (id: string) => ancestors(buildIndex(work), id).length;
  const frames = Object.values(work)
    .filter((n) => n.type !== "page" && readLayout(n.layout))
    .map((n) => n.id)
    .sort((a, b) => depthOf(b) - depthOf(a));

  for (const id of frames) {
    const frame = work[id];
    const spec = readLayout(frame.layout);
    if (!spec) continue;
    const kids = childrenOf(buildIndex(work), id);
    const flow = kids.filter((n) => n.visible !== false && !childSpec(n).absolute);
    const byPos = orderByPrimary(flow.map(toChild), spec.mode);
    const byIndex = flow.map((n) => n.id);
    const reordered = byPos.some((cid, i) => cid !== byIndex[i]);
    if (reordered) {
      const keys = flow.map((n) => n.index);
      byPos.forEach((cid, i) => {
        if (work[cid].index !== keys[i]) put(cid, { index: keys[i] });
      });
    }
    const orderedIds = reordered ? byPos : byIndex;
    const abs = kids.filter((n) => !orderedIds.includes(n.id));
    const result = layout(frame, spec, [...orderedIds.map((cid) => work[cid]), ...abs].map((n) => toChild(work[n.id])));
    if (!near(frame.w, result.w) || !near(frame.h, result.h)) put(id, { w: result.w, h: result.h });
    for (const c of result.children) {
      const n = work[c.id];
      if (!n) continue;
      const patch: Partial<NodeData> = {};
      if (!near(n.x, c.x)) patch.x = c.x;
      if (!near(n.y, c.y)) patch.y = c.y;
      if (!near(n.w, c.w)) patch.w = c.w;
      if (!near(n.h, c.h)) patch.h = c.h;
      if (Object.keys(patch).length) put(c.id, patch);
    }
  }
  return patches;
}
