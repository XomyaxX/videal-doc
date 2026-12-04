/**
 * Похожие слои (как Similayer): по образцу выделить узлы страницы
 * с тем же типом, заливкой, обводкой, шрифтом, размером или именем.
 * Выделение ставит панель через setSelected, документ не меняется.
 */
import { childrenOf, type NodeData, type NodeIndex, type Paint, type StrokePaint } from "@/lib/canvas-ydoc";

export type SimilarKey = "type" | "fill" | "stroke" | "font" | "size" | "name";

export const SIMILAR_KEYS: SimilarKey[] = ["type", "fill", "stroke", "font", "size", "name"];

function normColor(input: string): string {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(input.trim());
  if (!m) return input.trim().toLowerCase();
  let h = m[1].toLowerCase();
  if (h.length === 3) h = h.split("").map((ch) => ch + ch).join("");
  return `#${h}`;
}

function num(value: number | undefined, fallback = 1): string {
  const n = value ?? fallback;
  return Number.isFinite(n) ? String(Math.round(n * 1000) / 1000) : String(fallback);
}

function fillPart(paint: Paint): string {
  if (paint.type === "solid") return `solid:${normColor(paint.color)}:${num(paint.opacity)}`;
  if (paint.type === "linear" || paint.type === "radial") {
    const stops = (paint.stops ?? []).map((s) => `${s.offset}:${normColor(s.color)}`).join(",");
    return `${paint.type}:${stops}:${num(paint.opacity)}`;
  }
  if (paint.type === "image") return `image:${paint.assetId}:${paint.fit}:${num(paint.opacity)}`;
  return paint.type;
}

function strokePart(stroke: StrokePaint): string {
  return `${normColor(stroke.color)}:${num(stroke.width, 0)}:${num(stroke.opacity)}`;
}

export function similarSignature(n: NodeData, key: SimilarKey): string {
  if (key === "type") return n.type;
  if (key === "name") return n.name;
  if (key === "size") return `${Math.round(n.w)}x${Math.round(n.h)}`;
  if (key === "font") {
    const st = n.style;
    if (!st) return "";
    return `${st.fontFamily}\u0000${st.fontWeight}`;
  }
  if (key === "fill") {
    return (n.fills ?? [])
      .filter((p) => p && p.visible !== false)
      .map(fillPart)
      .join("|");
  }
  return (n.strokes ?? [])
    .filter((s) => s && s.visible !== false && s.width)
    .map(strokePart)
    .join("|");
}

function same(sample: NodeData, other: NodeData, keys: SimilarKey[]): boolean {
  return keys.every((key) => similarSignature(sample, key) === similarSignature(other, key));
}

function walk(ix: NodeIndex, id: string, out: string[]) {
  for (const child of childrenOf(ix, id)) {
    out.push(child.id);
    walk(ix, child.id, out);
  }
}

/**
 * Узлы текущей страницы, похожие на образец. Порядок — дерево страницы.
 * Скрытые не входят, пока includeHidden не включён. Образец остаётся в списке, если он на этой странице.
 */
export function similarIds(ix: NodeIndex, pageId: string, sampleId: string, keys: SimilarKey[], includeHidden = false): string[] {
  const sample = ix.byId[sampleId];
  if (!sample || sample.type === "page" || !pageId || keys.length === 0) return [];
  const order: string[] = [];
  walk(ix, pageId, order);
  const ids = order.filter((id) => {
    const n = ix.byId[id];
    if (!n || n.type === "page") return false;
    if (!includeHidden && n.visible === false && id !== sampleId) return false;
    return same(sample, n, keys);
  });
  if (sampleId && ix.byId[sampleId] && !ids.includes(sampleId) && same(sample, sample, keys)) {
    if (includeHidden || sample.visible !== false) ids.unshift(sampleId);
  }
  return ids;
}
