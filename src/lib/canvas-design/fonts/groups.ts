export const GROUP_TITLES = {
  recent: "Недавние",
  org: "Организации",
  builtin: "Встроенные",
} as const;

export type FontGroupId = keyof typeof GROUP_TITLES;

export type PickerItem = { family: string; group: FontGroupId; category: string };

export function buildPicker(opts: {
  recent: string[];
  org: { family: string; category: string }[];
  builtin: { family: string; category: string }[];
  bundled: { family: string; category: string }[];
  query: string;
}): { id: FontGroupId; title: string; items: PickerItem[] }[] {
  const q = opts.query.trim().toLowerCase();
  const orgNames = new Set(opts.org.map((f) => f.family.toLowerCase()));
  const orgItems = dedupe(opts.org).map((f) => ({ family: f.family, group: "org" as const, category: f.category }));
  orgItems.sort((a, b) => a.family.localeCompare(b.family, "ru"));
  const seen = new Set<string>();
  const builtinItems: PickerItem[] = [];
  for (const f of [...opts.bundled, ...opts.builtin]) {
    const key = f.family.toLowerCase();
    if (orgNames.has(key) || seen.has(key)) continue;
    seen.add(key);
    builtinItems.push({ family: f.family, group: "builtin", category: f.category });
  }
  builtinItems.sort((a, b) => a.family.localeCompare(b.family, "ru"));
  const known = new Map<string, PickerItem>();
  for (const item of [...orgItems, ...builtinItems]) known.set(item.family.toLowerCase(), item);
  const recentItems: PickerItem[] = [];
  for (const name of opts.recent) {
    const src = known.get(name.toLowerCase());
    if (!src || recentItems.some((i) => i.family.toLowerCase() === src.family.toLowerCase())) continue;
    recentItems.push({ family: src.family, group: "recent", category: src.category });
  }
  const match = (items: PickerItem[]) => items.filter((i) => !q || i.family.toLowerCase().includes(q));
  return (["recent", "org", "builtin"] as const)
    .map((id) => ({
      id,
      title: GROUP_TITLES[id],
      items: match(id === "recent" ? recentItems : id === "org" ? orgItems : builtinItems),
    }))
    .filter((g) => g.items.length > 0);
}

function dedupe<T extends { family: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    const key = item.family.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}
