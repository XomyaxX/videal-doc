/**
 * Поиск и замена текста слоёв (не имён).
 * Страница или весь документ, регистр и целое слово.
 * Строка поиска — буквальная: точка и $ не являются шаблоном.
 */
import { descendants, type NodeIndex } from "@/lib/canvas-ydoc";

export type FindScope = "page" | "document";

export type FindOptions = {
  /** По умолчанию регистр учитывается. */
  matchCase?: boolean;
  /** По умолчанию ищем подстроку, не целое слово. */
  wholeWord?: boolean;
};

const TEXT_TYPES = new Set(["text", "sticky"]);
const WORD_CHAR = /^[\p{L}\p{N}]$/u;

function fold(text: string): string | null {
  const next = text.toLocaleLowerCase("ru");
  return next.length === text.length ? next : null;
}

/** Окно той же длины. Если свёртка регистра меняет длину (буква İ), совпадения нет — индексы не сдвигаем. */
function sameText(source: string, index: number, find: string, matchCase: boolean): boolean {
  if (!find || index + find.length > source.length) return false;
  const slice = source.slice(index, index + find.length);
  if (matchCase) return slice === find;
  const a = fold(slice);
  const b = fold(find);
  return a !== null && b !== null && a === b;
}

function wordCharAt(source: string, index: number): boolean {
  if (index < 0 || index >= source.length) return false;
  const cp = source.codePointAt(index);
  return cp !== undefined && WORD_CHAR.test(String.fromCodePoint(cp));
}

function wordCharBefore(source: string, index: number): boolean {
  if (index <= 0) return false;
  let prev = index - 1;
  const code = source.charCodeAt(prev);
  if (prev > 0 && code >= 0xdc00 && code <= 0xdfff) prev -= 1;
  return wordCharAt(source, prev);
}

/** Все неперекрывающиеся вхождения. Замена, которая содержит искомое, не зацикливается: шаг идёт по исходной строке. */
export function replaceInText(source: string, find: string, replace: string, opts: FindOptions = {}): { text: string; count: number } {
  if (!find) return { text: source, count: 0 };
  const matchCase = opts.matchCase !== false;
  const wholeWord = opts.wholeWord === true;
  let out = "";
  let count = 0;
  let i = 0;
  while (i < source.length) {
    const hit =
      sameText(source, i, find, matchCase) &&
      (!wholeWord || (!wordCharBefore(source, i) && !wordCharAt(source, i + find.length)));
    if (hit) {
      out += replace;
      count += 1;
      i += find.length;
      continue;
    }
    const cp = source.codePointAt(i);
    if (cp === undefined) break;
    const ch = String.fromCodePoint(cp);
    out += ch;
    i += ch.length;
  }
  return { text: out, count };
}

export type ReplaceTargets = { ids: string[]; skippedLocked: number };

/**
 * Слои text и sticky. Страница — дерево текущей страницы, документ — страницы по порядку.
 * Скрытые входят. Заблокированные считаются и пропускаются. Подписи стрелок и коннекторов не текст слоя.
 */
export function collectReplaceTargets(ix: NodeIndex, scope: FindScope, pageId: string): ReplaceTargets {
  const ids: string[] = [];
  const seen = new Set<string>();
  let skippedLocked = 0;

  const take = (rootId: string) => {
    for (const id of descendants(ix, rootId)) {
      if (seen.has(id)) continue;
      const n = ix.byId[id];
      if (!n || !TEXT_TYPES.has(n.type)) continue;
      seen.add(id);
      if (n.locked) {
        skippedLocked += 1;
        continue;
      }
      ids.push(id);
    }
  };

  if (scope === "document") {
    for (const page of ix.pages) take(page.id);
  } else if (pageId && ix.byId[pageId]?.type === "page") {
    take(pageId);
  }
  return { ids, skippedLocked };
}

export type ReplaceResult = {
  patches: Record<string, { text: string }>;
  layers: number;
  occurrences: number;
  skippedLocked: number;
};

/** Патчи только там, где строка реально меняется. Пустой поиск — пустой набор. */
export function replaceTextPatches(
  ix: NodeIndex,
  scope: FindScope,
  pageId: string,
  find: string,
  replace: string,
  opts: FindOptions = {},
): ReplaceResult {
  const targets = collectReplaceTargets(ix, scope, pageId);
  const patches: Record<string, { text: string }> = {};
  let occurrences = 0;
  if (!find) return { patches, layers: 0, occurrences: 0, skippedLocked: targets.skippedLocked };
  for (const id of targets.ids) {
    const prev = ix.byId[id]?.text ?? "";
    const next = replaceInText(prev, find, replace, opts);
    if (next.count > 0 && next.text !== prev) {
      patches[id] = { text: next.text };
      occurrences += next.count;
    }
  }
  return { patches, layers: Object.keys(patches).length, occurrences, skippedLocked: targets.skippedLocked };
}
