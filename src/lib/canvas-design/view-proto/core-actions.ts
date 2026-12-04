/**
 * QA: палитра Ctrl+K была пустой — ядро регистрирует свои команды (инструменты, экспорт, показ, режимы, панели).
 * Плагины D добавляют свою группу «Плагины» сами (PluginsDock). Модуль чистый: хост передаёт обработчики.
 */
import type { ActionCommand } from "./actions-search";

export type CoreActionHost = {
  tool: (id: "select" | "frame" | "section" | "slice" | "rect" | "ellipse" | "line" | "arrow" | "text" | "hand") => void;
  exportAs: (kind: "png1" | "png2" | "svg" | "pdf") => void;
  present: () => void;
  comments: () => void;
  resources: () => void;
  devMode: () => void;
  readOnly: boolean;
};

export function coreActions(h: CoreActionHost): ActionCommand[] {
  const tools: { id: Parameters<CoreActionHost["tool"]>[0]; label: string; hint: string; keywords: string }[] = [
    { id: "select", label: "Выделение", hint: "V", keywords: "select move курсор" },
    { id: "frame", label: "Фрейм", hint: "F", keywords: "frame artboard монтажная" },
    { id: "section", label: "Секция", hint: "Shift+S", keywords: "section" },
    { id: "slice", label: "Срез", hint: "S", keywords: "slice экспорт область" },
    { id: "rect", label: "Прямоугольник", hint: "R", keywords: "rectangle rect" },
    { id: "ellipse", label: "Эллипс", hint: "O", keywords: "ellipse circle круг" },
    { id: "line", label: "Линия", hint: "L", keywords: "line" },
    { id: "arrow", label: "Стрелка", hint: "Shift+L", keywords: "arrow" },
    { id: "text", label: "Текст", hint: "T", keywords: "text надпись" },
    { id: "hand", label: "Рука", hint: "H", keywords: "hand pan двигать холст" },
  ];
  const out: ActionCommand[] = [];
  if (!h.readOnly) {
    for (const t of tools) out.push({ id: `core-tool-${t.id}`, label: `Инструмент: ${t.label}`, group: "Инструменты", hint: t.hint, keywords: t.keywords, run: () => h.tool(t.id) });
  }
  out.push(
    { id: "core-export-png1", label: "Экспорт PNG 1×", group: "Экспорт", keywords: "export png картинка", run: () => h.exportAs("png1") },
    { id: "core-export-png2", label: "Экспорт PNG 2×", group: "Экспорт", keywords: "export png retina", run: () => h.exportAs("png2") },
    { id: "core-export-svg", label: "Экспорт SVG", group: "Экспорт", keywords: "export svg вектор", run: () => h.exportAs("svg") },
    { id: "core-export-pdf", label: "Экспорт PDF", group: "Экспорт", keywords: "export pdf печать", run: () => h.exportAs("pdf") },
    { id: "core-present", label: "Показ прототипа", group: "Команды", keywords: "present presentation презентация прототип", run: h.present },
    { id: "core-comments", label: "Комментарии", group: "Команды", hint: "C", keywords: "comments", run: h.comments },
    { id: "core-resources", label: "Ресурсы и плагины", group: "Команды", hint: "Shift+I", keywords: "resources plugins компоненты", run: h.resources },
    { id: "core-dev-mode", label: "Режим разработки", group: "Команды", hint: "Shift+D", keywords: "dev mode код css", run: h.devMode },
  );
  return out;
}
