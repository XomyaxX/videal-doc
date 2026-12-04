/**
 * Свойства секции: цвет метки, имя и родитель для нового объекта.
 * Поле sectionColor необязательное: старый документ открывается без него.
 * Перетаскивание уже лежащих узлов сюда не входит — обработчик move не меняется.
 */
import { absBounds, ancestors, pageOf, type NodeIndex, type Point } from "@/lib/canvas-ydoc";

export const SECTION_COLORS = [
  { id: "violet", label: "Фиолетовый", color: "#7C3AED" },
  { id: "blue", label: "Синий", color: "#0D99FF" },
  { id: "teal", label: "Бирюзовый", color: "#0D9488" },
  { id: "green", label: "Зелёный", color: "#14AE5C" },
  { id: "yellow", label: "Жёлтый", color: "#F5C518" },
  { id: "orange", label: "Оранжевый", color: "#FF8A00" },
  { id: "red", label: "Красный", color: "#F24822" },
  { id: "gray", label: "Серый", color: "#8A8A8A" },
] as const;

export const DEFAULT_SECTION_COLOR = SECTION_COLORS[0].color;

const KNOWN = new Set<string>(SECTION_COLORS.map((item) => item.color));

function field(node: unknown, key: string): unknown {
  if (!node || typeof node !== "object") return undefined;
  return (node as Record<string, unknown>)[key];
}

export function sectionColorOf(node: unknown): string {
  const rawValue = field(node, "sectionColor");
  const raw = typeof rawValue === "string" ? rawValue.toUpperCase() : "";
  return KNOWN.has(raw) ? raw : DEFAULT_SECTION_COLOR;
}

/** Пустое имя не пишем: подпись на холсте остаётся прежней. */
export function sectionNamePatch(raw: string): string | null {
  const name = raw.trim().slice(0, 200);
  return name ? name : null;
}

export function sectionLabel(node: unknown): string {
  const raw = field(node, "name");
  const name = typeof raw === "string" ? raw.trim() : "";
  return name.slice(0, 200) || "Секция";
}

function boxHas(b: { x: number; y: number; w: number; h: number }, at: Point) {
  return at.x >= b.x && at.y >= b.y && at.x <= b.x + b.w && at.y <= b.y + b.h;
}

function deepestAt(ix: NodeIndex, pageId: string, at: Point, type: "section" | "frame", underId?: string): string | null {
  const hits: { id: string; depth: number; area: number }[] = [];
  for (const node of Object.values(ix.byId)) {
    if (node.type !== type || node.visible === false || node.locked) continue;
    if (pageOf(ix, node.id) !== pageId) continue;
    if (underId && node.id !== underId && !ancestors(ix, node.id).includes(underId)) continue;
    const b = absBounds(ix, node.id);
    if (!b || b.w <= 0 || b.h <= 0 || !boxHas(b, at)) continue;
    hits.push({ id: node.id, depth: ancestors(ix, node.id).length, area: b.w * b.h });
  }
  hits.sort((p, q) => q.depth - p.depth || p.area - q.area);
  return hits[0]?.id ?? null;
}

/**
 * Куда класть новый узел. Точка уже внутри фрейма верхнего уровня — этот фрейм.
 * Иначе самая глубокая секция страницы, а если в ней под точкой есть фрейм — он.
 * Нет секции — currentParent (обычно страница).
 */
export function sectionCreateParent(ix: NodeIndex, pageId: string, at: Point, currentParent: string): string {
  if (!pageId || currentParent !== pageId) return currentParent;
  const sectionId = deepestAt(ix, pageId, at, "section");
  if (!sectionId) return currentParent;
  return deepestAt(ix, pageId, at, "frame", sectionId) ?? sectionId;
}
