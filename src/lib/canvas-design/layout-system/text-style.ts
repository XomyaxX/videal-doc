/**
 * Стиль текста хранит поля TextStyle, кроме выравнивания и заливки.
 * Новые поля типографики, когда их добавит поток E, попадут в стиль сами.
 * textAutoResize — свойство узла, в стиль не входит.
 */
import type { TextStyle } from "@/lib/canvas-ydoc";

const SKIP = new Set(["align", "color", "verticalAlign"]);

export function textStylePayload(style: Partial<TextStyle> | null | undefined): Partial<TextStyle> {
  if (!style || typeof style !== "object") return {};
  const out: Partial<TextStyle> = {};
  for (const [key, value] of Object.entries(style)) {
    if (SKIP.has(key) || value === undefined) continue;
    (out as Record<string, unknown>)[key] = value;
  }
  return out;
}
