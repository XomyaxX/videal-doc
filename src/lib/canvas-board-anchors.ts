/**
 * Мудборд (Excalidraw): привязка пинов комментариев к элементам сцены (п.6, 13.11). Чистые функции без React и Excalidraw —
 * их проверяет canvas-board-anchors.test.ts; CommentLayer получает их как PinAnchors.
 * Пин к объекту: anchor=node, dx/dy — смещение от левого верхнего угла элемента (едет вместе с ним); элемент удалён —
 * пин остаётся в последней абсолютной точке (x/y записи) с пометкой «объект удалён». Комментарии фазы 1 (nodeId без
 * anchor=node, x=y=0) — пин в правом верхнем углу объекта, как бейдж раньше.
 */
export type BoardEl = {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  isDeleted?: boolean;
  containerId?: string | null;
  text?: string;
  boundElements?: readonly { id: string; type: string }[] | null;
};
type Pt = { x: number; y: number };
type AnchorInput = { anchor: string; nodeId: string | null; dx: number | null; dy: number | null; x: number; y: number };

const TYPE_LABEL: Record<string, string> = {
  rectangle: "Прямоугольник",
  ellipse: "Эллипс",
  diamond: "Ромб",
  arrow: "Стрелка",
  line: "Линия",
  freedraw: "Рисунок",
  text: "Текст",
  image: "Фото",
  frame: "Рамка",
  embeddable: "Встроенный объект",
};

function live(els: readonly BoardEl[]) {
  return els.filter((e) => !e.isDeleted);
}

export function boardFind(els: readonly BoardEl[], id: string | null): BoardEl | null {
  if (!id) return null;
  return live(els).find((e) => e.id === id) ?? null;
}

export function boardPinPoint(els: readonly BoardEl[], c: AnchorInput): Pt {
  const el = boardFind(els, c.nodeId);
  if (el && c.anchor === "node") return { x: el.x + (c.dx ?? 0), y: el.y + (c.dy ?? 0) };
  if (el && c.anchor !== "node" && !c.x && !c.y) return { x: el.x + el.width, y: el.y }; // фаза 1
  return { x: c.x, y: c.y };
}

function contains(e: BoardEl, p: Pt) {
  const x0 = Math.min(e.x, e.x + e.width);
  const x1 = Math.max(e.x, e.x + e.width);
  const y0 = Math.min(e.y, e.y + e.height);
  const y1 = Math.max(e.y, e.y + e.height);
  return p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1;
}

/** Верхний элемент под точкой; текст внутри стикера → сам стикер (контейнер). */
export function boardHit(els: readonly BoardEl[], p: Pt): string | null {
  const l = live(els);
  for (let i = l.length - 1; i >= 0; i--) {
    const e = l[i];
    if (!contains(e, p)) continue;
    if (e.type === "text" && e.containerId && l.some((c) => c.id === e.containerId)) return e.containerId;
    return e.id;
  }
  return null;
}

export function boardOffset(els: readonly BoardEl[], id: string, p: Pt) {
  const el = boardFind(els, id);
  return el ? { dx: p.x - el.x, dy: p.y - el.y } : { dx: 0, dy: 0 };
}

export function boardDescribe(els: readonly BoardEl[], id: string | null): string {
  if (!id) return "";
  const el = boardFind(els, id);
  if (!el) return "объект удалён";
  const textOf = (e: BoardEl) => (e.text || "").replace(/\s+/g, " ").trim();
  let t = el.type === "text" ? textOf(el) : "";
  if (!t && el.boundElements?.length) {
    const bound = el.boundElements.find((b) => b.type === "text");
    const te = bound ? boardFind(els, bound.id) : null;
    if (te) t = textOf(te);
  }
  const base = TYPE_LABEL[el.type] ?? "Объект";
  if (!t) return base;
  return `${el.type === "text" ? "Текст" : base === "Прямоугольник" ? "Стикер" : base} «${t.length > 32 ? `${t.slice(0, 31)}…` : t}»`;
}

/** Вьюпорт Excalidraw → преобразование «мир → экран» для DOM-оверлея пинов (экран = (мир + scroll) · zoom). */
export function boardView(app: { scrollX: number; scrollY: number; zoom: { value: number } }) {
  const z = app.zoom.value;
  return { x: app.scrollX * z, y: app.scrollY * z, scale: z };
}

/** Центр вьюпорта в координатах сцены и зум — то, что шлём в /live для «следовать за» (п.5). */
export function boardViewportCenter(app: { scrollX: number; scrollY: number; zoom: { value: number }; width: number; height: number }) {
  const z = app.zoom.value;
  return { cx: app.width / 2 / z - app.scrollX, cy: app.height / 2 / z - app.scrollY, zoom: z };
}

/** Обратное: какой scroll поставить, чтобы центр нашего окна совпал с центром чужого вьюпорта при его зуме. */
export function boardScrollFor(target: { cx: number; cy: number; zoom: number }, size: { width: number; height: number }) {
  const z = Math.min(30, Math.max(0.1, target.zoom));
  return { scrollX: size.width / 2 / z - target.cx, scrollY: size.height / 2 / z - target.cy, zoom: z };
}
