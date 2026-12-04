/**
 * QA C-5: в SVG — только те части шрифта (unicode-range), которые нужны тексту экспорта.
 * Пример: латиница + кириллица без «расширенных» наборов, если таких букв в тексте нет.
 */
const TEXT_TYPES = new Set(["text", "sticky", "arrow", "connector"]);

/** Кодовые точки всех непустых текстов документа экспорта. */
export function usedCodepoints(nodes: Record<string, unknown> | null | undefined): Set<number> {
  const out = new Set<number>();
  for (const node of Object.values(nodes || {})) {
    const n = node as { type?: string; text?: unknown } | null;
    if (!n || !n.type || !TEXT_TYPES.has(n.type)) continue;
    for (const ch of String(n.text ?? "")) {
      const cp = ch.codePointAt(0);
      if (cp != null && cp > 32) out.add(cp);
    }
  }
  return out;
}

/** «U+0000-00FF,U+0131,U+04??» → диапазоны. Пустая/битая строка — null (значит «весь шрифт»). */
export function parseUnicodeRange(range: string | null | undefined): [number, number][] | null {
  if (!range || !range.trim()) return null;
  const out: [number, number][] = [];
  for (const part of range.split(",")) {
    const m = /^\s*U\+([0-9A-Fa-f?]{1,6})(?:-([0-9A-Fa-f]{1,6}))?\s*$/.exec(part);
    if (!m) return null;
    if (m[1].includes("?")) out.push([parseInt(m[1].replace(/\?/g, "0"), 16), parseInt(m[1].replace(/\?/g, "F"), 16)]);
    else out.push([parseInt(m[1], 16), parseInt(m[2] ?? m[1], 16)]);
  }
  return out;
}

/** Нужна ли грань шрифта с таким unicode-range этим символам. Без диапазона — нужна всегда. */
export function rangeNeeded(range: string | null | undefined, used: Set<number>): boolean {
  const ranges = parseUnicodeRange(range);
  if (!ranges) return true;
  for (const cp of used) for (const [a, b] of ranges) if (cp >= a && cp <= b) return true;
  return false;
}
