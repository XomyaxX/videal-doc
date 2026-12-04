/**
 * Каркас окна «Ресурсы»: плагины, компоненты, ассеты.
 * Потоки D и B добавляют пункты через registerResource и не правят панель.
 * Кнопка на доке — ядро (id resources). Этот модуль документ не пишет.
 */

export type ResourceTab = "plugins" | "components" | "assets";

export const RESOURCE_TABS: readonly { id: ResourceTab; label: string }[] = [
  { id: "plugins", label: "Плагины" },
  { id: "components", label: "Компоненты" },
  { id: "assets", label: "Ассеты" },
];

const TAB_IDS = new Set<string>(RESOURCE_TABS.map((tab) => tab.id));

export type ResourceEntry = {
  id: string;
  label: string;
  tab: ResourceTab;
  hint?: string;
  keywords?: string;
  run?: () => void;
};

export type ChordEvent = {
  code: string;
  shiftKey: boolean;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
};

/** Shift+I. Ctrl, Cmd и Alt не подходят. */
export function resourcesChord(event: ChordEvent): boolean {
  if (event.altKey || event.ctrlKey || event.metaKey || !event.shiftKey) return false;
  return event.code === "KeyI";
}

/** Пункты одной вкладки. Пустой запрос показывает все на ней. Регистр не важен. */
export function searchResources(items: readonly ResourceEntry[], tab: ResourceTab, query: string): ResourceEntry[] {
  const q = query.trim().toLowerCase();
  const list = items.filter((item) => item.tab === tab && (!q || haystack(item).includes(q)));
  return list.sort((a, b) => a.label.localeCompare(b.label, "ru") || a.id.localeCompare(b.id));
}

function haystack(item: ResourceEntry): string {
  return `${item.label} ${item.keywords ?? ""} ${item.hint ?? ""}`.toLowerCase();
}

type Slot = { token: number; item: ResourceEntry };

let seq = 0;
let slots: Slot[] = [];
let published: readonly ResourceEntry[] = [];
const listListeners = new Set<() => void>();

let panelOpen = false;
let panelSession = 0;
let panelSnap = { open: false, session: 0 };
const panelListeners = new Set<() => void>();

function emitList() {
  published = slots.map((slot) => slot.item);
  for (const fn of listListeners) fn();
}

function emitPanel() {
  panelSnap = { open: panelOpen, session: panelSession };
  for (const fn of panelListeners) fn();
}

function normalize(raw: ResourceEntry): ResourceEntry | null {
  if (!raw || typeof raw.id !== "string" || !/^[A-Za-z0-9-]+$/.test(raw.id)) return null;
  if (typeof raw.label !== "string" || !raw.label.trim()) return null;
  if (!TAB_IDS.has(raw.tab)) return null;
  return {
    id: raw.id,
    label: raw.label.trim(),
    tab: raw.tab,
    hint: typeof raw.hint === "string" ? raw.hint : undefined,
    keywords: typeof raw.keywords === "string" ? raw.keywords : undefined,
    run: typeof raw.run === "function" ? raw.run : undefined,
  };
}

/** Добавляет или заменяет ресурс с тем же id. Пустой пункт и чужая вкладка не записываются. */
export function registerResource(raw: ResourceEntry): () => void {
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

export function listResources(): readonly ResourceEntry[] {
  return published;
}

export function subscribeResources(fn: () => void): () => void {
  listListeners.add(fn);
  return () => {
    listListeners.delete(fn);
  };
}

export function resourcesPanelSnapshot(): { open: boolean; session: number } {
  return panelSnap;
}

export function subscribeResourcesPanel(fn: () => void): () => void {
  panelListeners.add(fn);
  return () => {
    panelListeners.delete(fn);
  };
}

export function setResourcesPanel(next: boolean): void {
  if (panelOpen === next) return;
  panelOpen = next;
  if (next) panelSession += 1;
  emitPanel();
}

export function toggleResourcesPanel(): void {
  setResourcesPanel(!panelOpen);
}
