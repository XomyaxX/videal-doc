/**
 * Каркас окна «Действия»: поиск команд и плагинов.
 * Поток D добавляет пункты через registerAction и не правит панель.
 * Кнопка на доке — ядро (id actions). Этот модуль документ не пишет.
 */

export type ActionCommand = {
  id: string;
  label: string;
  /** «Команды», «Плагины» или своя подпись. Пустая группа показывается как «Команды». */
  group?: string;
  hint?: string;
  /** Дополнительные слова для поиска. */
  keywords?: string;
  run?: () => void;
};

export type ChordEvent = {
  code: string;
  key?: string;
  shiftKey: boolean;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
};

const GROUP_FALLBACK = "Команды";

/** Ctrl+K или Ctrl+/. Shift и Alt не подходят: Ctrl+Shift+K — это фото. */
export function actionsChord(event: ChordEvent): "k" | "slash" | null {
  if (event.altKey || event.shiftKey) return null;
  if (!(event.ctrlKey || event.metaKey)) return null;
  if (event.code === "KeyK") return "k";
  if (event.code === "Slash" || event.code === "NumpadDivide" || event.key === "/") return "slash";
  return null;
}

/** Пустой запрос возвращает все пункты. Регистр не важен. */
export function searchActions(items: readonly ActionCommand[], query: string): ActionCommand[] {
  const q = query.trim().toLowerCase();
  const list = q
    ? items.filter((item) => haystack(item).includes(q))
    : [...items];
  return list.sort((a, b) =>
    groupOf(a).localeCompare(groupOf(b), "ru") || a.label.localeCompare(b.label, "ru") || a.id.localeCompare(b.id));
}

export function groupOf(item: ActionCommand): string {
  const name = item.group?.trim();
  return name || GROUP_FALLBACK;
}

function haystack(item: ActionCommand): string {
  return `${item.label} ${groupOf(item)} ${item.keywords ?? ""} ${item.hint ?? ""}`.toLowerCase();
}

type Slot = { token: number; item: ActionCommand };

let seq = 0;
let slots: Slot[] = [];
let published: readonly ActionCommand[] = [];
const listListeners = new Set<() => void>();

let paletteOpen = false;
let paletteSession = 0;
let paletteSnap = { open: false, session: 0 };
const paletteListeners = new Set<() => void>();

function emitList() {
  published = slots.map((slot) => slot.item);
  for (const fn of listListeners) fn();
}

function emitPalette() {
  paletteSnap = { open: paletteOpen, session: paletteSession };
  for (const fn of paletteListeners) fn();
}

function normalize(raw: ActionCommand): ActionCommand | null {
  if (!raw || typeof raw.id !== "string" || !/^[A-Za-z0-9-]+$/.test(raw.id)) return null;
  if (typeof raw.label !== "string" || !raw.label.trim()) return null;
  const group = typeof raw.group === "string" && raw.group.trim() ? raw.group.trim() : undefined;
  return {
    id: raw.id,
    label: raw.label.trim(),
    group,
    hint: typeof raw.hint === "string" ? raw.hint : undefined,
    keywords: typeof raw.keywords === "string" ? raw.keywords : undefined,
    run: typeof raw.run === "function" ? raw.run : undefined,
  };
}

/** Добавляет или заменяет команду с тем же id. Пустой пункт не записывается. */
export function registerAction(raw: ActionCommand): () => void {
  const item = normalize(raw);
  if (!item) return () => {};
  const token = ++seq;
  slots = [...slots.filter((slot) => slot.item.id !== item.id), { token, item }];
  emitList();
  return () => {
    const next = slots.filter((slot) => slot.token !== token);
    if (next.length === slots.length) return;
    slots = next;
    emitList();
  };
}

/** Снимок команд. Ссылка меняется только при регистрации. */
export function listActions(): readonly ActionCommand[] {
  return published;
}

export function subscribeActions(fn: () => void): () => void {
  listListeners.add(fn);
  return () => {
    listListeners.delete(fn);
  };
}

/** Снимок окна. Ссылка меняется только при открытии и закрытии. */
export function actionsPaletteSnapshot(): { open: boolean; session: number } {
  return paletteSnap;
}

export function subscribeActionsPalette(fn: () => void): () => void {
  paletteListeners.add(fn);
  return () => {
    paletteListeners.delete(fn);
  };
}

export function setActionsPalette(next: boolean): void {
  if (paletteOpen === next) return;
  paletteOpen = next;
  if (next) paletteSession += 1;
  emitPalette();
}

export function toggleActionsPalette(): void {
  setActionsPalette(!paletteOpen);
}
