/**
 * Заливка текста.
 * Пустой fills и шестизначный style.color — та же заливка, что у нового и старого текста.
 * Без заливки: пустой fills и style.color === "".
 * Первая видимая заливка пишет тот же цвет в style.color. Скрытые цвет стиля не затирают.
 */
import { DEFAULT_TEXT_STYLE, type NodeData, type Paint, type TextStyle } from "@/lib/canvas-ydoc";

function hex6(color: string | undefined) {
  return !!color && /^#[0-9a-f]{6}$/i.test(color);
}

export function displayedFills(n: NodeData): Paint[] {
  if (n.type !== "text") return n.fills ?? [];
  if (n.fills && n.fills.length) return n.fills;
  if (hex6(n.style?.color)) return [{ type: "solid", color: n.style!.color }];
  return [];
}

/** Цвет для style.color: сплошная или первая остановка градиента. Скрытые пропускаются. */
export function paintColor(fills: Paint[]): string | null {
  for (const f of fills) {
    if (f.visible === false) continue;
    if (f.type === "solid") return f.color;
    if (f.type === "linear" || f.type === "radial" || f.type === "angular" || f.type === "diamond") return f.stops[0]?.color ?? null;
  }
  return null;
}

export function textFillPatch(n: NodeData, fills: Paint[]): Partial<NodeData> {
  const color = fills.length === 0 ? "" : paintColor(fills);
  const style: TextStyle = { ...DEFAULT_TEXT_STYLE, ...(n.style ?? {}), ...(color != null ? { color } : {}) };
  return { fills, style };
}
