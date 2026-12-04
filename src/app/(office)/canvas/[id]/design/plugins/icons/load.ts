"use client";

/**
 * Каталоги иконок офлайн. Каждый набор — отдельный чанк, import() только когда открыта его вкладка.
 * Пакеты: @iconify-json/lucide, mdi, tabler, ph. Из интернета в рантайме ничего не качаем.
 */
import type { IconSetFile } from "@/lib/canvas-design/plugins/icon-catalog";
import { iconifyToCatalog, type IconifySetJSON } from "@/lib/canvas-design/plugins/iconify-set";

export const ICON_SETS = [
  { id: "lucide", name: "Lucide" },
  { id: "mdi", name: "MDI" },
  { id: "tabler", name: "Tabler" },
  { id: "ph", name: "Phosphor" },
] as const;

export type IconSetId = (typeof ICON_SETS)[number]["id"];

const cache = new Map<IconSetId, Promise<IconSetFile | null>>();

function unwrap(mod: unknown): IconifySetJSON {
  const raw = mod && typeof mod === "object" && "default" in mod ? (mod as { default: IconifySetJSON }).default : (mod as IconifySetJSON);
  if (!raw?.icons) throw new Error("Каталог иконок не прочитался");
  return raw;
}

async function importRaw(id: IconSetId): Promise<IconifySetJSON> {
  if (id === "mdi") return unwrap(await import("@iconify-json/mdi/icons.json"));
  if (id === "tabler") return unwrap(await import("@iconify-json/tabler/icons.json"));
  if (id === "ph") return unwrap(await import("@iconify-json/ph/icons.json"));
  return unwrap(await import("@iconify-json/lucide/icons.json"));
}

export function loadIconCatalog(id: IconSetId): Promise<IconSetFile | null> {
  const hit = cache.get(id);
  if (hit) return hit;
  const pending = importRaw(id)
    .then((raw) => iconifyToCatalog(raw))
    .catch((e: unknown) => {
      cache.delete(id);
      throw e instanceof Error ? e : new Error("Набор иконок не открылся");
    });
  cache.set(id, pending);
  return pending;
}

export function listIconNames(data: IconSetFile): string[] {
  return [...Object.keys(data.icons), ...Object.keys(data.aliases ?? {})].sort();
}

export function iconBody(data: IconSetFile, name: string): string | null {
  if (data.icons[name]) return data.icons[name];
  const parent = data.aliases?.[name];
  return parent ? data.icons[parent] ?? null : null;
}

export function iconViewBox(data: IconSetFile): { x: number; y: number; w: number; h: number } {
  return { x: 0, y: 0, w: data.width || 24, h: data.height || 24 };
}

/** Почему набор нельзя открыть. null — набор есть в сборке и грузится по вкладке. */
export function emptySetReason(id: IconSetId): string | null {
  return ICON_SETS.some((set) => set.id === id) ? null : "Неизвестный набор";
}
