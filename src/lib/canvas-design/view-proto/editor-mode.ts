/**
 * Режимы правого края панели: рисование, дизайн, разработка.
 * Это вид редактора, не поле документа. Отметка секции — отдельное поле devReady.
 * Shift+D переключает разработку. Ctrl+D по-прежнему дублирует выделение.
 */

export type EditorMode = "draw" | "design" | "dev";

export const EDITOR_MODE_KEY = "vd-canvas-editor-mode";

export type DevNode = {
  id: string;
  type: string;
  parentId: string | null;
  name?: string;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  visible?: boolean;
  devReady?: unknown;
  slice?: unknown;
};

export type DevSection = { id: string; name: string; x: number; y: number; w: number; h: number };

export type InspectLine = { id: string; label: string; value: string };

const TYPE_LABELS: Record<string, string> = {
  frame: "Фрейм",
  section: "Секция",
  rect: "Прямоугольник",
  ellipse: "Эллипс",
  line: "Линия",
  arrow: "Стрелка",
  text: "Текст",
  image: "Фото",
  group: "Группа",
  polygon: "Многоугольник",
  star: "Звезда",
  vector: "Вектор",
  sticky: "Стикер",
};

export function readEditorMode(raw: unknown): EditorMode {
  return raw === "draw" || raw === "dev" ? raw : "design";
}

/** Разработка ↔ дизайн. Из рисования Shift+D тоже открывает разработку, назад — в дизайн. */
export function toggleDevMode(mode: EditorMode): EditorMode {
  return mode === "dev" ? "design" : "dev";
}

/** Shift+D без Ctrl, Cmd и Alt. */
export function devHotkey(event: { code: string; shiftKey: boolean; altKey: boolean; ctrlKey: boolean; metaKey: boolean }): boolean {
  return event.code === "KeyD" && event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey;
}

export function readDevReady(node: unknown): boolean {
  if (!node || typeof node !== "object") return false;
  return (node as Record<string, unknown>).devReady === true;
}

/** Снятие отметки стирает поле, чтобы старый вид документа не обрастал ключом. */
export function devReadyPatch(on: boolean): { devReady: true | undefined } {
  return on ? { devReady: true } : { devReady: undefined };
}

function pageOfNode(byId: Map<string, DevNode>, id: string): string | null {
  const seen = new Set<string>();
  let cur: string | null = id;
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    const node = byId.get(cur);
    if (!node) return null;
    if (node.type === "page") return node.id;
    cur = node.parentId;
  }
  return null;
}

function sectionName(node: DevNode): string {
  const name = typeof node.name === "string" ? node.name.trim().slice(0, 200) : "";
  return name || "Секция";
}

/** Видимые секции страницы с отметкой. Чужая страница и скрытые не входят. */
export function devReadySections(nodes: readonly DevNode[], pageId: string): DevSection[] {
  if (!pageId) return [];
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const out: DevSection[] = [];
  for (const node of nodes) {
    if (node.type !== "section" || node.visible === false || !readDevReady(node)) continue;
    if (pageOfNode(byId, node.id) !== pageId) continue;
    out.push({
      id: node.id,
      name: sectionName(node),
      x: Math.round(node.x ?? 0),
      y: Math.round(node.y ?? 0),
      w: Math.round(node.w ?? 0),
      h: Math.round(node.h ?? 0),
    });
  }
  out.sort((a, b) => a.y - b.y || a.x - b.x || a.name.localeCompare(b.name, "ru") || a.id.localeCompare(b.id));
  return out;
}

function num(raw: unknown): string {
  return typeof raw === "number" && Number.isFinite(raw) ? String(Math.round(raw)) : "0";
}

/** Строки панели разработки для одного узла. Пустое выделение — пустой список. */
export function devInspect(node: unknown): InspectLine[] {
  if (!node || typeof node !== "object") return [];
  const row = node as Record<string, unknown>;
  const type = typeof row.type === "string" ? row.type : "";
  const name = typeof row.name === "string" && row.name.trim() ? row.name.trim().slice(0, 200) : "Без имени";
  const typeLabel = row.slice === true ? "Срез" : TYPE_LABELS[type] ?? (type || "Объект");
  const lines: InspectLine[] = [
    { id: "name", label: "Имя", value: name },
    { id: "type", label: "Тип", value: typeLabel },
    { id: "x", label: "X", value: num(row.x) },
    { id: "y", label: "Y", value: num(row.y) },
    { id: "w", label: "Ширина", value: num(row.w) },
    { id: "h", label: "Высота", value: num(row.h) },
  ];
  if (type === "section") lines.push({ id: "ready", label: "Готово к разработке", value: readDevReady(row) ? "да" : "нет" });
  return lines;
}

type Listener = () => void;

let mode: EditorMode = "design";
let booted = false;
const listeners = new Set<Listener>();

function emit() {
  for (const fn of listeners) fn();
}

/** Подхватить сохранённый режим один раз. До этого на экране дизайн, чтобы сервер и клиент совпали. */
export function bootEditorMode() {
  if (booted) return;
  booted = true;
  if (typeof localStorage === "undefined") return;
  let next: EditorMode = "design";
  try {
    next = availableEditorMode(readEditorMode(localStorage.getItem(EDITOR_MODE_KEY)));
  } catch {
    next = "design";
  }
  if (next === mode) return;
  mode = next;
  emit();
}

export function getEditorMode(): EditorMode {
  return mode;
}

export function setEditorMode(next: EditorMode) {
  const value = availableEditorMode(readEditorMode(next));
  if (value === mode) return;
  mode = value;
  try {
    localStorage.setItem(EDITOR_MODE_KEY, value);
  } catch {
    /* браузер мог запретить запись */
  }
  emit();
}

export function subscribeEditorMode(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Только для тестов: вернуть дизайн и забыть сохранённое. */
export function resetEditorModeForTests() {
  mode = "design";
  booted = true;
  try {
    localStorage.removeItem(EDITOR_MODE_KEY);
  } catch {
    /* нет хранилища */
  }
  emit();
}

/** QA: режим «Рисование» пока не готов — в интерфейсе «скоро», сохранённый draw открывается как дизайн. */
export const DRAW_MODE_READY = false;

export function availableEditorMode(m: EditorMode): EditorMode {
  return m === "draw" && !DRAW_MODE_READY ? "design" : m;
}
