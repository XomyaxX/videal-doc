/**
 * Срез — область экспорта.
 * В список настроек он попадает как обычный узел. Картинка — содержимое прямоугольника,
 * без синей рамки самого среза. Поле slice по-прежнему необязательное.
 */
import { absBounds, ancestors, buildIndex, defaultNode, pageOf, type NodeData, type NodeIndex, type NodeType, NODE_TYPES } from "@/lib/canvas-ydoc";

export type Box = { x: number; y: number; w: number; h: number };

export type SliceTarget = { rootId?: string; nodeIds?: string[]; crop?: Box };

function recordOf(node: unknown): Record<string, unknown> | null {
  return node && typeof node === "object" ? (node as Record<string, unknown>) : null;
}

export function hideSliceNodes(nodes: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [id, node] of Object.entries(nodes)) {
    const row = recordOf(node);
    out[id] = row && row.slice === true ? { ...row, visible: false } : node;
  }
  return out;
}

function indexFrom(nodes: Record<string, unknown>): NodeIndex {
  const built: Record<string, NodeData> = {};
  for (const [id, node] of Object.entries(nodes)) {
    const row = recordOf(node);
    const type = typeof row?.type === "string" && (NODE_TYPES as readonly string[]).includes(row.type) ? (row.type as NodeType) : null;
    if (!row || !type) continue;
    built[id] = defaultNode(type, {
      id,
      parentId: typeof row.parentId === "string" ? row.parentId : null,
      index: typeof row.index === "string" ? row.index : "a0",
      x: Number(row.x) || 0,
      y: Number(row.y) || 0,
      w: Number(row.w) || 0,
      h: Number(row.h) || 0,
      rotation: Number(row.rotation) || 0,
      visible: row.visible !== false,
      slice: row.slice === true,
    });
  }
  return buildIndex(built);
}

/** Ближайший фрейм-предок, иначе страница. Сам срез в картинку не входит. */
export function sliceRenderRoot(ix: NodeIndex, sliceId: string, pageId: string): string {
  const frame = ancestors(ix, sliceId).find((id) => ix.byId[id]?.type === "frame");
  return frame ?? pageOf(ix, sliceId) ?? pageId;
}

function sliceBox(ix: NodeIndex, sliceId: string): Box | null {
  const node = ix.byId[sliceId];
  if (!node || node.slice !== true) return null;
  const box = absBounds(ix, sliceId);
  if (!box || !(box.w > 0) || !(box.h > 0)) return null;
  return box;
}

/** Если цель — один срез, рисуем его контейнер и обрезаем по прямоугольнику среза. */
export function retargetSlice(nodes: Record<string, unknown>, target: { rootId?: string; nodeIds?: string[] }): SliceTarget {
  const sliceId =
    target.rootId && recordOf(nodes[target.rootId])?.slice === true
      ? target.rootId
      : target.nodeIds?.length === 1 && recordOf(nodes[target.nodeIds[0]])?.slice === true
        ? target.nodeIds[0]
        : null;
  const plain = (): SliceTarget => {
    const out: SliceTarget = {};
    if (target.rootId) out.rootId = target.rootId;
    if (target.nodeIds?.length) out.nodeIds = target.nodeIds;
    return out;
  };
  if (!sliceId) return plain();
  const ix = indexFrom(nodes);
  const crop = sliceBox(ix, sliceId);
  if (!crop) return plain();
  const pageId = pageOf(ix, sliceId) ?? "";
  return { rootId: sliceRenderRoot(ix, sliceId, pageId), crop };
}

function num(n: number): string {
  if (!Number.isFinite(n)) return "0";
  return String(Math.round(n * 1000) / 1000);
}

/** viewBox смотрит в прямоугольник среза. width/height — размер файла. */
export function svgViewBoxCrop(svg: string, bounds: Box, slice: Box, width: number, height: number): string {
  const vx = slice.x - bounds.x;
  const vy = slice.y - bounds.y;
  const vw = Math.max(1, slice.w);
  const vh = Math.max(1, slice.h);
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  return svg.replace(/<svg\b([^>]*)>/, (_m, attrs: string) => {
    const a = attrs.replace(/\s(?:width|height|viewBox)="[^"]*"/g, "");
    return `<svg${a} width="${w}" height="${h}" viewBox="${num(vx)} ${num(vy)} ${num(vw)} ${num(vh)}">`;
  });
}


