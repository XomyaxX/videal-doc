/**
 * Переименование слоёв (как Rename It).
 * $n — номер, $nn / $nnn — номер с нулями по числу n, %* — прежнее имя.
 * Номер = старт + порядковый номер в выделении × шаг.
 */
import { type NodeIndex } from "@/lib/canvas-ydoc";

function formatNumber(value: number, width: number): string {
  const n = Number.isFinite(value) ? Math.trunc(value) : 0;
  const sign = n < 0 ? "-" : "";
  return sign + String(Math.abs(n)).padStart(Math.max(1, width), "0");
}

/** Один слой. Токены $n+ заменяются номером, затем %* — старым именем как есть. */
export function applyRenameTemplate(oldName: string, template: string, number: number): string {
  const withNumber = template.replace(/\$n+/gi, (token) => formatNumber(number, token.length - 1));
  return withNumber.replace(/%\*/g, oldName);
}

export function renameByTemplate(names: string[], template: string, start = 1, step = 1): string[] {
  const from = Number.isFinite(start) ? Math.trunc(start) : 1;
  const by = Number.isFinite(step) ? Math.trunc(step) : 1;
  return names.map((name, i) => applyRenameTemplate(name, template, from + i * by));
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Замена всех вхождений. Пустой поиск ничего не меняет. */
export function replaceInName(name: string, find: string, replace: string, matchCase = true): string {
  if (!find) return name;
  if (matchCase) return name.split(find).join(replace);
  return name.replace(new RegExp(escapeRegExp(find), "gi"), () => replace);
}

export function replaceInNames(names: string[], find: string, replace: string, matchCase = true): string[] {
  return names.map((name) => replaceInName(name, find, replace, matchCase));
}

/** Выделенные узлы, кроме страницы. Порядок — порядок выделения, повторы выкидываются. */
export function renameTargets(ix: NodeIndex, selected: string[]): string[] {
  const ids: string[] = [];
  for (const id of selected) {
    const n = ix.byId[id];
    if (!n || n.type === "page" || ids.includes(id)) continue;
    ids.push(id);
  }
  return ids;
}

export function templatePatches(ix: NodeIndex, selected: string[], template: string, start = 1, step = 1): Record<string, { name: string }> {
  const ids = renameTargets(ix, selected);
  const next = renameByTemplate(
    ids.map((id) => ix.byId[id]?.name ?? ""),
    template,
    start,
    step,
  );
  const out: Record<string, { name: string }> = {};
  ids.forEach((id, i) => {
    if (next[i] !== ix.byId[id]?.name) out[id] = { name: next[i] };
  });
  return out;
}

export function replacePatches(
  ix: NodeIndex,
  selected: string[],
  find: string,
  replace: string,
  matchCase = true,
): Record<string, { name: string }> {
  const ids = renameTargets(ix, selected);
  const out: Record<string, { name: string }> = {};
  for (const id of ids) {
    const prev = ix.byId[id]?.name ?? "";
    const name = replaceInName(prev, find, replace, matchCase);
    if (name !== prev) out[id] = { name };
  }
  return out;
}
