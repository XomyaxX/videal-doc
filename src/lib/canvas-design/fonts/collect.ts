import type { FontStyleName } from "./types";

const TEXT_TYPES = new Set(["text", "sticky", "arrow", "connector"]);

export type UsedFace = { family: string; weight: number; style: FontStyleName };

/** Семейства, которые реально стоят на тексте. Пустой текст не берём. Группы и фигуры — нет. */
export function collectUsedFaces(nodes: Record<string, unknown> | null | undefined): UsedFace[] {
  const out: UsedFace[] = [];
  const seen = new Set<string>();
  for (const node of Object.values(nodes || {})) {
    for (const face of facesOfNode(node)) {
      const key = `${face.family.toLowerCase()}\0${face.weight}\0${face.style}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(face);
    }
  }
  return out;
}

export function facesOfNode(node: unknown): UsedFace[] {
  if (!node || typeof node !== "object") return [];
  const n = node as { type?: string; text?: unknown; style?: Record<string, unknown>; runs?: { style?: Record<string, unknown> }[] };
  if (!n.type || !TEXT_TYPES.has(n.type)) return [];
  if (!String(n.text ?? "").trim()) return [];
  const base = styleOf(n.style);
  const faces = [base];
  for (const run of n.runs || []) {
    const st = run?.style || {};
    faces.push(styleOf({ ...n.style, ...st }));
  }
  return faces.filter((f) => f.family);
}

function styleOf(style: Record<string, unknown> | undefined): UsedFace {
  const family = String(style?.fontFamily ?? "").trim();
  const w = Number(style?.fontWeight);
  return {
    family,
    weight: Number.isFinite(w) && w > 0 ? Math.round(w) : 400,
    style: style?.italic ? "italic" : "normal",
  };
}
