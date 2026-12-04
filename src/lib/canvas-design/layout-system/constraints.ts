/**
 * Constraints при смене размера фрейма (component/instance/section).
 * Группу не трогаем: её детей уже масштабирует трансформер.
 * Ребёнок, которого в этой же правке уже сдвинули, не двигается второй раз.
 * У родителя с auto layout constraints не применяются (раскладка главнее).
 */
import { ancestors, buildIndex, childrenOf, type NodeData } from "@/lib/canvas-ydoc";
import { round2 } from "./mixed";
import { readLayout } from "./layout";
import { reflowAutoLayout } from "./reflow";
import { syncDocument } from "./components";

export type ConstraintH = "left" | "right" | "left-right" | "center" | "scale";
export type ConstraintV = "top" | "bottom" | "top-bottom" | "center" | "scale";
export type Box = { x: number; y: number; w: number; h: number };

const H_MODES: ConstraintH[] = ["left", "right", "left-right", "center", "scale"];
const V_MODES: ConstraintV[] = ["top", "bottom", "top-bottom", "center", "scale"];
const PARENTS = new Set(["frame", "component", "instance", "section"]);

function near(a: number, b: number) {
  return Math.abs(a - b) < 0.02;
}

export function readConstraints(raw: unknown): { h: ConstraintH; v: ConstraintV } {
  const o = raw && typeof raw === "object" ? (raw as { h?: unknown; v?: unknown }) : {};
  return {
    h: H_MODES.includes(o.h as ConstraintH) ? (o.h as ConstraintH) : "left",
    v: V_MODES.includes(o.v as ConstraintV) ? (o.v as ConstraintV) : "top",
  };
}

/** Одна ось. oldParent = 0 при scale — размер не трогаем. */
export function applyAxis(pos: number, size: number, oldParent: number, newParent: number, mode: ConstraintH | ConstraintV): { pos: number; size: number } {
  const delta = newParent - oldParent;
  if (mode === "left" || mode === "top") return { pos, size };
  if (mode === "right" || mode === "bottom") return { pos: pos + delta, size };
  if (mode === "left-right" || mode === "top-bottom") return { pos, size: Math.max(0, size + delta) };
  if (mode === "center") return { pos: pos + delta / 2, size };
  if (!(oldParent > 0)) return { pos, size };
  const k = newParent / oldParent;
  return { pos: pos * k, size: size * k };
}

export function boxMap(nodes: Record<string, NodeData>): Record<string, Box> {
  const out: Record<string, Box> = {};
  for (const n of Object.values(nodes)) out[n.id] = { x: n.x, y: n.y, w: n.w, h: n.h };
  return out;
}

function userMoved(n: NodeData, prev?: Box) {
  if (!prev) return true;
  return !near(n.x, prev.x) || !near(n.y, prev.y) || !near(n.w, prev.w) || !near(n.h, prev.h);
}

export function applyConstraints(nodes: Record<string, NodeData>, prev: Record<string, Box>): Record<string, Partial<NodeData>> {
  const work: Record<string, NodeData> = {};
  for (const [id, n] of Object.entries(nodes)) work[id] = { ...n };
  const patches: Record<string, Partial<NodeData>> = {};
  const put = (id: string, patch: Partial<NodeData>) => {
    const cur = work[id];
    const next: Partial<NodeData> = {};
    for (const [k, v] of Object.entries(patch) as [keyof NodeData, NodeData[keyof NodeData]][]) {
      if (k === "points") {
        if (JSON.stringify(cur.points ?? []) !== JSON.stringify(v ?? [])) next.points = v as NodeData["points"];
        continue;
      }
      if (typeof v === "number" && typeof cur[k] === "number" && near(v, cur[k] as number)) continue;
      if (cur[k] !== v) next[k] = v as never;
    }
    if (!Object.keys(next).length) return;
    work[id] = { ...cur, ...next };
    patches[id] = { ...(patches[id] ?? {}), ...next };
  };

  const depthOf = (id: string) => ancestors(buildIndex(work), id).length;
  const frames = Object.values(work)
    .filter((n) => PARENTS.has(n.type))
    .map((n) => n.id)
    .sort((a, b) => depthOf(a) - depthOf(b));

  for (const id of frames) {
    const frame = work[id];
    const old = prev[id];
    // Размер фрейма в work — уже после constraints родителя. Сдвиг самого фрейма не повод пропускать детей.
    if (!old) continue;
    if (near(old.w, frame.w) && near(old.h, frame.h)) continue;
    if (readLayout(frame.layout)) continue;
    for (const kid0 of childrenOf(buildIndex(work), id)) {
      const kid = work[kid0.id];
      if (!kid || userMoved(nodes[kid.id] ?? kid, prev[kid.id])) continue;
      const c = readConstraints(kid.constraints);
      const hx = applyAxis(kid.x, kid.w, old.w, frame.w, c.h);
      const vy = applyAxis(kid.y, kid.h, old.h, frame.h, c.v);
      const patch: Partial<NodeData> = {
        x: round2(hx.pos),
        y: round2(vy.pos),
        w: round2(hx.size),
        h: round2(vy.size),
      };
      if (kid.points?.length && kid.w > 0 && kid.h > 0 && (Math.abs(hx.size - kid.w) > 0.02 || Math.abs(vy.size - kid.h) > 0.02)) {
        const sx = hx.size / kid.w;
        const sy = vy.size / kid.h;
        patch.points = kid.points.map((p) => ({ x: round2(p.x * sx), y: round2(p.y * sy) }));
      }
      put(kid.id, patch);
    }
  }
  return patches;
}

function applyPatches(nodes: Record<string, NodeData>, patches: Record<string, Partial<NodeData>>) {
  const out: Record<string, NodeData> = {};
  for (const [id, n] of Object.entries(nodes)) out[id] = patches[id] ? { ...n, ...patches[id] } : n;
  return out;
}

function mergePatches(a: Record<string, Partial<NodeData>>, b: Record<string, Partial<NodeData>>) {
  const ids = new Set([...Object.keys(a), ...Object.keys(b)]);
  const out: Record<string, Partial<NodeData>> = {};
  for (const id of ids) out[id] = { ...(a[id] ?? {}), ...(b[id] ?? {}) };
  return out;
}

/** Constraints, затем auto layout, затем экземпляры по уже посчитанному мастеру. */
export function localLayoutPass(
  nodes: Record<string, NodeData>,
  prev: Record<string, Box>,
  before?: Record<string, NodeData> | null,
): { patches: Record<string, Partial<NodeData>>; sizes: Record<string, Box>; insert: NodeData[]; deleteIds: string[]; next: Record<string, NodeData> } {
  const cPatches = applyConstraints(nodes, prev);
  const mid = applyPatches(nodes, cPatches);
  const rPatches = reflowAutoLayout(mid);
  const laid = applyPatches(mid, rPatches);
  const synced = syncDocument(before === undefined ? null : before, laid);
  const patches = mergePatches(mergePatches(cPatches, rPatches), synced.patches);
  return { patches, sizes: boxMap(synced.next), insert: synced.insert, deleteIds: synced.deleteIds, next: synced.next };
}
