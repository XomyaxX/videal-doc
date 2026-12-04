// Холст, мудборд, волна 4, п.58: связи между объектами (коннекторы FigJam).
// Основа — стрелки Excalidraw 0.18 с привязкой (binding): Excalidraw сам перестраивает привязанную
// стрелку, когда объект двигают/меняют размер, и отвязывает конец, когда объект удаляют.
// Здесь: связь «локтем» по умолчанию (п.58: «локоть»), крепление к середине стороны (fixedPoint) и
// команда «Соединить» для двух выделенных объектов. Подпись — штатная: двойной клик / Enter по связи.

export const CONNECTORS_ENABLED = true;

/** appState по умолчанию для инструмента «Связь» (X / A): локоть, стрелка на конце, привязка включена. */
export const CONNECTOR_APPSTATE = {
  currentItemArrowType: "elbow" as const,
  currentItemStartArrowhead: null,
  currentItemEndArrowhead: "arrow" as const,
  isBindingEnabled: true,
};

export type Side = "left" | "right" | "top" | "bottom";

export type ConnectEl = {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  angle?: number;
  isDeleted?: boolean;
  locked?: boolean;
  containerId?: string | null;
  boundElements?: readonly { id: string; type: string }[] | null;
  customData?: Record<string, unknown> | null;
  version: number;
  versionNonce: number;
  [key: string]: unknown;
};

/** Типы, к которым Excalidraw умеет привязывать стрелку (ExcalidrawBindableElement). */
const BINDABLE = new Set(["rectangle", "diamond", "ellipse", "text", "image", "iframe", "embeddable", "frame", "magicframe"]);

export function isConnectable(el: ConnectEl): boolean {
  if (el.isDeleted || el.locked) return false;
  if (!BINDABLE.has(el.type)) return false;
  if (el.type === "text" && el.containerId) return false; // подпись внутри фигуры — вяжем к фигуре
  if (el.customData && typeof el.customData.vdSectionBg === "string") return false; // фон секции
  return el.width > 0 && el.height > 0;
}

/** Середина стороны в долях рамки (как FixedPoint Excalidraw; 0.5 → 0.5001, как normalizeFixedPoint). */
export function sideFixedPoint(side: Side): [number, number] {
  switch (side) {
    case "left":
      return [0, 0.5001];
    case "right":
      return [1, 0.5001];
    case "top":
      return [0.5001, 0];
    default:
      return [0.5001, 1];
  }
}

export function sidePoint(el: ConnectEl, side: Side, gap = 0): { x: number; y: number } {
  const cx = el.x + el.width / 2;
  const cy = el.y + el.height / 2;
  if (side === "left") return { x: el.x - gap, y: cy };
  if (side === "right") return { x: el.x + el.width + gap, y: cy };
  if (side === "top") return { x: cx, y: el.y - gap };
  return { x: cx, y: el.y + el.height + gap };
}

/** Стороны, как в FigJam: по преобладающему направлению между центрами. */
export function pickSides(a: ConnectEl, b: ConnectEl): { from: Side; to: Side } {
  const dx = b.x + b.width / 2 - (a.x + a.width / 2);
  const dy = b.y + b.height / 2 - (a.y + a.height / 2);
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? { from: "right", to: "left" } : { from: "left", to: "right" };
  return dy >= 0 ? { from: "bottom", to: "top" } : { from: "top", to: "bottom" };
}

/** Ломаная «локтем» (ортогональная): середина пролёта по главной оси. Точки — относительно начала. */
export function elbowPoints(start: { x: number; y: number }, end: { x: number; y: number }, horizontal: boolean): [number, number][] {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  if (Math.abs(horizontal ? dy : dx) < 0.5) return [[0, 0], [dx, dy]];
  if (horizontal) {
    const mx = dx / 2;
    return [[0, 0], [mx, 0], [mx, dy], [dx, dy]];
  }
  const my = dy / 2;
  return [[0, 0], [0, my], [dx, my], [dx, dy]];
}

export const BINDING_GAP = 5;

export type ConnectPlan = {
  from: ConnectEl;
  to: ConnectEl;
  sides: { from: Side; to: Side };
  /** Поля стрелки (без id/seed/version — их добавит хост). */
  arrow: {
    type: "arrow";
    x: number;
    y: number;
    width: number;
    height: number;
    points: [number, number][];
    elbowed: true;
    fixedSegments: null;
    startIsSpecial: null;
    endIsSpecial: null;
    startArrowhead: null;
    endArrowhead: "arrow";
    roundness: null;
    startBinding: { elementId: string; focus: number; gap: number; fixedPoint: [number, number] };
    endBinding: { elementId: string; focus: number; gap: number; fixedPoint: [number, number] };
  };
};

/**
 * Связь между двумя выделенными объектами (порядок выделения = направление стрелки).
 * null — выделено не ровно два подходящих объекта (стрелки, линии, фон секции, заблокированные — не в счёт).
 */
export function planConnect(selected: readonly ConnectEl[]): ConnectPlan | null {
  const c = selected.filter(isConnectable);
  if (c.length !== 2) return null;
  const [from, to] = c;
  if (from.id === to.id) return null;
  const sides = pickSides(from, to);
  const s = sidePoint(from, sides.from, BINDING_GAP);
  const e = sidePoint(to, sides.to, BINDING_GAP);
  const horizontal = sides.from === "left" || sides.from === "right";
  const points = elbowPoints(s, e, horizontal);
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return {
    from,
    to,
    sides,
    arrow: {
      type: "arrow",
      x: s.x,
      y: s.y,
      width: Math.max(...xs) - Math.min(...xs),
      height: Math.max(...ys) - Math.min(...ys),
      points,
      elbowed: true,
      fixedSegments: null,
      startIsSpecial: null,
      endIsSpecial: null,
      startArrowhead: null,
      endArrowhead: "arrow",
      roundness: null,
      startBinding: { elementId: from.id, focus: 0, gap: BINDING_GAP, fixedPoint: sideFixedPoint(sides.from) },
      endBinding: { elementId: to.id, focus: 0, gap: BINDING_GAP, fixedPoint: sideFixedPoint(sides.to) },
    },
  };
}

/** Объект с добавленной ссылкой на связь в boundElements (без дублей). Версия растёт. */
export function withBoundArrow<T extends ConnectEl>(el: T, arrowId: string, now = Date.now(), rnd = Math.random): T {
  const list = (el.boundElements || []).filter((b) => b.id !== arrowId);
  return {
    ...el,
    boundElements: [...list, { id: arrowId, type: "arrow" }],
    version: el.version + 1,
    versionNonce: Math.floor(rnd() * 2 ** 31),
    updated: now,
  } as T;
}

/** Связи, привязанные к объекту (по startBinding/endBinding живых стрелок). */
export function connectorsOf(elements: readonly ConnectEl[], id: string): ConnectEl[] {
  return elements.filter((e) => {
    if (e.isDeleted || e.type !== "arrow") return false;
    const sb = e.startBinding as { elementId?: string } | null | undefined;
    const eb = e.endBinding as { elementId?: string } | null | undefined;
    return sb?.elementId === id || eb?.elementId === id;
  });
}

/**
 * Проверка целостности привязок после загрузки/слияния: связь ссылается только на живые объекты,
 * и объект знает о связи (boundElements). Возвращает список проблем (пусто — всё сходится).
 */
export function bindingProblems(elements: readonly ConnectEl[]): string[] {
  const byId = new Map(elements.map((e) => [e.id, e]));
  const out: string[] = [];
  for (const a of elements) {
    if (a.isDeleted || a.type !== "arrow") continue;
    for (const key of ["startBinding", "endBinding"] as const) {
      const b = a[key] as { elementId?: string } | null | undefined;
      if (!b?.elementId) continue;
      const t = byId.get(b.elementId);
      if (!t || t.isDeleted) out.push(`${a.id}.${key} → ${b.elementId}: объекта нет`);
      else if (!(t.boundElements || []).some((x) => x.id === a.id)) out.push(`${a.id}.${key} → ${b.elementId}: нет в boundElements`);
    }
  }
  return out;
}

function distToSegment(p: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/**
 * Двойной клик по связи без подписи (как в FigJam): id стрелки под точкой, иначе null.
 * Стрелки с подписью и заблокированные оставляем Excalidraw. Верхняя в z-порядке — первая.
 */
export function arrowForLabel(elements: readonly ConnectEl[], p: { x: number; y: number }, tol: number): string | null {
  const live = elements.filter((e) => !e.isDeleted);
  const labelled = new Set(live.filter((e) => e.type === "text" && e.containerId).map((e) => e.containerId as string));
  for (let i = live.length - 1; i >= 0; i--) {
    const a = live[i];
    if (a.type !== "arrow" || a.locked || labelled.has(a.id)) continue;
    const pts = (a.points as readonly (readonly number[])[] | undefined) || [];
    for (let k = 1; k < pts.length; k++) {
      if (distToSegment(p, { x: a.x + pts[k - 1][0], y: a.y + pts[k - 1][1] }, { x: a.x + pts[k][0], y: a.y + pts[k][1] }) <= tol) return a.id;
    }
  }
  return null;
}
