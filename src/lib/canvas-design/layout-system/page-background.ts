/**
 * Фон страницы. Пустой fills — цвет темы (--cv-bg-canvas), в документ ничего не пишется.
 * Заданный цвет — первая видимая сплошная заливка узла page.
 */
import type { NodeData } from "@/lib/canvas-ydoc";

function hex6(color: string | undefined) {
  const m = /^#?([0-9a-f]{6})$/i.exec((color ?? "").trim());
  return m ? `#${m[1].toUpperCase()}` : null;
}

/** Цвет фона или null, если страница рисуется темой. */
export function pageBackgroundColor(n: NodeData | undefined | null): string | null {
  if (!n || n.type !== "page") return null;
  for (const f of n.fills ?? []) {
    if (f.visible === false || f.type !== "solid") continue;
    const color = hex6(f.color);
    if (color) return color;
  }
  return null;
}

/** Одна сплошная заливка. Мусорный цвет не пишется. */
export function pageBackgroundPatch(color: string): Partial<NodeData> | null {
  const hex = hex6(color);
  if (!hex) return null;
  return { fills: [{ type: "solid", color: hex }] };
}

/** Вернуть фон темы: поле fills пустое, как у новой страницы. */
export function pageBackgroundClear(): Partial<NodeData> {
  return { fills: [] };
}
