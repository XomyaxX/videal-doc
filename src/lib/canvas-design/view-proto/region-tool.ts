/**
 * Фрейм, секция и срез.
 * Секция — уже существующий тип узла.
 * Срез — прямоугольник с необязательным полем slice, без нового типа и без миграции.
 */
import type { NodeData, NodeType } from "@/lib/canvas-ydoc";
import { DEFAULT_SECTION_COLOR } from "./section-props";

type Counted = { type: string; slice?: unknown };

export function isSliceNode(node: unknown): boolean {
  return Boolean(node && typeof node === "object" && (node as { slice?: unknown }).slice === true);
}

/** Что записать в документ, когда выбран инструмент секции или среза. */
export function regionNode(tool: "section" | "slice", nodes: readonly Counted[]): { type: NodeType; extra: Partial<NodeData> } {
  if (tool === "section") {
    const n = nodes.filter((node) => node.type === "section").length + 1;
    return { type: "section", extra: { name: `Секция ${n}`, sectionColor: DEFAULT_SECTION_COLOR } };
  }
  const n = nodes.filter((node) => isSliceNode(node)).length + 1;
  return {
    type: "rect",
    extra: {
      name: `Срез ${n}`,
      slice: true,
      fills: [],
      strokes: [{ color: "#0D99FF", width: 1, align: "inside", dash: [4, 3] }],
      exportSettings: [{ id: "slice", constraint: "scale", scale: 1, width: 512, format: "png", suffix: "" }],
    },
  };
}
