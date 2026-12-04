/**
 * Палитры: гармонии от цвета (аналог, комплемент, триада, монохром),
 * квантование пикселей картинки и прямоугольники-образцы.
 * Гармонии считаются в HSL через culori, без сети и без случайности.
 */
import { converter, formatHex } from "culori";
import { descendants, defaultNode, type NodeData, type NodeIndex } from "@/lib/canvas-ydoc";

export type HarmonyKind = "analog" | "complement" | "triad" | "mono";

const toHsl = converter("hsl");

export type PaletteSet = { name: string; colors: string[] };

export function normalizeHex(input: string): string | null {
  const hex = formatHex(input.trim());
  return hex ? hex.toLowerCase() : null;
}

function hslOf(input: string): { h: number; s: number; l: number } | null {
  const c = toHsl(input);
  if (!c || !Number.isFinite(c.l)) return null;
  const s = Number.isFinite(c.s) ? Number(c.s) : 0;
  const h = Number.isFinite(c.h) ? Number(c.h) : 0;
  return { h, s, l: Number(c.l) };
}

function fromHsl(h: number, s: number, l: number): string {
  const wrapped = ((h % 360) + 360) % 360;
  return formatHex({ mode: "hsl", h: wrapped, s: Math.max(0, Math.min(1, s)), l: Math.max(0, Math.min(1, l)) })?.toLowerCase() ?? "#000000";
}

/** Пять или меньше образцов. Серый (насыщенность 0) для комплемента и триады остаётся серым. */
export function harmony(input: string, kind: HarmonyKind): string[] {
  const hsl = hslOf(input);
  if (!hsl) return [];
  const { h, s, l } = hsl;
  if (kind === "analog") return [-30, -15, 0, 15, 30].map((d) => fromHsl(h + d, s, l));
  if (kind === "complement") return [fromHsl(h, s, l), fromHsl(h + 180, s, l)];
  if (kind === "triad") return [0, 120, 240].map((d) => fromHsl(h + d, s, l));
  return [0.18, 0.34, 0.5, 0.66, 0.84].map((light) => fromHsl(h, s, light));
}

function topSolid(n: NodeData): string | null {
  const fills = n.fills ?? [];
  for (let i = fills.length - 1; i >= 0; i--) {
    const paint = fills[i];
    if (!paint || paint.visible === false || paint.type !== "solid") continue;
    if ((paint.opacity ?? 1) <= 0) continue;
    return normalizeHex(paint.color);
  }
  return null;
}

/** Цвет выделения: верхняя сплошная заливка, иначе цвет текста, иначе обводка. Идём по выделению и детям. */
export function selectionColor(ix: NodeIndex, selected: string[]): string | null {
  for (const id of selected) {
    const chain = [id, ...descendants(ix, id)];
    for (const cid of chain) {
      const n = ix.byId[cid];
      if (!n || n.visible === false) continue;
      const fill = topSolid(n);
      if (fill) return fill;
      if ((n.type === "text" || n.type === "sticky") && typeof n.style?.color === "string") {
        const text = normalizeHex(n.style.color);
        if (text) return text;
      }
      const stroke = (n.strokes ?? []).find((s) => s.visible !== false && s.width !== 0 && typeof s.color === "string");
      if (stroke) {
        const color = normalizeHex(stroke.color);
        if (color) return color;
      }
    }
  }
  return null;
}

/** Первая выделенная картинка с assetId (сама или внутри фрейма). */
export function selectedImage(ix: NodeIndex, selected: string[]): { id: string; assetId: string } | null {
  for (const id of selected) {
    const chain = [id, ...descendants(ix, id)];
    for (const cid of chain) {
      const n = ix.byId[cid];
      if (n?.type === "image" && n.visible !== false && typeof n.assetId === "string" && n.assetId) {
        return { id: n.id, assetId: n.assetId };
      }
    }
  }
  return null;
}

function dist(a: { r: number; g: number; b: number }, b: { r: number; g: number; b: number }): number {
  const dr = a.r - b.r;
  const dg = a.g - b.g;
  const db = a.b - b.b;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

function byteHex(r: number, g: number, b: number): string {
  const h = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
  return `#${h(r)}${h(g)}${h(b)}`;
}

/**
 * Частые цвета RGBA-буфера (по 4 байта). Прозрачные пиксели (alpha < 128) пропускаются.
 * Близкие оттенки схлопываются, порядок стабильный: сначала самый частый.
 */
export function quantizePalette(rgba: ArrayLike<number>, count = 5): string[] {
  const need = Math.max(1, Math.min(8, Math.floor(count) || 5));
  const buckets = new Map<string, { n: number; r: number; g: number; b: number; order: number }>();
  let order = 0;
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if (rgba[i + 3] < 128) continue;
    const r = rgba[i];
    const g = rgba[i + 1];
    const b = rgba[i + 2];
    const key = `${r >> 4},${g >> 4},${b >> 4}`;
    const prev = buckets.get(key);
    if (prev) {
      prev.n += 1;
      prev.r += r;
      prev.g += g;
      prev.b += b;
    } else {
      buckets.set(key, { n: 1, r, g, b, order: order++ });
    }
  }
  const ranked = [...buckets.values()].sort((a, b) => b.n - a.n || a.order - b.order);
  const picked: { r: number; g: number; b: number }[] = [];
  const used = new Set<number>();
  for (const threshold of [80, 40, 0]) {
    ranked.forEach((bucket, index) => {
      if (picked.length >= need || used.has(index)) return;
      const rgb = { r: bucket.r / bucket.n, g: bucket.g / bucket.n, b: bucket.b / bucket.n };
      if (picked.every((p) => dist(p, rgb) >= threshold)) {
        picked.push(rgb);
        used.add(index);
      }
    });
    if (picked.length >= need) break;
  }
  return picked.map((p) => byteHex(p.r, p.g, p.b));
}

/** Ряд прямоугольников 40×40. Индексы и родитель приходят снаружи, вставка — одним commitInsert. */
export function swatchNodes(colors: string[], parentId: string, origin: { x: number; y: number }, indexes: string[]): NodeData[] {
  return colors.map((color, i) =>
    defaultNode("rect", {
      parentId,
      index: indexes[i] ?? "a0",
      name: `Образец ${i + 1}`,
      x: Math.round(origin.x + i * 48),
      y: Math.round(origin.y),
      w: 40,
      h: 40,
      fills: [{ type: "solid", color }],
    }),
  );
}

export function parsePaletteSets(raw: string | null): PaletteSet[] {
  try {
    const data = JSON.parse(raw || "[]") as unknown;
    if (!Array.isArray(data)) return [];
    const out: PaletteSet[] = [];
    for (const item of data) {
      if (!item || typeof item !== "object") continue;
      const rec = item as { name?: unknown; colors?: unknown };
      if (typeof rec.name !== "string" || !Array.isArray(rec.colors)) continue;
      const colors = rec.colors.filter((c): c is string => typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c)).map((c) => c.toLowerCase()).slice(0, 8);
      if (!colors.length) continue;
      out.push({ name: rec.name.trim().slice(0, 40) || "Набор", colors });
    }
    return out.slice(0, 8);
  } catch {
    return [];
  }
}

/** Новый набор в начало. Тот же список цветов заменяет старую запись. */
export function rememberSet(list: PaletteSet[], next: PaletteSet, limit = 8): PaletteSet[] {
  const colors = next.colors.map((c) => c.toLowerCase()).filter((c) => /^#[0-9a-f]{6}$/.test(c)).slice(0, 8);
  if (!colors.length) return list;
  const name = next.name.trim().slice(0, 40) || "Набор";
  const key = colors.join(",");
  const without = list.filter((set) => set.colors.join(",") !== key);
  return [{ name, colors }, ...without].slice(0, limit);
}
