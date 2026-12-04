/**
 * Каталог Iconify JSON → наш снимок: тела SVG и псевдонимы строкой.
 * Скрытые имена не попадают в список. Сеть не используется.
 */
import type { IconSetFile } from "./icon-catalog";

export type IconifySetJSON = {
  prefix?: string;
  width?: number;
  height?: number;
  icons?: Record<string, { body?: string; hidden?: boolean } | undefined>;
  aliases?: Record<string, { parent?: string; hidden?: boolean } | undefined>;
};

function rootName(raw: IconifySetJSON, name: string, seen: Set<string>): string | null {
  const icon = raw.icons?.[name];
  if (icon && !icon.hidden && icon.body) return name;
  if (seen.has(name)) return null;
  seen.add(name);
  const alias = raw.aliases?.[name];
  if (!alias || alias.hidden || !alias.parent) return null;
  return rootName(raw, alias.parent, seen);
}

/** Тела как в пакете. Псевдоним смотрит сразу на иконку с телом, даже если цепочка длиннее. */
export function iconifyToCatalog(raw: IconifySetJSON): IconSetFile {
  const icons: Record<string, string> = {};
  for (const [name, icon] of Object.entries(raw.icons ?? {})) {
    if (!icon || icon.hidden || !icon.body) continue;
    icons[name] = icon.body;
  }
  const aliases: Record<string, string> = {};
  for (const name of Object.keys(raw.aliases ?? {})) {
    const parent = rootName(raw, name, new Set());
    if (parent && parent !== name && icons[parent]) aliases[name] = parent;
  }
  return {
    prefix: raw.prefix || "",
    width: raw.width && raw.width > 0 ? raw.width : 24,
    height: raw.height && raw.height > 0 ? raw.height : 24,
    icons,
    aliases,
  };
}
