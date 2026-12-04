/**
 * Нижняя панель: каталог инструментов и регистрация чужих пунктов.
 * Потоки A и D вызывают registerToolbarItem и не правят Toolbar.tsx.
 * Ядро (select, hand, frame, section, slice, rect, line, arrow, ellipse, image, text, actions, comment, resources) занять нельзя.
 * Рисование чужого инструмента подключает его владелец: панель только сообщает id.
 */

export type ToolbarHotkey = {
  code: string;
  shift?: boolean;
  alt?: boolean;
  /** Ctrl или Cmd. */
  mod?: boolean;
};

export type ToolbarKind = "tool" | "action";

export type ToolbarItem = {
  id: string;
  /** move, frame, shape, pen, text, actions, comment, resources, modes — или своя группа в конце. */
  group: string;
  label: string;
  hint?: string;
  hotkey?: ToolbarHotkey;
  order: number;
  /** Скрыть у зрителя. */
  editOnly?: boolean;
  /** Ключ из TOOLBAR_ICON_KEYS. Неизвестный рисуется квадратом. */
  icon: string;
  /** tool — режим холста; action — команда, режим не меняет. */
  kind: ToolbarKind;
  /**
   * Пункты одной группы с одним menu рисуются одной кнопкой и выпадашкой.
   * Последний выбранный становится иконкой. Чужой пункт встаёт в меню, если группа и menu те же.
   */
  menu?: string;
  /** Дополнительно к onTool / onAction панели. */
  run?: () => void;
};

export type ToolbarSlot =
  | { kind: "item"; item: ToolbarItem }
  | { kind: "menu"; id: string; items: ToolbarItem[] };

export type ToolbarGroup = { id: string; items: ToolbarItem[] };

export type HotkeyInput = {
  code: string;
  shiftKey: boolean;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
};

/** Инструменты, которые хост уже умеет рисовать. Остальные id панель только показывает. */
export const HOST_DRAW_TOOLS = ["select", "hand", "frame", "section", "slice", "rect", "ellipse", "line", "arrow", "text"] as const;

/** Клавиши без модификаторов, которые уже ставит редактор. Панель их не перехватывает. */
const HOST_PLAIN_CODES = new Set(["KeyV", "KeyH", "KeyF", "KeyA", "KeyR", "KeyO", "KeyL", "KeyT"]);
export type HostDrawTool = (typeof HOST_DRAW_TOOLS)[number];

export const TOOLBAR_ICON_KEYS = [
  "select", "hand", "scale", "frame", "section", "slice",
  "rect", "ellipse", "line", "arrow", "polygon", "star",
  "pen", "pencil", "text", "textArc",
  "image", "import", "undo", "redo",
  "actions", "comment", "resources",
] as const;

/** Порядок групп на панели. Пустые не рисуются. Незнакомая группа встаёт в конец. */
export const TOOLBAR_GROUP_ORDER = ["move", "frame", "shape", "pen", "text", "actions", "comment", "resources", "modes"] as const;

const CORE_ITEMS: readonly ToolbarItem[] = [
  { id: "select", group: "move", label: "Выделение", hint: "V", hotkey: { code: "KeyV" }, order: 10, icon: "select", kind: "tool", menu: "move" },
  { id: "hand", group: "move", label: "Рука", hint: "H / пробел", hotkey: { code: "KeyH" }, order: 20, icon: "hand", kind: "tool", menu: "move" },
  { id: "frame", group: "frame", label: "Фрейм", hint: "F", hotkey: { code: "KeyF" }, order: 10, editOnly: true, icon: "frame", kind: "tool", menu: "region" },
  { id: "section", group: "frame", label: "Секция", hint: "Shift+S", hotkey: { code: "KeyS", shift: true }, order: 20, editOnly: true, icon: "section", kind: "tool", menu: "region" },
  { id: "slice", group: "frame", label: "Срез", hint: "S", hotkey: { code: "KeyS" }, order: 30, editOnly: true, icon: "slice", kind: "tool", menu: "region" },
  { id: "rect", group: "shape", label: "Прямоугольник", hint: "R", hotkey: { code: "KeyR" }, order: 10, editOnly: true, icon: "rect", kind: "tool", menu: "shape" },
  { id: "line", group: "shape", label: "Линия", hint: "L", hotkey: { code: "KeyL" }, order: 20, editOnly: true, icon: "line", kind: "tool", menu: "shape" },
  { id: "arrow", group: "shape", label: "Стрелка", hint: "Shift+L", hotkey: { code: "KeyL", shift: true }, order: 30, editOnly: true, icon: "arrow", kind: "tool", menu: "shape" },
  { id: "ellipse", group: "shape", label: "Эллипс", hint: "O", hotkey: { code: "KeyO" }, order: 40, editOnly: true, icon: "ellipse", kind: "tool", menu: "shape" },
  { id: "image", group: "shape", label: "Фото или видео", hint: "Ctrl+Shift+K", hotkey: { code: "KeyK", shift: true, mod: true }, order: 70, editOnly: true, icon: "image", kind: "action", menu: "shape" },
  { id: "text", group: "text", label: "Текст", hint: "T", hotkey: { code: "KeyT" }, order: 10, editOnly: true, icon: "text", kind: "tool", menu: "text" },
  { id: "actions", group: "actions", label: "Действия", hint: "Ctrl+K / Ctrl+/", hotkey: { code: "KeyK", mod: true }, order: 10, icon: "actions", kind: "action" },
  { id: "comment", group: "comment", label: "Комментарии", hint: "C", hotkey: { code: "KeyC" }, order: 10, icon: "comment", kind: "action" },
  { id: "resources", group: "resources", label: "Ресурсы", hint: "Shift+I", hotkey: { code: "KeyI", shift: true }, order: 10, icon: "resources", kind: "action" },
];

const CORE_IDS = new Set(CORE_ITEMS.map((item) => item.id));

export function isHostDrawTool(id: string): id is HostDrawTool {
  return (HOST_DRAW_TOOLS as readonly string[]).includes(id);
}

export function coreToolbarItems(): readonly ToolbarItem[] {
  return CORE_ITEMS;
}

type Slot = { token: number; item: ToolbarItem };

let seq = 0;
let slots: Slot[] = [];
let published: readonly ToolbarItem[] = [];
const listeners = new Set<() => void>();

function emit() {
  published = slots.map((slot) => slot.item);
  for (const fn of listeners) fn();
}

function normalize(raw: ToolbarItem): ToolbarItem | null {
  if (!raw || typeof raw.id !== "string" || !/^[A-Za-z0-9-]+$/.test(raw.id)) return null;
  if (typeof raw.label !== "string" || !raw.label.trim()) return null;
  if (raw.kind !== "tool" && raw.kind !== "action") return null;
  if (typeof raw.group !== "string" || !/^[A-Za-z0-9-]+$/.test(raw.group)) return null;
  const hotkey = raw.hotkey && typeof raw.hotkey.code === "string" && raw.hotkey.code
    ? { code: raw.hotkey.code, shift: Boolean(raw.hotkey.shift), alt: Boolean(raw.hotkey.alt), mod: Boolean(raw.hotkey.mod) }
    : undefined;
  return {
    id: raw.id,
    group: raw.group,
    label: raw.label.trim(),
    hint: raw.hint,
    hotkey,
    order: Number.isFinite(raw.order) ? raw.order : 0,
    editOnly: Boolean(raw.editOnly),
    icon: typeof raw.icon === "string" && raw.icon ? raw.icon : "rect",
    kind: raw.kind,
    menu: typeof raw.menu === "string" && /^[A-Za-z0-9-]+$/.test(raw.menu) ? raw.menu : undefined,
    run: typeof raw.run === "function" ? raw.run : undefined,
  };
}

/** Иконка выпадашки: активный инструмент меню, иначе последний сохранённый, иначе первый. */
export function shownMenuTool(active: string, stored: string, ids: readonly string[]): string {
  if (ids.includes(active)) return active;
  if (ids.includes(stored)) return stored;
  return ids[0] ?? "";
}

/** Пункты группы: одно меню собирается вместе, даже если между ними встанет чужая кнопка. */
export function layoutToolbarGroup(items: readonly ToolbarItem[]): ToolbarSlot[] {
  const seen = new Set<string>();
  const out: ToolbarSlot[] = [];
  for (const item of items) {
    if (!item.menu) {
      out.push({ kind: "item", item });
      continue;
    }
    if (seen.has(item.menu)) continue;
    seen.add(item.menu);
    out.push({ kind: "menu", id: item.menu, items: items.filter((other) => other.menu === item.menu) });
  }
  return out;
}

/** Хоткеи, которые слушает сама панель. Голые V/H/F/A/R/O/L/T остаются редактору. */
export function toolbarOwnHotkeys(items: readonly ToolbarItem[]): ToolbarItem[] {
  return items.filter((item) => {
    const hotkey = item.hotkey;
    if (!hotkey) return false;
    if (!hotkey.shift && !hotkey.alt && !hotkey.mod && HOST_PLAIN_CODES.has(hotkey.code)) return false;
    return true;
  });
}

/**
 * Добавляет или заменяет пункт с тем же id.
 * id ядра и пустой пункт не записываются, функция снятия тогда ничего не делает.
 * Снятие старой регистрации не удаляет пункт, если его уже заменили.
 */
export function registerToolbarItem(raw: ToolbarItem): () => void {
  const item = normalize(raw);
  if (!item || CORE_IDS.has(item.id)) return () => {};
  const token = ++seq;
  slots = [...slots.filter((slot) => slot.item.id !== item.id), { token, item }];
  emit();
  return () => {
    const next = slots.filter((slot) => slot.token !== token);
    if (next.length === slots.length) return;
    slots = next;
    emit();
  };
}

/** Снимок чужих пунктов. Ссылка меняется только при регистрации. */
export function listToolbarExtras(): readonly ToolbarItem[] {
  return published;
}

export function subscribeToolbar(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function assembleToolbar(extras: readonly ToolbarItem[], readOnly: boolean): ToolbarGroup[] {
  const extraOk = extras.filter((item) => item && !CORE_IDS.has(item.id));
  const all = [...CORE_ITEMS, ...extraOk].filter((item) => !readOnly || !item.editOnly);
  const byGroup = new Map<string, ToolbarItem[]>();
  for (const item of all) {
    const list = byGroup.get(item.group);
    if (list) list.push(item);
    else byGroup.set(item.group, [item]);
  }
  const known = TOOLBAR_GROUP_ORDER.filter((id) => byGroup.has(id));
  const rest = [...byGroup.keys()].filter((id) => !(TOOLBAR_GROUP_ORDER as readonly string[]).includes(id)).sort();
  return [...known, ...rest].map((id) => ({
    id,
    items: [...(byGroup.get(id) ?? [])].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id)),
  }));
}

/** Первый подходящий пункт. Неуказанный модификатор значит «выключен»: Shift+R не совпадает с R. */
export function matchToolbarHotkey(items: readonly ToolbarItem[], event: HotkeyInput): ToolbarItem | null {
  const hits = items.filter((item) => item.hotkey && hotkeyMatches(item.hotkey, event));
  if (!hits.length) return null;
  hits.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  return hits[0];
}

function hotkeyMatches(hotkey: ToolbarHotkey, event: HotkeyInput): boolean {
  if (hotkey.code !== event.code) return false;
  if (Boolean(hotkey.shift) !== Boolean(event.shiftKey)) return false;
  if (Boolean(hotkey.alt) !== Boolean(event.altKey)) return false;
  if (Boolean(hotkey.mod) !== Boolean(event.ctrlKey || event.metaKey)) return false;
  return true;
}
