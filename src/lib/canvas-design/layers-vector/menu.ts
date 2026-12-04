/**
 * Меню по правой кнопке: состав как в Figma, ход стрелок и горячие клавиши.
 * «Собрать кодом», «Добавить движение» и виджеты не входят.
 * Обрезки и замены картинки нет — это другой поток.
 * Автолейаут, компонент и плагины серые, пока поток B или D не вызовет registerMenuAction.
 */

import { absMatrix, apply, childrenOf, invert, type NodeIndex } from "@/lib/canvas-ydoc";

export type MenuAction =
  | "copy"
  | "pasteHere"
  | "pasteReplace"
  | "copyPng"
  | "copySvg"
  | "copyCss"
  | "copyProps"
  | "pasteProps"
  | "duplicate"
  | "delete"
  | "selectLayer"
  | "front"
  | "back"
  | "forward"
  | "backward"
  | "group"
  | "ungroup"
  | "frame"
  | "flatten"
  | "outline"
  | "mask"
  | "bool-union"
  | "bool-subtract"
  | "bool-intersect"
  | "bool-exclude"
  | "autoLayout"
  | "component"
  | "componentOp"
  | "plugin"
  | "hide"
  | "lock"
  | "flipH"
  | "flipV"
  | "rename"
  | "toggleUi"
  | "zoomFit"
  | "selectAll";

export type MenuItem = {
  id: string;
  label: string;
  shortcut?: string;
  action?: MenuAction;
  enabled: boolean;
  danger?: boolean;
  separatorBefore?: boolean;
  /** Узел «Выбрать слой», id плагина или операция компонента (instance|master|detach|reset). */
  targetId?: string;
  children?: MenuItem[];
};

export type MenuFeatures = { flip: boolean; mask: boolean; boolean: boolean };

export const MENU_FEATURES_OFF: MenuFeatures = { flip: false, mask: false, boolean: false };

/** Тот же ключ, что CLIP_KEY в DesignHost. */
export const DESIGN_CLIP_KEY = "vd-design-clipboard";

export const DESIGN_PROPS_KEY = "vd-design-props";

export type MenuNode = {
  type: string;
  parentId: string | null;
  visible?: boolean;
  locked?: boolean;
};

export type StackItem = { id: string; name: string };

export type MenuExtensions = {
  autoLayout: boolean;
  component: boolean;
  plugins: { id: string; label: string }[];
  /** QA P2-9: операции над компонентом/экземпляром (поток B), как кнопки инспектора. */
  componentOps?: boolean;
};

export const NO_EXTENSIONS: MenuExtensions = { autoLayout: false, component: false, plugins: [] };

export type ComponentKind = "component" | "instance" | null;

export type MenuContext = {
  canEdit: boolean;
  count: number;
  sameParent: boolean;
  hasGroup: boolean;
  allHidden: boolean;
  allLocked: boolean;
  hasPaste: boolean;
  hasProps: boolean;
  hasStroke: boolean;
  allMask: boolean;
  allBoolean: boolean;
  /** Один выделенный узел — компонент или экземпляр (для пунктов «Экземпляр», «К мастеру», «Отвязать»). */
  componentKind?: ComponentKind;
  features: MenuFeatures;
  place: "selection" | "canvas";
  stack: StackItem[];
  extensions: MenuExtensions;
};

export function selectionMenuContext(
  nodes: MenuNode[],
  opts: { canEdit: boolean; hasPaste: boolean; features?: MenuFeatures },
): MenuContext {
  const list = nodes.filter((n) => n.type !== "page");
  const parent = list[0]?.parentId ?? null;
  return {
    canEdit: opts.canEdit,
    count: list.length,
    sameParent: list.length > 0 && list.every((n) => n.parentId === parent),
    hasGroup: list.some((n) => n.type === "group"),
    allHidden: list.length > 0 && list.every((n) => n.visible === false),
    allLocked: list.length > 0 && list.every((n) => n.locked === true),
    hasPaste: opts.hasPaste,
    hasProps: false,
    hasStroke: false,
    allMask: list.length > 0 && list.every((n) => n.type === "mask"),
    allBoolean: list.length > 0 && list.every((n) => n.type === "boolean"),
    features: opts.features ?? MENU_FEATURES_OFF,
    place: "selection",
    stack: [],
    extensions: NO_EXTENSIONS,
  };
}

function leaf(
  id: string,
  label: string,
  action: MenuAction,
  enabled: boolean,
  extra: Partial<MenuItem> = {},
): MenuItem {
  return { id, label, action, enabled, ...extra };
}

/** Объекты под точкой, сверху вниз. Попадание — в локальный прямоугольник, не в осевую рамку. */
export function layersAtPoint(ix: NodeIndex, pageId: string, pt: { x: number; y: number }): StackItem[] {
  const order: { id: string; name: string; w: number; h: number }[] = [];
  const walk = (id: string) => {
    for (const c of childrenOf(ix, id)) {
      if (c.visible !== false && c.type !== "page") order.push({ id: c.id, name: c.name || c.type, w: c.w, h: c.h });
      walk(c.id);
    }
  };
  walk(pageId);
  const hit: StackItem[] = [];
  for (let i = order.length - 1; i >= 0; i--) {
    const n = order[i];
    const p = apply(invert(absMatrix(ix, n.id)), pt);
    if (p.x >= -0.5 && p.y >= -0.5 && p.x <= n.w + 0.5 && p.y <= n.h + 0.5) hit.push({ id: n.id, name: n.name });
  }
  return hit;
}

type MenuInvoke = (ctx: { ids: string[] }) => void;

const bag: {
  autoLayout: MenuInvoke | null;
  component: MenuInvoke | null;
  componentOp: ((args: { ids: string[]; op: string }) => void) | null;
  plugins: { id: string; label: string; run: MenuInvoke }[];
} = { autoLayout: null, component: null, componentOp: null, plugins: [] };

/** QA P2-9: «Экземпляр», «К мастеру», «Отвязать», «Сбросить» из меню — тот же код, что кнопки инспектора. */
export function registerComponentOps(handler: (args: { ids: string[]; op: string }) => void): () => void {
  bag.componentOp = handler;
  return () => {
    if (bag.componentOp === handler) bag.componentOp = null;
  };
}

/**
 * Точка расширения для потоков B и D.
 * id: `auto-layout`, `component`, `plugin:<имя>`.
 * Возвращает снятие регистрации.
 */
export function registerMenuAction(id: string, handler: MenuInvoke, label?: string): () => void {
  if (id === "auto-layout") {
    bag.autoLayout = handler;
    return () => {
      if (bag.autoLayout === handler) bag.autoLayout = null;
    };
  }
  if (id === "component") {
    bag.component = handler;
    return () => {
      if (bag.component === handler) bag.component = null;
    };
  }
  if (id.startsWith("plugin:")) {
    const item = { id, label: label || "Плагин", run: handler };
    bag.plugins.push(item);
    return () => {
      const i = bag.plugins.indexOf(item);
      if (i >= 0) bag.plugins.splice(i, 1);
    };
  }
  return () => {};
}

export function extensionFlags(): MenuExtensions {
  return {
    autoLayout: bag.autoLayout != null,
    component: bag.component != null,
    plugins: bag.plugins.map((p) => ({ id: p.id, label: p.label })),
    componentOps: bag.componentOp != null,
  };
}

export function invokeExtension(id: string, ids: string[]) {
  if (id === "auto-layout") bag.autoLayout?.({ ids });
  else if (id === "component") bag.component?.({ ids });
  else if (id.startsWith("component:")) bag.componentOp?.({ ids, op: id.slice(10) });
  else bag.plugins.find((p) => p.id === id)?.run({ ids });
}

function canvasMenu(ctx: MenuContext): MenuItem[] {
  const items: MenuItem[] = [];
  if (ctx.canEdit) items.push(leaf("pasteHere", "Вставить сюда", "pasteHere", ctx.hasPaste));
  items.push(
    leaf("toggleUi", "Показать/скрыть интерфейс", "toggleUi", true, { shortcut: "Ctrl+\\", separatorBefore: ctx.canEdit }),
    leaf("zoomFit", "Подогнать по размеру", "zoomFit", true, { shortcut: "Shift+1" }),
    leaf("selectAll", "Выделить всё", "selectAll", true, { shortcut: "Ctrl+A" }),
  );
  return items;
}

/** Пункты меню. У зрителя на объекте — только «Копировать». */
function componentItems(ctx: MenuContext, ext: MenuExtensions): MenuItem[] {
  if (ctx.count !== 1 || !ctx.componentKind) return [];
  const on = Boolean(ext.componentOps);
  const op = (id: string, label: string, shortcut?: string): MenuItem =>
    leaf(`component-${id}`, label, "componentOp", on, { targetId: `component:${id}`, ...(shortcut ? { shortcut } : {}) });
  if (ctx.componentKind === "component") return [op("instance", "Создать экземпляр"), op("variant", "Добавить вариант")];
  return [op("master", "К мастеру"), op("detach", "Отвязать экземпляр", "Ctrl+Alt+B"), op("reset", "Сбросить переопределения")];
}

export function buildMenu(ctx: MenuContext): MenuItem[] {
  if (ctx.place === "canvas") return canvasMenu(ctx);
  if (!ctx.canEdit) {
    if (!ctx.count) return [];
    return [leaf("copy", "Копировать", "copy", true, { shortcut: "Ctrl+C" })];
  }
  const one = ctx.count >= 1;
  const many = ctx.count >= 2 && ctx.sameParent;
  const boolOn = ctx.features.boolean && many;
  const maskOn = ctx.features.mask && (ctx.allMask || many);
  const flatOn = ctx.features.boolean && ctx.allBoolean;
  const ext = ctx.extensions ?? NO_EXTENSIONS;
  const asKids: MenuItem[] = [
    leaf("copyPng", "Копировать как PNG", "copyPng", one),
    leaf("copySvg", "Копировать как SVG", "copySvg", one),
    leaf("copyCss", "Копировать как CSS", "copyCss", one),
    leaf("copyProps", "Копировать свойства", "copyProps", one, { shortcut: "Ctrl+Alt+C" }),
    leaf("pasteProps", "Вставить свойства", "pasteProps", ctx.hasProps && one, { shortcut: "Ctrl+Alt+V" }),
  ];
  const stackKids: MenuItem[] = ctx.stack.length
    ? ctx.stack.map((s) => leaf(`layer-${s.id}`, s.name, "selectLayer", true, { targetId: s.id }))
    : [leaf("layer-none", "Нет слоёв", "selectLayer", false)];
  const pluginKids: MenuItem[] = ext.plugins.length
    ? ext.plugins.map((p) => leaf(p.id, p.label, "plugin", true, { targetId: p.id }))
    : [leaf("plugin-none", "Нет плагинов", "plugin", false)];
  return [
    leaf("copy", "Копировать", "copy", one, { shortcut: "Ctrl+C" }),
    leaf("pasteHere", "Вставить сюда", "pasteHere", ctx.hasPaste),
    leaf("pasteReplace", "Вставить с заменой", "pasteReplace", ctx.hasPaste && one, { shortcut: "Ctrl+Shift+R" }),
    { id: "copyAs", label: "Копировать/вставить как", enabled: asKids.some((k) => k.enabled), children: asKids },
    { id: "selectLayer", label: "Выбрать слой", enabled: ctx.stack.length > 0, separatorBefore: true, children: stackKids },
    leaf("front", "На передний план", "front", one, { shortcut: "]" }),
    leaf("back", "На задний план", "back", one, { shortcut: "[" }),
    leaf("forward", "Переместить вперёд", "forward", one, { shortcut: "Ctrl+]" }),
    leaf("backward", "Переместить назад", "backward", one, { shortcut: "Ctrl+[" }),
    leaf("group", "Сгруппировать", "group", many, { shortcut: "Ctrl+G", separatorBefore: true }),
    leaf("ungroup", "Разгруппировать", "ungroup", ctx.hasGroup, { shortcut: "Ctrl+Shift+G" }),
    leaf("frame", "Обернуть во фрейм", "frame", one && ctx.sameParent, { shortcut: "Ctrl+Alt+G" }),
    leaf("flatten", "Сплющить", "flatten", flatOn, { shortcut: "Alt+Shift+F" }),
    leaf("outline", "Обводку в контур", "outline", one && ctx.hasStroke, { shortcut: "Ctrl+Alt+O" }),
    leaf("mask", ctx.allMask ? "Снять маску" : "Использовать как маску", "mask", maskOn, { shortcut: "Ctrl+Alt+M" }),
    {
      id: "boolean",
      label: "Булевы операции",
      enabled: boolOn,
      children: [
        leaf("bool-union", "Объединение", "bool-union", boolOn),
        leaf("bool-subtract", "Вычитание", "bool-subtract", boolOn),
        leaf("bool-intersect", "Пересечение", "bool-intersect", boolOn),
        leaf("bool-exclude", "Исключение", "bool-exclude", boolOn),
      ],
    },
    leaf("autoLayout", "Добавить автолейаут", "autoLayout", ext.autoLayout && one, { shortcut: "Shift+A", separatorBefore: true }),
    leaf("component", "Создать компонент", "component", ext.component && one && ctx.componentKind !== "instance", { shortcut: "Ctrl+Alt+K" }),
    ...componentItems(ctx, ext),
    { id: "plugins", label: "Плагины", enabled: ext.plugins.length > 0, children: pluginKids },
    leaf("hide", "Показать/скрыть", "hide", one, { shortcut: "Ctrl+Shift+H", separatorBefore: true }),
    leaf("lock", "Закрепить/открепить", "lock", one, { shortcut: "Ctrl+Shift+L" }),
    leaf("flipH", "Отразить по горизонтали", "flipH", ctx.features.flip && one, { shortcut: "Shift+H", separatorBefore: true }),
    leaf("flipV", "Отразить по вертикали", "flipV", ctx.features.flip && one, { shortcut: "Shift+V" }),
    leaf("duplicate", "Дублировать", "duplicate", one, { shortcut: "Ctrl+D", separatorBefore: true }),
    leaf("delete", "Удалить", "delete", one, { shortcut: "Delete", danger: true }),
    leaf("rename", "Переименовать", "rename", ctx.count === 1, { shortcut: "F2" }),
  ];
}

export type MenuFocus = { row: number; sub: number | null };

export type MenuKeyResult =
  | { kind: "focus"; focus: MenuFocus }
  | { kind: "run"; action: MenuAction; targetId?: string }
  | { kind: "close" }
  | { kind: "none" };

function rowEnabled(it: MenuItem | undefined): boolean {
  if (!it) return false;
  if (it.children?.length) return it.enabled && it.children.some((c) => c.enabled);
  return it.enabled;
}

function step(len: number, from: number, dir: 1 | -1, ok: (i: number) => boolean): number {
  if (!len) return 0;
  for (let n = 1; n <= len; n++) {
    const i = (from + dir * n + len * n) % len;
    if (ok(i)) return i;
  }
  return from;
}

export function initialFocus(items: MenuItem[]): MenuFocus {
  const row = items.findIndex((it) => rowEnabled(it));
  return { row: row < 0 ? 0 : row, sub: null };
}

/** Esc закрывает (из подменю — сначала подменю). Стрелки ходят по доступным пунктам. */
export function menuKey(items: MenuItem[], focus: MenuFocus, key: string): MenuKeyResult {
  if (key === "Escape") {
    if (focus.sub !== null) return { kind: "focus", focus: { row: focus.row, sub: null } };
    return { kind: "close" };
  }
  if (!items.length) return { kind: "none" };
  const row = items[focus.row] ?? items[0];
  const kids = row.children;
  if (key === "ArrowDown" || key === "ArrowUp") {
    const dir: 1 | -1 = key === "ArrowDown" ? 1 : -1;
    if (focus.sub !== null && kids?.length) {
      const sub = step(kids.length, focus.sub, dir, (i) => kids[i].enabled);
      return { kind: "focus", focus: { row: focus.row, sub } };
    }
    const next = step(items.length, focus.row, dir, (i) => rowEnabled(items[i]));
    return { kind: "focus", focus: { row: next, sub: null } };
  }
  if (key === "ArrowRight") {
    if (!kids?.length || !rowEnabled(row)) return { kind: "none" };
    const sub = kids.findIndex((c) => c.enabled);
    return { kind: "focus", focus: { row: focus.row, sub: sub < 0 ? 0 : sub } };
  }
  if (key === "ArrowLeft") {
    if (focus.sub === null) return { kind: "none" };
    return { kind: "focus", focus: { row: focus.row, sub: null } };
  }
  if (key === "Enter") {
    if (focus.sub !== null && kids) {
      const c = kids[focus.sub];
      if (c?.enabled && c.action) return c.targetId ? { kind: "run", action: c.action, targetId: c.targetId } : { kind: "run", action: c.action };
      return { kind: "none" };
    }
    if (kids?.length && rowEnabled(row)) {
      const sub = kids.findIndex((c) => c.enabled);
      return { kind: "focus", focus: { row: focus.row, sub: sub < 0 ? 0 : sub } };
    }
    if (row.enabled && row.action) return row.targetId ? { kind: "run", action: row.action, targetId: row.targetId } : { kind: "run", action: row.action };
  }
  return { kind: "none" };
}

export type HotkeyLike = { ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean; code: string };

/** Горячие клавиши пунктов. Ctrl+E оставлен у «Сплющить» вместе с Alt+Shift+F. */
export function hotkeyAction(e: HotkeyLike): MenuAction | null {
  const mod = e.ctrlKey || e.metaKey;
  const alt = e.altKey;
  const shift = e.shiftKey;
  const code = e.code;
  if (mod && alt && !shift && code === "KeyM") return "mask";
  if (mod && alt && !shift && code === "KeyG") return "frame";
  if (mod && alt && !shift && code === "KeyO") return "outline";
  if (mod && alt && !shift && code === "KeyC") return "copyProps";
  if (mod && alt && !shift && code === "KeyV") return "pasteProps";
  if (mod && alt && !shift && code === "KeyK") return "component";
  if (mod && shift && !alt && code === "KeyR") return "pasteReplace";
  if (mod && shift && !alt && code === "KeyH") return "hide";
  if (mod && shift && !alt && code === "KeyL") return "lock";
  if (mod && !shift && !alt && code === "KeyE") return "flatten";
  if (mod && !shift && !alt && (code === "Backslash" || code === "IntlBackslash")) return "toggleUi";
  if (!mod && alt && shift && code === "KeyF") return "flatten";
  if (!mod && !alt && shift && code === "KeyH") return "flipH";
  if (!mod && !alt && shift && code === "KeyV") return "flipV";
  if (!mod && !alt && shift && code === "KeyA") return "autoLayout";
  return null;
}
