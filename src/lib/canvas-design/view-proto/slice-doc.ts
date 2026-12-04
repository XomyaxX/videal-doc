/**
 * Подготовка документа к любому экспорту (QA C-3…C-5), общая для клиента (PNG/SVG) и сервера (PNG/SVG/PDF).
 *  - viewExportNodes: рамки срезов в файлы не попадают (visible:false); у секции — подложка цвета метки
 *    (как на холсте: цвет метки с прозрачностью 0.14) первой заливкой, заливки F — поверх.
 *  - sliceExport: если цель — один срез, вместо обрезки viewBox строим временный фрейм с обрезкой
 *    ровно по рамке среза и кладём в него только то, что со срезом пересекается.
 *    Остальные узлы в файл не уходят: ни тексты, ни их шрифты (C-5). Тот же фрейм — страница серверного
 *    PDF с текстом и встроенными шрифтами (C-1, C-2).
 */
import { absBounds, absMatrix, apply, buildIndex, defaultNode, pageOf, ancestors, type NodeData, type NodeIndex, type NodeType, NODE_TYPES } from "@/lib/canvas-ydoc";
import { sectionColorOf } from "./section-props";

export type Box = { x: number; y: number; w: number; h: number };
export type ExportGoal = { rootId?: string; nodeIds?: string[] };
type Raw = Record<string, unknown>;

/** id временного фрейма среза. В документе такого узла нет — только в копии для экспорта. */
export const SLICE_FRAME_ID = "vd-slice-export";
/** Прозрачность подложки секции — как в SectionShape на холсте. */
export const SECTION_BACKDROP_OPACITY = 0.14;

function rec(node: unknown): Raw | null {
  return node && typeof node === "object" ? (node as Raw) : null;
}

export function isSliceRaw(node: unknown): boolean {
  return rec(node)?.slice === true;
}

/** C-3 + C-4: срезы скрыты, у секций подложка. Исходный объект не меняется. */
export function viewExportNodes(nodes: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [id, node] of Object.entries(nodes)) {
    const row = rec(node);
    if (!row) {
      out[id] = node;
      continue;
    }
    if (row.slice === true) {
      out[id] = { ...row, visible: false };
      continue;
    }
    if (row.type === "section") {
      const fills = Array.isArray(row.fills) ? row.fills : [];
      const backdrop = { type: "solid", color: sectionColorOf(row), opacity: SECTION_BACKDROP_OPACITY };
      out[id] = { ...row, fills: [backdrop, ...fills] };
      continue;
    }
    out[id] = node;
  }
  return out;
}

/** Индекс геометрии по сырым узлам (только поля, нужные для координат). */
export function geometryIndex(nodes: Record<string, unknown>): NodeIndex {
  const built: Record<string, NodeData> = {};
  for (const [id, node] of Object.entries(nodes)) {
    const row = rec(node);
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

/** Какой срез просят: rootId-срез или выделение из одного среза. */
export function sliceIdOf(nodes: Record<string, unknown>, goal: ExportGoal): string | null {
  if (goal.rootId && isSliceRaw(nodes[goal.rootId])) return goal.rootId;
  if (goal.nodeIds?.length === 1 && isSliceRaw(nodes[goal.nodeIds[0]])) return goal.nodeIds[0];
  return null;
}

function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** Ближайший фрейм-предок, иначе страница. */
function renderRootOf(ix: NodeIndex, sliceId: string): string | null {
  const frame = ancestors(ix, sliceId).find((id) => ix.byId[id]?.type === "frame");
  return frame ?? pageOf(ix, sliceId);
}

export type SliceExport = { nodes: Record<string, unknown>; goal: ExportGoal; sliceId: string | null; box: Box | null };

/**
 * Цель — срез: копия документа с временным фреймом SLICE_FRAME_ID (clipContent) на месте среза.
 * Иначе — документ и цель без изменений. Срезы и подложки секций — уже через viewExportNodes.
 */
export function sliceExport(nodes: Record<string, unknown>, goal: ExportGoal): SliceExport {
  const prepared = viewExportNodes(nodes);
  const sliceId = sliceIdOf(nodes, goal);
  if (!sliceId) return { nodes: prepared, goal, sliceId: null, box: null };
  const ix = geometryIndex(nodes);
  const raw = absBounds(ix, sliceId);
  const page = pageOf(ix, sliceId);
  const root = renderRootOf(ix, sliceId);
  if (!raw || !(raw.w > 0) || !(raw.h > 0) || !page || !root) return { nodes: prepared, goal, sliceId: null, box: null };
  const box: Box = { x: raw.x, y: raw.y, w: raw.w, h: raw.h };

  // что оставить: узел пересекается со срезом или внутри есть такой узел
  const keep = new Set<string>();
  const visit = (id: string): boolean => {
    const n = ix.byId[id];
    if (!n || n.slice === true) return false;
    let any = false;
    for (const c of ix.children[id] ?? []) if (visit(c.id)) any = true;
    const b = absBounds(ix, id);
    const self = Boolean(b && overlaps(b, box));
    if (self || any) keep.add(id);
    return self || any;
  };
  const tops = root === page ? (ix.children[page] ?? []).map((c) => c.id) : [root];
  for (const id of tops) visit(id);

  const out: Record<string, unknown> = {};
  const inTops = new Set<string>();
  const mark = (id: string) => {
    inTops.add(id);
    for (const c of ix.children[id] ?? []) mark(c.id);
  };
  for (const id of tops) mark(id);
  for (const [id, node] of Object.entries(prepared)) {
    if (inTops.has(id) && !keep.has(id)) continue; // не пересекается — в файл не идёт
    out[id] = node;
  }
  for (const id of tops) {
    if (!keep.has(id)) continue;
    const row = rec(out[id]);
    const n = ix.byId[id];
    if (!row || !n) continue;
    const origin = apply(absMatrix(ix, n.parentId), { x: n.x, y: n.y });
    out[id] = { ...row, parentId: SLICE_FRAME_ID, x: origin.x - box.x, y: origin.y - box.y };
  }
  const slice = rec(nodes[sliceId]);
  out[SLICE_FRAME_ID] = {
    id: SLICE_FRAME_ID,
    type: "frame",
    name: typeof slice?.name === "string" ? slice.name : "Срез",
    parentId: page,
    index: "zzzzzz",
    visible: true,
    locked: false,
    x: box.x,
    y: box.y,
    w: box.w,
    h: box.h,
    rotation: 0,
    opacity: 1,
    fills: [],
    strokes: [],
    effects: [],
    cornerRadius: [0, 0, 0, 0],
    clipContent: true,
  };
  return { nodes: out, goal: { rootId: SLICE_FRAME_ID }, sliceId, box };
}

/** Тело POST /export/pdf для узла из настроек экспорта: фрейм/страница — {rootId}, остальное — {nodeIds}. */
export function pdfBodyFor(nodes: Record<string, unknown>, nodeId: string): ExportGoal {
  const row = rec(nodes[nodeId]);
  const type = String(row?.type ?? "");
  if (row?.slice === true || type === "frame" || type === "component" || type === "section" || type === "page") return { rootId: nodeId };
  return { nodeIds: [nodeId] };
}
