/**
 * Чистка документа (все страницы): скрытые слои, одиночные группы, координаты до пикселя,
 * авто-имена («Rectangle 3», «vector», пустые) — по типу по-русски; свои имена пользователя не трогаем.
 * Сначала план (предпросмотр), потом одно применение. Заблокированный слой не трогаем.
 * Группу с pluginKind (дуга, мокап) и её детей не разгруппировываем, не округляем и не переименовываем.
 */
import {
  NODE_TYPES,
  absMatrix,
  ancestors,
  buildIndex,
  childrenOf,
  defaultName,
  deleteNodes,
  descendants,
  localFromAbs,
  ungroupNode,
  updateNodes,
  type NodeData,
  type NodeIndex,
  type NodeType,
} from "@/lib/canvas-ydoc";
import type * as Y from "yjs";
import { commitLocal } from "./api";

export type CleanChange =
  | { op: "delete"; id: string; name: string }
  | { op: "ungroup"; id: string; name: string }
  | { op: "round"; id: string; name: string; from: Box; to: Box }
  | { op: "rename"; id: string; name: string; next: string };

type Box = { x: number; y: number; w: number; h: number };

export type CleanPlan = { changes: CleanChange[]; skippedLocked: number };

/** Имя по типу для «Чистки»: всегда по-русски (defaultName у вектора, звезды и т. п. отдаёт внутренний тип). */
const RU_TYPE: Partial<Record<NodeType, string>> = {
  polygon: "Многоугольник",
  star: "Звезда",
  vector: "Вектор",
  connector: "Соединитель",
  section: "Секция",
  component: "Компонент",
  instance: "Экземпляр",
  boolean: "Булева операция",
  mask: "Маска",
};

export function typeName(type: NodeType): string {
  return RU_TYPE[type] ?? defaultName(type);
}

/** Имена, которые ставит редактор или импорт: их можно заменить. Остальное — имя пользователя, не трогаем (QA P2-11). */
const AUTO_NAMES = new Set<string>(
  [
    ...NODE_TYPES,
    ...NODE_TYPES.map((t) => typeName(t)),
    ...NODE_TYPES.map((t) => defaultName(t)),
    "rectangle", "ellipse", "frame", "group", "vector", "text", "line", "arrow", "image", "polygon", "star",
    "component", "instance", "boolean", "mask", "section", "union", "subtract", "intersect", "exclude",
  ].map((s) => s.toLowerCase()),
);

export function isAutoName(name: string | undefined): boolean {
  const s = (name ?? "").trim();
  if (!s) return true;
  const base = s
    .replace(/\s+\d+$/, "")
    .replace(/\s*\((копия|copy)\)$/i, "")
    .replace(/\s+(копия|copy)$/i, "")
    .trim()
    .toLowerCase();
  return AUTO_NAMES.has(base);
}

function label(n: NodeData): string {
  return n.name || defaultName(n.type);
}

function subtreeLocked(ix: NodeIndex, id: string): boolean {
  if (ix.byId[id]?.locked) return true;
  return descendants(ix, id).some((cid) => ix.byId[cid]?.locked);
}

/** Скрытые корни. Если в поддереве есть замок — весь корень пропускается. */
function hiddenRoots(ix: NodeIndex): { ids: string[]; skippedLocked: number } {
  const ids: string[] = [];
  let skippedLocked = 0;
  const walk = (id: string) => {
    const n = ix.byId[id];
    if (!n || n.type === "page") {
      for (const c of childrenOf(ix, id)) walk(c.id);
      return;
    }
    if (n.visible === false) {
      if (subtreeLocked(ix, id)) skippedLocked += 1;
      else ids.push(id);
      return;
    }
    for (const c of childrenOf(ix, id)) walk(c.id);
  };
  for (const page of ix.pages) walk(page.id);
  ids.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return { ids, skippedLocked };
}

function deepestSingle(ix: NodeIndex): NodeData | null {
  let best: NodeData | null = null;
  let depth = -1;
  for (const n of Object.values(ix.byId)) {
    if (n.type !== "group" || n.locked || !n.parentId) continue;
    if (typeof n.pluginKind === "string" && n.pluginKind) continue;
    const kids = childrenOf(ix, n.id);
    if (kids.length !== 1 || subtreeLocked(ix, kids[0].id)) continue;
    const d = ancestors(ix, n.id).length;
    if (!best || d > depth || (d === depth && n.id < best.id)) {
      best = n;
      depth = d;
    }
  }
  return best;
}

/** Узел сам плагин или лежит внутри него: пакет дуги и мокапа не трогаем. */
function underPlugin(nodes: Record<string, NodeData>, id: string): boolean {
  let cur: string | undefined = id;
  const seen = new Set<string>();
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    const n: NodeData | undefined = nodes[cur];
    if (!n) return false;
    if (typeof n.pluginKind === "string" && n.pluginKind) return true;
    cur = n.parentId ?? undefined;
  }
  return false;
}

function roundBox(n: NodeData): { from: Box; to: Box } | null {
  const from = { x: n.x, y: n.y, w: n.w, h: n.h };
  const to = { x: Math.round(n.x), y: Math.round(n.y), w: Math.round(n.w), h: Math.round(n.h) };
  if (from.x === to.x && from.y === to.y && from.w === to.w && from.h === to.h) return null;
  return { from, to };
}

/** План без записи в документ. Координаты округления — уже после разгруппировки. */
export function planClean(ix: NodeIndex): CleanPlan {
  const hidden = hiddenRoots(ix);
  const nodes: Record<string, NodeData> = {};
  for (const n of Object.values(ix.byId)) nodes[n.id] = { ...n };
  for (const id of hidden.ids) {
    delete nodes[id];
    for (const cid of descendants(ix, id)) delete nodes[cid];
  }

  const ungroups: CleanChange[] = [];
  const guard = Object.keys(nodes).length + 1;
  for (let step = 0; step < guard; step++) {
    const cur = buildIndex(nodes);
    const group = deepestSingle(cur);
    if (!group?.parentId) break;
    const child = childrenOf(cur, group.id)[0];
    if (!child) break;
    const pos = localFromAbs(cur, absMatrix(cur, child.id), group.parentId, child.w, child.h);
    nodes[child.id] = { ...nodes[child.id], parentId: group.parentId, index: group.index, x: pos.x, y: pos.y, rotation: pos.rotation };
    delete nodes[group.id];
    ungroups.push({ op: "ungroup", id: group.id, name: label(group) });
  }

  const rounds: CleanChange[] = [];
  const renames: CleanChange[] = [];
  for (const n of Object.values(nodes)) {
    if (n.type === "page" || n.locked || underPlugin(nodes, n.id)) continue;
    const box = roundBox(n);
    if (box) rounds.push({ op: "round", id: n.id, name: label(n), from: box.from, to: box.to });
    const next = typeName(n.type);
    if (n.name !== next && isAutoName(n.name)) renames.push({ op: "rename", id: n.id, name: n.name, next });
  }
  rounds.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  renames.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const deletes: CleanChange[] = hidden.ids.map((id) => ({ op: "delete", id, name: label(ix.byId[id]) }));
  return { changes: [...deletes, ...ungroups, ...rounds, ...renames], skippedLocked: hidden.skippedLocked };
}

/** Применить уже показанный план одним шагом undo. Пустой план документ не меняет. */
export function applyClean(doc: Y.Doc, plan: CleanPlan, stopUndo?: () => void): boolean {
  if (!plan.changes.length) return false;
  const deletes = plan.changes.filter((c) => c.op === "delete").map((c) => c.id);
  const ungroups = plan.changes.filter((c) => c.op === "ungroup").map((c) => c.id);
  const patches: Record<string, Partial<NodeData>> = {};
  for (const change of plan.changes) {
    if (change.op === "round") {
      patches[change.id] = { ...patches[change.id], x: change.to.x, y: change.to.y, w: change.to.w, h: change.to.h };
    } else if (change.op === "rename") {
      patches[change.id] = { ...patches[change.id], name: change.next };
    }
  }
  commitLocal(
    doc,
    () => {
      if (deletes.length) deleteNodes(doc, deletes);
      for (const id of ungroups) ungroupNode(doc, id);
      if (Object.keys(patches).length) updateNodes(doc, patches);
    },
    stopUndo,
  );
  return true;
}
