import type { FontStyleName } from "./types";

type Face = { weight: number; style: FontStyleName | string };

/** Подбор начертания как в @videal-doc/canvas-fonts matchFace (CSS Fonts). */
export function matchFace<T extends Face>(faces: T[], weight: number, italic: boolean): T | null {
  if (!faces.length) return null;
  const pool = faces.filter((f) => f.style === (italic ? "italic" : "normal"));
  const set = pool.length ? pool : faces;
  const ws = [...new Set(set.map((f) => f.weight))].sort((a, b) => a - b);
  let w: number | undefined;
  if (ws.includes(weight)) w = weight;
  else if (weight >= 400 && weight <= 500) w = ws.filter((x) => x >= weight && x <= 500)[0] ?? ws.filter((x) => x < weight).pop() ?? ws.find((x) => x > 500);
  else if (weight < 400) w = ws.filter((x) => x < weight).pop() ?? ws.find((x) => x > weight);
  else w = ws.find((x) => x > weight) ?? ws.filter((x) => x < weight).pop();
  return set.find((f) => f.weight === w) ?? null;
}
