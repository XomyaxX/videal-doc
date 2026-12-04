/**
 * Подгонка рамки текста под содержимое после правок, которые идут мимо patchNodes:
 * плагины («Рыбный текст», «Найти и заменить»), undo, и смена шрифта, когда начертание догрузилось позже замера (QA P2-12).
 * Режим fixed не трогаем; width — ширина и высота, height — только высота.
 */
import type { NodeData } from "@/lib/canvas-ydoc";

export const TEXT_REFIT_ORIGIN = "text-refit";

export function textRefitPatches(
  nodes: (NodeData | undefined)[],
  measure: (n: NodeData) => { w: number; h: number } | null,
): Record<string, Partial<NodeData>> {
  const out: Record<string, Partial<NodeData>> = {};
  for (const n of nodes) {
    if (!n || n.type !== "text" || n.locked) continue;
    const mode = n.textAutoResize ?? "width";
    if (mode === "fixed") continue;
    const m = measure(n);
    if (!m) continue;
    const p: Partial<NodeData> = {};
    if (mode === "width" && Math.abs(m.w - n.w) > 0.5) p.w = m.w;
    if (Math.abs(m.h - n.h) > 0.5) p.h = m.h;
    if (Object.keys(p).length) out[n.id] = p;
  }
  return out;
}

/** id узлов из событий observeDeep по карте nodes: правки внутри узла и вставки новых. */
export function touchedNodeIds(events: { path: (string | number)[]; keysChanged?: Set<string> | null }[]): string[] {
  const ids = new Set<string>();
  for (const e of events) {
    if (e.path.length) ids.add(String(e.path[0]));
    else for (const k of e.keysChanged ?? []) ids.add(k);
  }
  return [...ids];
}

/** Недавно правленные тексты: когда догрузится шрифт, перемеряем только их, чужие документы не трогаем. */
export function recentIds(stamps: Map<string, number>, now: number, windowMs = 15000): string[] {
  const out: string[] = [];
  for (const [id, t] of stamps) {
    if (now - t <= windowMs) out.push(id);
    else stamps.delete(id);
  }
  return out;
}
