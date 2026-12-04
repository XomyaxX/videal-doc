/**
 * Компоненты и экземпляры.
 * Экземпляр хранит componentRef и overrides (текст, заливка, видимость) по id узла мастера.
 * x/y/rotation корня экземпляра — его место, мастер их не затирает.
 * Вложенный экземпляр внутри мастера клонируется узлом, его дети живут своей ссылкой.
 */
import {
  LOCAL_ORIGIN,
  absBounds,
  absMatrix,
  ancestors,
  apply,
  buildIndex,
  childrenOf,
  compareNodes,
  defaultNode,
  descendants,
  docToSnapshot,
  indexBetween,
  indicesBetween,
  insertNodes,
  invert,
  lastChildIndex,
  moveNode,
  newId,
  unionBounds,
  updateNode,
  updateNodes,
  deleteNodes,
  type NodeData,
  type NodeIndex,
} from "@/lib/canvas-ydoc";
import * as Y from "yjs";
import { round2 } from "./mixed";

export const COMPONENT_MIME = "application/x-videal-component";

export type Override = { text?: string; fills?: NodeData["fills"]; visible?: boolean };
export type OverrideMap = Record<string, Override>;

const SYNC_KEYS = ["x", "y", "w", "h", "rotation", "opacity", "fills", "strokes", "effects", "cornerRadius", "constraints", "layout", "clipContent", "visible", "text", "style", "points", "type", "name", "path", "fit", "textAutoResize", "index"] as const;

type Fix = { patches: Record<string, Partial<NodeData>>; insert: NodeData[]; deleteIds: string[] };

function cloneNode(n: NodeData): NodeData {
  return JSON.parse(JSON.stringify(n)) as NodeData;
}

function overridesOf(n: NodeData): OverrideMap {
  const raw = n.overrides;
  if (!raw || typeof raw !== "object") return {};
  return raw as OverrideMap;
}

export function instanceRoot(ix: NodeIndex, id: string): NodeData | null {
  let cur: NodeData | undefined = ix.byId[id];
  while (cur) {
    if (cur.type === "instance") return cur;
    cur = cur.parentId ? ix.byId[cur.parentId] : undefined;
  }
  return null;
}

function ownedDescendants(ix: NodeIndex, rootId: string): NodeData[] {
  const out: NodeData[] = [];
  const walk = (id: string) => {
    for (const c of childrenOf(ix, id)) {
      out.push(c);
      if (c.type !== "instance") walk(c.id);
    }
  };
  walk(rootId);
  return out;
}

function underOtherInstance(ix: NodeIndex, nodeId: string, rootId: string) {
  let cur = ix.byId[nodeId]?.parentId ?? null;
  while (cur && cur !== rootId) {
    if (ix.byId[cur]?.type === "instance") return true;
    cur = ix.byId[cur]?.parentId ?? null;
  }
  return false;
}

function same(a: unknown, b: unknown) {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

function desired(master: NodeData, ov: Override | undefined, key: (typeof SYNC_KEYS)[number], isRoot: boolean): unknown {
  if (isRoot && (key === "x" || key === "y" || key === "rotation" || key === "name" || key === "type" || key === "index")) return undefined;
  if (key === "text" && ov && "text" in ov) return ov.text ?? "";
  if (key === "fills" && ov && ov.fills) return ov.fills;
  if (key === "visible" && ov && ov.visible !== undefined) return ov.visible;
  return master[key];
}

export function syncInstances(nodes: Record<string, NodeData>): Fix {
  const work: Record<string, NodeData> = {};
  for (const [id, n] of Object.entries(nodes)) work[id] = { ...n };
  const patches: Record<string, Partial<NodeData>> = {};
  const insert: NodeData[] = [];
  const deleteIds: string[] = [];
  const put = (id: string, patch: Partial<NodeData>) => {
    work[id] = { ...work[id], ...patch };
    patches[id] = { ...(patches[id] ?? {}), ...patch };
  };

  const depth = (id: string) => ancestors(buildIndex(work), id).length;
  const instances = Object.values(work)
    .filter((n) => n.type === "instance" && typeof n.componentRef === "string" && work[n.componentRef]?.type === "component")
    .sort((a, b) => depth(b.id) - depth(a.id));

  for (const inst0 of instances) {
    const inst = work[inst0.id];
    const master = work[inst.componentRef as string];
    if (!master) continue;
    const ix = buildIndex(work);
    const owned = [master, ...ownedDescendants(ix, master.id)];
    const ownedIds = new Set(owned.map((n) => n.id));
    const subtree = [inst, ...descendants(ix, inst.id).map((id) => work[id]).filter(Boolean)];
    const mirror = new Map<string, NodeData>();
    for (const n of subtree) {
      const fm = n.fromMaster;
      if (typeof fm === "string" && ownedIds.has(fm) && !mirror.has(fm)) mirror.set(fm, n);
    }
    if (!mirror.has(master.id)) {
      put(inst.id, { fromMaster: master.id });
      mirror.set(master.id, work[inst.id]);
    }
    const ovMap = overridesOf(work[inst.id]);
    for (const m of owned) {
      const node = mirror.get(m.id);
      const ov = ovMap[m.id];
      if (!node) {
        const parent = m.parentId ? mirror.get(m.parentId) : undefined;
        if (!parent) continue;
        const created = cloneNode(m);
        created.id = newId();
        created.parentId = parent.id;
        created.fromMaster = m.id;
        if (ov && "text" in ov) created.text = ov.text ?? "";
        if (ov?.fills) created.fills = ov.fills;
        if (ov && ov.visible !== undefined) created.visible = ov.visible;
        insert.push(created);
        work[created.id] = created;
        mirror.set(m.id, created);
        continue;
      }
      const isRoot = node.id === inst.id;
      const patch: Partial<NodeData> = {};
      for (const key of SYNC_KEYS) {
        if (isRoot && (key === "x" || key === "y" || key === "rotation" || key === "name" || key === "type" || key === "index")) continue;
        const value = desired(m, ov, key, isRoot);
        if (value === undefined) continue;
        if (!same(node[key], value)) (patch as Record<string, unknown>)[key] = value;
      }
      if (Object.keys(patch).length) put(node.id, patch);
    }
    for (const n of subtree) {
      if (n.id === inst.id) continue;
      const fm = n.fromMaster;
      if (typeof fm !== "string" || ownedIds.has(fm)) continue;
      if (underOtherInstance(ix, n.id, inst.id)) continue;
      deleteIds.push(n.id);
    }
  }
  return { patches, insert, deleteIds };
}

export function captureOverrides(before: Record<string, NodeData>, after: Record<string, NodeData>): Record<string, Partial<NodeData>> {
  const ix = buildIndex(after);
  const acc = new Map<string, OverrideMap>();
  for (const n of Object.values(after)) {
    if (typeof n.fromMaster !== "string") continue;
    const prev = before[n.id];
    if (!prev) continue;
    const root = instanceRoot(ix, n.id);
    if (!root) continue;
    const ov: Override = {};
    let hit = false;
    if ((prev.text ?? "") !== (n.text ?? "") && (prev.text !== undefined || n.text !== undefined)) {
      ov.text = n.text ?? "";
      hit = true;
    }
    if (!same(prev.fills ?? [], n.fills ?? [])) {
      ov.fills = n.fills ?? [];
      hit = true;
    }
    if ((prev.visible !== false) !== (n.visible !== false)) {
      ov.visible = n.visible !== false;
      hit = true;
    }
    if (!hit) continue;
    const map = acc.get(root.id) ?? { ...overridesOf(root) };
    map[n.fromMaster] = { ...(map[n.fromMaster] ?? {}), ...ov };
    acc.set(root.id, map);
  }
  const patches: Record<string, Partial<NodeData>> = {};
  for (const [id, overrides] of acc) patches[id] = { overrides };
  return patches;
}

function applyAll(nodes: Record<string, NodeData>, patches: Record<string, Partial<NodeData>>, insert: NodeData[], deleteIds: string[]) {
  const out: Record<string, NodeData> = {};
  const drop = new Set(deleteIds);
  for (const [id, n] of Object.entries(nodes)) {
    if (drop.has(id)) continue;
    out[id] = patches[id] ? { ...n, ...patches[id] } : n;
  }
  for (const n of insert) out[n.id] = n;
  return out;
}

/** Переопределения, затем синхронизация экземпляров. Повтор на результате пустой. */
export function syncDocument(before: Record<string, NodeData> | null, nodes: Record<string, NodeData>): Fix & { next: Record<string, NodeData> } {
  const ov = before ? captureOverrides(before, nodes) : {};
  const withOv = applyAll(nodes, ov, [], []);
  const synced = syncInstances(withOv);
  const patches: Record<string, Partial<NodeData>> = { ...ov };
  for (const [id, p] of Object.entries(synced.patches)) patches[id] = { ...(patches[id] ?? {}), ...p };
  return { patches, insert: synced.insert, deleteIds: synced.deleteIds, next: applyAll(withOv, synced.patches, synced.insert, synced.deleteIds) };
}

function nextSiblingIndex(ix: NodeIndex, n: NodeData) {
  const sib = childrenOf(ix, n.parentId!);
  const i = sib.findIndex((s) => s.id === n.id);
  return sib[i + 1]?.index ?? null;
}

export function createComponent(doc: Y.Doc, ids: string[]): { selected: string[] } | { error: string } {
  const ix = buildIndex(docToSnapshot(doc).nodes);
  const list = ids.map((id) => ix.byId[id]).filter((n): n is NodeData => Boolean(n && n.type !== "page" && !n.locked));
  if (!list.length) return { error: "Нет объектов для компонента" };
  if (list.length === 1 && list[0].type === "component") return { error: "Уже компонент" };
  if (list.length === 1 && list[0].type === "instance") return { error: "Сначала отвяжите экземпляр" };
  if (list.length === 1 && (list[0].type === "frame" || list[0].type === "rect" || list[0].type === "ellipse" || list[0].type === "section" || list[0].type === "group")) {
    updateNode(doc, list[0].id, { type: "component" }, LOCAL_ORIGIN);
    return { selected: [list[0].id] };
  }
  const parentId = list[0].parentId;
  if (!parentId || list.some((n) => n.parentId !== parentId)) return { error: "Компонент — из объектов одного родителя" };
  const same = [...list].sort(compareNodes);
  const pInv = invert(absMatrix(ix, parentId));
  const boxes = same.map((n) => {
    const b = absBounds(ix, n.id);
    if (!b) return null;
    const p1 = apply(pInv, { x: b.x, y: b.y });
    const p2 = apply(pInv, { x: b.x + b.w, y: b.y + b.h });
    return { x: Math.min(p1.x, p2.x), y: Math.min(p1.y, p2.y), w: Math.abs(p2.x - p1.x), h: Math.abs(p2.y - p1.y) };
  });
  if (boxes.some((b) => !b)) return { error: "Не удалось посчитать рамку" };
  const bb = unionBounds(boxes as { x: number; y: number; w: number; h: number }[]);
  if (!bb) return { error: "Не удалось посчитать рамку" };
  const top = same[same.length - 1];
  const comp = defaultNode("component", {
    parentId,
    index: indexBetween(top.index, nextSiblingIndex(ix, top)),
    x: round2(bb.x),
    y: round2(bb.y),
    w: round2(Math.max(1, bb.w)),
    h: round2(Math.max(1, bb.h)),
    name: "Компонент",
    fills: [{ type: "solid", color: "#FFFFFF" }],
  });
  doc.transact(() => {
    insertNodes(doc, [comp], LOCAL_ORIGIN);
    const ix2 = buildIndex(docToSnapshot(doc).nodes);
    const keys = indicesBetween(null, null, same.length);
    same.forEach((n, i) => moveNode(doc, n.id, comp.id, keys[i], LOCAL_ORIGIN, ix2));
  }, LOCAL_ORIGIN);
  return { selected: [comp.id] };
}

export function buildInstance(ix: NodeIndex, masterId: string, place: { parentId: string; x: number; y: number; index: string }): NodeData[] | null {
  const master = ix.byId[masterId];
  if (!master || master.type !== "component") return null;
  const owned = [master, ...ownedDescendants(ix, masterId)];
  const idMap = new Map(owned.map((n) => [n.id, newId()]));
  return owned.map((n) => {
    const copy = cloneNode(n);
    copy.id = idMap.get(n.id)!;
    copy.fromMaster = n.id;
    if (n.id === master.id) {
      copy.type = "instance";
      copy.parentId = place.parentId;
      copy.index = place.index;
      copy.x = place.x;
      copy.y = place.y;
      copy.componentRef = master.id;
      copy.overrides = {};
      copy.name = `Экземпляр · ${master.name}`;
    } else {
      copy.parentId = idMap.get(n.parentId!) ?? n.parentId;
    }
    return copy;
  });
}

export function createInstance(doc: Y.Doc, masterId: string, at?: { parentId?: string; x?: number; y?: number }): { selected: string[] } | { error: string } {
  const ix = buildIndex(docToSnapshot(doc).nodes);
  const master = ix.byId[masterId];
  if (!master || master.type !== "component" || !master.parentId) return { error: "Нет компонента" };
  const parentId = at?.parentId ?? master.parentId;
  const nodes = buildInstance(ix, masterId, {
    parentId,
    x: at?.x ?? round2(master.x + master.w + 24),
    y: at?.y ?? master.y,
    index: indexBetween(lastChildIndex(ix, parentId), null),
  });
  if (!nodes) return { error: "Нет компонента" };
  insertNodes(doc, nodes, LOCAL_ORIGIN);
  const root = nodes.find((n) => n.type === "instance");
  return { selected: root ? [root.id] : [] };
}

export function detachInstance(doc: Y.Doc, id: string): { selected: string[] } | { error: string } {
  const ix = buildIndex(docToSnapshot(doc).nodes);
  const n = ix.byId[id];
  if (!n || n.type !== "instance") return { error: "Это не экземпляр" };
  const patches: Record<string, Partial<NodeData>> = {
    [id]: { type: "frame", componentRef: undefined, overrides: undefined, fromMaster: undefined },
  };
  for (const d of descendants(ix, id)) patches[d] = { fromMaster: undefined };
  updateNodes(doc, patches, LOCAL_ORIGIN);
  return { selected: [id] };
}

export function resetOverrides(doc: Y.Doc, id: string): { selected: string[] } | { error: string } {
  const ix = buildIndex(docToSnapshot(doc).nodes);
  const n = ix.byId[id];
  if (!n || n.type !== "instance") return { error: "Это не экземпляр" };
  doc.transact(() => {
    updateNode(doc, id, { overrides: {} }, LOCAL_ORIGIN);
    const snap = docToSnapshot(doc).nodes;
    const fix = syncInstances(snap);
    if (Object.keys(fix.patches).length) updateNodes(doc, fix.patches, LOCAL_ORIGIN);
    if (fix.insert.length) insertNodes(doc, fix.insert, LOCAL_ORIGIN);
    if (fix.deleteIds.length) deleteNodes(doc, fix.deleteIds, LOCAL_ORIGIN);
  }, LOCAL_ORIGIN);
  return { selected: [id] };
}

export function masterIdOf(n: NodeData | undefined): string | null {
  if (!n || n.type !== "instance" || typeof n.componentRef !== "string") return null;
  return n.componentRef;
}

export function listComponents(nodes: Record<string, NodeData>): NodeData[] {
  return Object.values(nodes)
    .filter((n) => n.type === "component")
    .sort(compareNodes);
}

export function addVariant(doc: Y.Doc, componentId: string): { selected: string[] } | { error: string } {
  const ix = buildIndex(docToSnapshot(doc).nodes);
  const master = ix.byId[componentId];
  if (!master || master.type !== "component" || !master.parentId) return { error: "Нет компонента" };
  const group = typeof master.variantGroup === "string" ? master.variantGroup : master.id;
  const nodes = buildInstance(ix, componentId, {
    parentId: master.parentId,
    x: round2(master.x + master.w + 24),
    y: master.y,
    index: indexBetween(lastChildIndex(ix, master.parentId), null),
  });
  if (!nodes) return { error: "Нет компонента" };
  const root = nodes.find((n) => n.fromMaster === componentId);
  if (!root) return { error: "Нет компонента" };
  root.type = "component";
  root.componentRef = undefined;
  root.overrides = undefined;
  root.fromMaster = undefined;
  root.name = `${master.name} · вариант`;
  for (const n of nodes) if (n.id !== root.id) delete n.fromMaster;
  doc.transact(() => {
    updateNode(doc, componentId, { variantGroup: group }, LOCAL_ORIGIN);
    root.variantGroup = group;
    insertNodes(doc, nodes, LOCAL_ORIGIN);
  }, LOCAL_ORIGIN);
  return { selected: [root.id] };
}

export function swapVariant(doc: Y.Doc, instanceId: string, componentId: string): { error: string } | { selected: string[] } {
  const ix = buildIndex(docToSnapshot(doc).nodes);
  const inst = ix.byId[instanceId];
  const master = ix.byId[componentId];
  if (!inst || inst.type !== "instance") return { error: "Это не экземпляр" };
  if (!master || master.type !== "component") return { error: "Нет варианта" };
  doc.transact(() => {
    updateNode(doc, instanceId, { componentRef: componentId, fromMaster: componentId, overrides: {} }, LOCAL_ORIGIN);
    const snap = docToSnapshot(doc).nodes;
    const fix = syncInstances(snap);
    if (Object.keys(fix.patches).length) updateNodes(doc, fix.patches, LOCAL_ORIGIN);
    if (fix.insert.length) insertNodes(doc, fix.insert, LOCAL_ORIGIN);
    if (fix.deleteIds.length) deleteNodes(doc, fix.deleteIds, LOCAL_ORIGIN);
  }, LOCAL_ORIGIN);
  return { selected: [instanceId] };
}

export function variantPeers(nodes: Record<string, NodeData>, componentId: string): NodeData[] {
  const master = nodes[componentId];
  const group = master && typeof master.variantGroup === "string" ? master.variantGroup : "";
  if (!group) return master?.type === "component" ? [master] : [];
  return listComponents(nodes).filter((n) => n.variantGroup === group);
}
