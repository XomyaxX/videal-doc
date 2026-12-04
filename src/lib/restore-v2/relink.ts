// Возврат v2: перепривязка путей в возвращаемых .blend «где файл окажется на сервере» (bpy, как в ядре: относительные //…).
import { alreadyPortable, dirOfRel, isJunkPath, portableRel, toDataRel } from "../blend-paths";
import type { BlendDepRow, BlendEdit } from "../blend-deps";
import { baseName } from "./match";

export type RelinkContext = {
  /** archRel (нижний регистр) → куда ляжет на сервере (для файлов, которые возвращаются этим прогоном). */
  placed: Map<string, string>;
  /** Есть ли файл в Data сейчас (или ляжет этим прогоном). */
  exists: (rel: string) => boolean;
  /** Уникальная цель по имени (архив этого прогона → Data); "" — нет или неоднозначно. */
  byName: (name: string) => string;
};

function hasToken(s: string) {
  return /<UDIM>|<UVTILE>|#/.test(s);
}

/**
 * Правки путей для одного .blend: archRel — где он лежал в архиве, target — куда ляжет. Пути относительные к архиву пересчитываются,
 * абсолютные пути ноутбука (C:\…, /Users/…) — по уникальному имени. Студийные абсолютные (\\WIN-…\d\Data, D:\Data) не трогаем.
 */
export function relinkEdits(rows: BlendDepRow[], archRel: string, target: string, ctx: RelinkContext): { edits: BlendEdit[]; unresolved: string[] } {
  const edits: BlendEdit[] = [];
  const unresolved: string[] = [];
  const moved = dirOfRel(archRel).toLowerCase() !== dirOfRel(target).toLowerCase();
  const seen = new Set<string>();
  for (const r of rows) {
    if (r.packed || !r.name) continue;
    const raw = String(r.filepath || "");
    if (!raw || isJunkPath(raw) || r.type === "fonts" || r.type === "cache_dir") continue;
    const key = `${r.type}\u0000${r.name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const isRelative = raw.startsWith("//");
    let want = "";
    if (isRelative) {
      const inArchive = toDataRel(raw, dirOfRel(archRel));
      if (inArchive) {
        const placed = ctx.placed.get(inArchive.toLowerCase());
        if (placed) want = placed;
        else if (hasToken(inArchive) || ctx.exists(inArchive)) want = inArchive;
        else want = ctx.byName(baseName(inArchive));
      } else {
        // путь выходит за корень архива (риг лежал в корне zip) — ищем по уникальному имени
        want = ctx.byName(baseName(raw.replace(/\\/g, "/")));
      }
      if (!want) {
        unresolved.push(raw);
        continue;
      }
      if (!moved && inArchive && want === inArchive) continue;
    } else {
      if (toDataRel(raw, dirOfRel(archRel))) continue; // студийный путь (UNC/D:\Data/Data\…) — оставляем как есть
      want = ctx.byName(baseName(raw.replace(/\\/g, "/")));
      if (!want) {
        unresolved.push(raw);
        continue;
      }
    }
    if (alreadyPortable(raw, target, want)) continue;
    const to = portableRel(target, want);
    if (!to || to === raw) continue;
    edits.push({ type: r.type, name: r.name, from: raw, to });
  }
  return { edits, unresolved };
}
