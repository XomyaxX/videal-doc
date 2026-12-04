// Холст, мудборд, волна 4, п.59: цветные секции (как FigJam).
// Секция = frame Excalidraw 0.18. Сам Excalidraw рисует у frame только серый контур и заголовок, заливку
// не рисует. Цвет храним на секции (customData.vdSection.color), а под ней держим производный фон —
// заблокированный прямоугольник-ребёнок секции с детерминированным id `<id секции>-sbg`.
// Фон целиком выводится из секции (позиция, размер, цвет), поэтому undo/redo, слияние соавторов и загрузка
// сходятся сами: planSectionSync идемпотентна и возвращает null, когда менять нечего.
// Перенос с детьми и заголовок (двойной клик по имени) — штатные у frame Excalidraw.

export const SECTIONS_ENABLED = true;

export type SectionColor = { name: string; bg: string | null };

/** Палитра секций FigJam (светлые тона), «Без цвета» — прозрачная секция как раньше. */
export const SECTION_COLORS: readonly SectionColor[] = [
  { name: "Серый", bg: "#f1f3f5" },
  { name: "Красный", bg: "#ffe3e3" },
  { name: "Оранжевый", bg: "#ffe8cc" },
  { name: "Жёлтый", bg: "#fff3bf" },
  { name: "Зелёный", bg: "#d3f9d8" },
  { name: "Бирюзовый", bg: "#c3fae8" },
  { name: "Синий", bg: "#d0ebff" },
  { name: "Фиолетовый", bg: "#e5dbff" },
  { name: "Розовый", bg: "#ffdeeb" },
  { name: "Без цвета", bg: null },
];

export const DEFAULT_SECTION_COLOR = SECTION_COLORS[0].bg as string;

const COLOR_RE = /^#[0-9a-f]{6}$/i;

export type SectionElement = {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
  isDeleted: boolean;
  locked?: boolean;
  frameId?: string | null;
  name?: string | null;
  backgroundColor?: string;
  version: number;
  versionNonce: number;
  customData?: Record<string, unknown> | null;
  [key: string]: unknown;
};

const FRAMES = new Set(["frame", "magicframe"]);

export function isSection(el: Pick<SectionElement, "type">): boolean {
  return el.type === "frame";
}

export function sectionBgId(frameId: string): string {
  return `${frameId}-sbg`;
}

/** Фон секции (наш производный прямоугольник). */
export function isSectionBg(el: { customData?: Record<string, unknown> | null } | null | undefined): boolean {
  const v = el?.customData?.vdSectionBg;
  return typeof v === "string" && v.length > 0;
}

/** Цвет секции или null (прозрачная / не наша). */
export function sectionColor(el: SectionElement): string | null {
  if (!isSection(el)) return null;
  const s = el.customData?.vdSection as { color?: unknown } | undefined;
  return s && typeof s.color === "string" && COLOR_RE.test(s.color) ? s.color.toLowerCase() : null;
}

function bump<T extends SectionElement>(el: T, patch: Partial<SectionElement>, now: number, rnd: () => number): T {
  return { ...el, ...patch, version: el.version + 1, versionNonce: Math.floor(rnd() * 2 ** 31), updated: now } as T;
}

/** Секция с новым цветом (null — без цвета). Версия растёт — это правка пользователя (в историю). */
export function withSectionColor<T extends SectionElement>(el: T, color: string | null, now = Date.now(), rnd = Math.random): T {
  const cd = { ...(el.customData || {}) } as Record<string, unknown>;
  cd.vdSection = { ...((cd.vdSection as object) || {}), color: color && COLOR_RE.test(color) ? color.toLowerCase() : null };
  return bump(el, { customData: cd }, now, rnd);
}

/** Имя новой секции: «Секция N», N — следующий свободный номер. */
export function nextSectionName(elements: readonly Pick<SectionElement, "type" | "name" | "isDeleted">[]): string {
  let max = 0;
  for (const e of elements) {
    if (e.isDeleted || !isSection(e as SectionElement)) continue;
    const m = /^Секция (\d+)$/.exec(String(e.name ?? ""));
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `Секция ${max + 1}`;
}

/**
 * Поля новой секции (frame в момент создания, appState.newElement): цвет по умолчанию и имя «Секция N».
 * null — секция уже размечена (есть vdSection) или это не секция.
 */
export function newSectionPatch(
  el: SectionElement,
  elements: readonly Pick<SectionElement, "type" | "name" | "isDeleted">[],
): { customData: Record<string, unknown>; name: string | null } | null {
  if (!isSection(el) || el.customData?.vdSection) return null;
  return {
    customData: { ...(el.customData || {}), vdSection: { color: DEFAULT_SECTION_COLOR } },
    name: el.name ? el.name : nextSectionName(elements),
  };
}

export type BgFactory = (frame: SectionElement, color: string) => SectionElement;

/**
 * Синхронизация фонов секций. Возвращает новый массив элементов или null, если всё уже сходится.
 * - у цветной живой секции есть фон `<id>-sbg`: те же x/y/w/h/angle, заливка = цвет, frameId = секция, locked;
 * - фон создаётся перед первым элементом секции в z-порядке (ниже детей и самой секции);
 * - фон без живой цветной секции, а также копия фона с чужим id (дубликат/вставка) — помечаются isDeleted.
 * skip — id, которые сейчас трогать нельзя (секция в процессе создания/анимации соавтора).
 */
export function planSectionSync(
  elements: readonly SectionElement[],
  createBg: BgFactory,
  opts: { now?: number; rnd?: () => number; skip?: ReadonlySet<string> } = {},
): SectionElement[] | null {
  const now = opts.now ?? Date.now();
  const rnd = opts.rnd ?? Math.random;
  const skip = opts.skip ?? new Set<string>();
  const frames = new Map<string, { el: SectionElement; color: string }>();
  for (const e of elements) {
    if (e.isDeleted || !isSection(e)) continue;
    const c = sectionColor(e);
    if (c) frames.set(e.id, { el: e, color: c });
  }
  let changed = false;
  const out: SectionElement[] = [];
  const haveBg = new Set<string>();
  for (const e of elements) {
    if (!isSectionBg(e)) {
      out.push(e);
      continue;
    }
    const owner = String(e.customData!.vdSectionBg);
    const f = frames.get(owner);
    if (skip.has(owner)) {
      out.push(e);
      if (!e.isDeleted && e.id === sectionBgId(owner)) haveBg.add(owner);
      continue;
    }
    const canonical = e.id === sectionBgId(owner);
    if (!f || !canonical) {
      if (e.isDeleted) out.push(e);
      else {
        out.push(bump(e, { isDeleted: true }, now, rnd));
        changed = true;
      }
      continue;
    }
    haveBg.add(owner);
    const want = {
      x: f.el.x,
      y: f.el.y,
      width: f.el.width,
      height: f.el.height,
      angle: f.el.angle,
      backgroundColor: f.color,
      frameId: f.el.id,
      locked: true,
      isDeleted: false,
    };
    const diff = (Object.keys(want) as (keyof typeof want)[]).some((k) => (e as Record<string, unknown>)[k] !== want[k]);
    if (diff) {
      out.push(bump(e, want, now, rnd));
      changed = true;
    } else out.push(e);
  }
  // Фон всегда ниже секции и её детей: если кого-то из них отправили назад (Ctrl+Shift+[) под фон —
  // опускаем фон прямо под самый нижний элемент секции (иначе ребёнок спрячется под заливкой).
  for (const f of frames.values()) {
    if (skip.has(f.el.id) || !haveBg.has(f.el.id)) continue;
    const bgId = sectionBgId(f.el.id);
    const bgPos = out.findIndex((e) => e.id === bgId);
    const low = out.findIndex((e) => !e.isDeleted && e.id !== bgId && (e.id === f.el.id || e.frameId === f.el.id));
    if (bgPos < 0 || low < 0 || low > bgPos) continue;
    const [bg] = out.splice(bgPos, 1);
    out.splice(low, 0, bump(bg, { index: null }, now, rnd));
    changed = true;
  }
  // Недостающие фоны: вставить перед первым элементом секции (сама секция или её ребёнок).
  const missing = [...frames.values()].filter((f) => !haveBg.has(f.el.id) && !skip.has(f.el.id));
  if (!missing.length) return changed ? out : null;
  for (const f of missing) {
    const bg = createBg(f.el, f.color);
    const at = out.findIndex((e) => !e.isDeleted && (e.id === f.el.id || e.frameId === f.el.id));
    const rect: SectionElement = {
      ...bg,
      id: sectionBgId(f.el.id),
      x: f.el.x,
      y: f.el.y,
      width: f.el.width,
      height: f.el.height,
      angle: f.el.angle,
      backgroundColor: f.color,
      frameId: f.el.id,
      locked: true,
      isDeleted: false,
      customData: { ...(bg.customData || {}), vdSectionBg: f.el.id },
      // fractional index пересчитает Excalidraw (syncInvalidIndices в updateScene)
      index: null,
    };
    out.splice(at < 0 ? out.length : at, 0, rect);
  }
  return out;
}

/** Выделенная одиночная секция (для палитры). */
export function selectedSection(elements: readonly SectionElement[], selectedIds: readonly string[]): SectionElement | null {
  if (selectedIds.length !== 1) return null;
  const el = elements.find((e) => e.id === selectedIds[0] && !e.isDeleted);
  return el && isSection(el) ? el : null;
}

export { FRAMES as SECTION_FRAME_TYPES };
