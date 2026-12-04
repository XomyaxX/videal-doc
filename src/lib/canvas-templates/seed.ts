// Холст, волна 5, п.52: снимок нового холста из шаблона (сервер, POST /api/canvas с templateId).
import { CANVAS_DOC_FORMAT, sanitizeDoc, type CanvasDoc } from "../canvas-doc";
import { buildBoardElements } from "./board";
import { getTemplate, type CanvasTemplate, type TemplateKind } from "./catalog";
import { designDocFromTemplate } from "./design";

export function templateSeed(tpl: CanvasTemplate, kind: TemplateKind): CanvasDoc | Uint8Array {
  if (kind === "design") return designDocFromTemplate(tpl);
  // Мудборд: начало шаблона в (0,0) — редактор при открытии сам прокрутит к содержимому (scrollToContent).
  return sanitizeDoc({ format: CANVAS_DOC_FORMAT, elements: buildBoardElements(tpl), appState: { viewBackgroundColor: "#ffffff" } });
}

/** Разбор полей запроса: шаблон, тип (по умолчанию — тип шаблона) и название (по умолчанию — имя шаблона). */
export function resolveTemplateCreate(input: { templateId?: string | null; kind?: TemplateKind | null; title?: string | null }):
  | { ok: true; tpl: CanvasTemplate | null; kind: TemplateKind; title: string }
  | { ok: false; error: string } {
  const title = (input.title ?? "").trim();
  if (input.templateId == null || input.templateId === "") {
    const kind = input.kind === "design" ? "design" : "board";
    return { ok: true, tpl: null, kind, title: title || (kind === "design" ? "Новый дизайн" : "Новый мудборд") };
  }
  const tpl = getTemplate(input.templateId);
  if (!tpl) return { ok: false, error: "Шаблон не найден" };
  const kind = input.kind ?? tpl.kind;
  return { ok: true, tpl, kind, title: title || tpl.title };
}
