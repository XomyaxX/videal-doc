/**
 * Команды плагинов для нижней панели потока C.
 * В этой ветке нет toolbar-api.ts, actions-search.ts и resources-panel.ts.
 * Свою панель не рисуем. Форма пунктов совпадает с контрактом C:
 * registerToolbarItem, registerAction, registerResource.
 * id ядра не занимаем. Кнопку «Ресурсы» C рисует сам (id resources, Shift+I).
 */
import { PLUGIN_META } from "./catalog";

export const CORE_TOOLBAR_IDS = [
  "select", "hand", "frame", "section", "slice",
  "rect", "line", "arrow", "ellipse", "image",
  "text", "actions", "comment", "resources",
] as const;

export type PluginToolbarItem = {
  id: string;
  group: string;
  label: string;
  hint?: string;
  /** Не задаём: голые V/H/F/A/R/O/L/T и Shift+I уже у ядра C. */
  hotkey?: { code: string; shift?: boolean; alt?: boolean; mod?: boolean };
  order: number;
  editOnly?: boolean;
  icon: string;
  kind: "tool" | "action";
  menu?: string;
  run?: () => void;
};

export type PluginAction = {
  id: string;
  label: string;
  group?: string;
  hint?: string;
  keywords?: string;
  run?: () => void;
};

export type PluginResource = {
  id: string;
  label: string;
  tab: "plugins";
  hint?: string;
  keywords?: string;
  run?: () => void;
};

const ID_OK = /^[A-Za-z0-9-]+$/;

export function pluginToolbarItems(openPlugin: (id: string) => void): PluginToolbarItem[] {
  return [
    {
      id: "text-arc",
      group: "text",
      menu: "text",
      label: "Текст по дуге",
      order: 20,
      editOnly: true,
      icon: "textArc",
      kind: "tool",
      run: () => openPlugin("arc"),
    },
  ];
}

function described(openPlugin: (id: string) => void) {
  return PLUGIN_META.map((plugin) => ({
    id: plugin.id,
    label: plugin.name,
    hint: plugin.blurb,
    keywords: `${plugin.keywords ?? ""} ${plugin.blurb}`.trim(),
    run: () => openPlugin(plugin.id),
  }));
}

export function pluginActions(openPlugin: (id: string) => void): PluginAction[] {
  return described(openPlugin).map((item) => ({ ...item, group: "Плагины" }));
}

export function pluginResources(openPlugin: (id: string) => void): PluginResource[] {
  return described(openPlugin).map((item) => ({ ...item, tab: "plugins" as const }));
}

export function installPluginCommands(opts: {
  registerToolbarItem: (item: PluginToolbarItem) => () => void;
  registerAction: (item: PluginAction) => () => void;
  registerResource: (item: PluginResource) => () => void;
  openPlugin: (id: string) => void;
}): () => void {
  const stops = [
    ...pluginToolbarItems(opts.openPlugin).map((item) => opts.registerToolbarItem(item)),
    ...pluginActions(opts.openPlugin).map((item) => opts.registerAction(item)),
    ...pluginResources(opts.openPlugin).map((item) => opts.registerResource(item)),
  ];
  return () => {
    for (const stop of stops) stop();
  };
}

export function commandIdsOk(ids: string[]): boolean {
  return ids.every((id) => ID_OK.test(id) && !CORE_TOOLBAR_IDS.includes(id as (typeof CORE_TOOLBAR_IDS)[number]));
}
