export const RECENT_FONTS_KEY = "vd-canvas-recent-fonts";
export const RECENT_FONTS_LIMIT = 8;

export function pushRecentFont(list: string[], family: string, limit = RECENT_FONTS_LIMIT): string[] {
  const name = family.trim();
  if (!name) return list.slice(0, limit);
  return [name, ...list.filter((x) => x.toLowerCase() !== name.toLowerCase())].slice(0, limit);
}

export function readRecentFonts(storage: { getItem(key: string): string | null } | null): string[] {
  if (!storage) return [];
  try {
    const raw = JSON.parse(storage.getItem(RECENT_FONTS_KEY) || "[]");
    if (!Array.isArray(raw)) return [];
    return raw.filter((x): x is string => typeof x === "string" && x.trim().length > 0).slice(0, RECENT_FONTS_LIMIT);
  } catch {
    return [];
  }
}

export function writeRecentFonts(storage: { setItem(key: string, value: string): void } | null, list: string[]) {
  storage?.setItem(RECENT_FONTS_KEY, JSON.stringify(list.slice(0, RECENT_FONTS_LIMIT)));
}
