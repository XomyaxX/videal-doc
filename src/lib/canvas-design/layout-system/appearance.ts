/**
 * Видимость и режим наложения. Режимы совпадают с BlendMode пакета экспорта
 * и с globalCompositeOperation, который уже читает NodeView.
 * Неизвестный режим не пишется. Нет правки — старый документ не трогается.
 */
import type { NodeData } from "@/lib/canvas-ydoc";

export const BLEND_MODES: { id: string; label: string }[] = [
  { id: "normal", label: "Обычный" },
  { id: "darken", label: "Затемнение" },
  { id: "multiply", label: "Умножение" },
  { id: "color-burn", label: "Затемнение основы" },
  { id: "lighten", label: "Осветление" },
  { id: "screen", label: "Экран" },
  { id: "color-dodge", label: "Осветление основы" },
  { id: "overlay", label: "Перекрытие" },
  { id: "soft-light", label: "Мягкий свет" },
  { id: "hard-light", label: "Жёсткий свет" },
  { id: "difference", label: "Разница" },
  { id: "exclusion", label: "Исключение" },
  { id: "hue", label: "Тон" },
  { id: "saturation", label: "Насыщенность" },
  { id: "color", label: "Цвет" },
  { id: "luminosity", label: "Яркость" },
];

const IDS = new Set(BLEND_MODES.map((m) => m.id));

export function readBlend(raw: unknown) {
  return typeof raw === "string" && IDS.has(raw) ? raw : "normal";
}

export function shownOf(n: NodeData) {
  return n.visible !== false;
}

/** Если видны не все, следующий шаг показывает всех. Если видны все — прячет. */
export function nextVisible(nodes: NodeData[]) {
  return !nodes.every(shownOf);
}

export function appearancePatches(nodes: NodeData[], kind: "visible" | "blend", value: boolean | string): Record<string, Partial<NodeData>> {
  const out: Record<string, Partial<NodeData>> = {};
  for (const n of nodes) {
    if (n.locked || n.type === "page") continue;
    if (kind === "visible") {
      out[n.id] = { visible: value === true };
      continue;
    }
    if (typeof value !== "string" || !IDS.has(value)) continue;
    out[n.id] = { blendMode: value };
  }
  return out;
}
