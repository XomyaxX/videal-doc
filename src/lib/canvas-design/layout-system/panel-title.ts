/**
 * Подпись заголовка панели — имя типа, не имя слоя.
 * defaultName закрывает базовые типы; здесь дополнение для новых.
 */
import { defaultName, type NodeType } from "@/lib/canvas-ydoc";

const EXTRA: Record<string, string> = {
  polygon: "Многоугольник",
  star: "Звезда",
  vector: "Вектор",
  connector: "Соединитель",
  section: "Секция",
  component: "Компонент",
  instance: "Экземпляр",
  boolean: "Булево",
  mask: "Маска",
};

export function panelTitle(type: string) {
  return EXTRA[type] ?? defaultName(type as NodeType);
}

/** QA C-6: срез — прямоугольник с флагом slice, но в панели это «Срез». */
export function nodePanelTitle(n: { type: string; slice?: unknown }) {
  return n.slice === true ? "Срез" : panelTitle(n.type);
}
