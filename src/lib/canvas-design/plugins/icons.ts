/** Разбор тела иконки Iconify (SVG-фрагмент) в один контур и поиск по именам. Без сети и без JSON наборов. */

export type IconDrawMode = "fill" | "stroke";

export type IconModel = {
  d: string;
  mode: IconDrawMode;
  fillRule: "nonzero" | "evenodd";
  strokeWidth: number;
};

const TAG = /<(path|circle|ellipse|rect|line|polygon|polyline)\b([^>]*?)\/?>/gi;

function attr(src: string, name: string): string | null {
  const m = new RegExp("\\b" + name + "\\s*=\\s*([\"'])(.*?)\\1", "i").exec(src);
  return m ? m[2] : null;
}

function num(v: string | null, fallback = 0) {
  if (v == null) return fallback;
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : fallback;
}

function circlePath(cx: number, cy: number, r: number) {
  return `M${cx - r} ${cy}A${r} ${r} 0 1 0 ${cx + r} ${cy}A${r} ${r} 0 1 0 ${cx - r} ${cy}Z`;
}

function ellipsePath(cx: number, cy: number, rx: number, ry: number) {
  return `M${cx - rx} ${cy}A${rx} ${ry} 0 1 0 ${cx + rx} ${cy}A${rx} ${ry} 0 1 0 ${cx - rx} ${cy}Z`;
}

function roundedRectPath(x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  if (rr === 0) return `M${x} ${y}H${x + w}V${y + h}H${x}Z`;
  return `M${x + rr} ${y}H${x + w - rr}A${rr} ${rr} 0 0 1 ${x + w} ${y + rr}V${y + h - rr}A${rr} ${rr} 0 0 1 ${x + w - rr} ${y + h}H${x + rr}A${rr} ${rr} 0 0 1 ${x} ${y + h - rr}V${y + rr}A${rr} ${rr} 0 0 1 ${x + rr} ${y}Z`;
}

function polyPath(points: string, close: boolean) {
  const nums = points
    .trim()
    .split(/[\s,]+/)
    .map((v) => Number(v))
    .filter((n) => Number.isFinite(n));
  if (nums.length < 4) return "";
  let d = `M${nums[0]} ${nums[1]}`;
  for (let i = 2; i + 1 < nums.length; i += 2) d += `L${nums[i]} ${nums[i + 1]}`;
  return close ? `${d}Z` : d;
}

/** Узлы Lucide (__iconNode) → SVG-фрагмент. key отбрасываем, обводка currentColor. */
export function iconNodeToBody(nodes: [string, Record<string, string>][]): string {
  return nodes
    .map(([tag, attrs]) => {
      const a: Record<string, string> = { fill: "none", stroke: "currentColor", "stroke-width": "2", ...attrs };
      delete a.key;
      const parts = Object.entries(a)
        .filter(([, v]) => v != null && v !== "")
        .map(([k, v]) => `${k}="${String(v).replace(/"/g, "&quot;")}"`)
        .join(" ");
      return `<${tag} ${parts}/>`;
    })
    .join("");
}

/** Тело иконки → один SVG-path. Заливка, если есть currentColor в fill, иначе обводка. */
export function iconBodyToModel(body: string): IconModel {
  const hasFill = /fill\s*=\s*["']currentColor["']/i.test(body);
  const hasStroke = /stroke\s*=\s*["']currentColor["']/i.test(body);
  const mode: IconDrawMode = hasFill || !hasStroke ? "fill" : "stroke";
  const fillRule = /fill-rule\s*=\s*["']evenodd["']/i.test(body) ? "evenodd" : "nonzero";
  const sw = /stroke-width\s*=\s*["']([0-9.]+)/i.exec(body);
  const strokeWidth = sw && Number.isFinite(parseFloat(sw[1])) ? parseFloat(sw[1]) : 2;
  const parts: string[] = [];
  for (const m of body.matchAll(TAG)) {
    const tag = m[1].toLowerCase();
    const a = m[2];
    if (tag === "path") {
      const d = attr(a, "d");
      if (d) parts.push(d);
    } else if (tag === "circle") {
      const r = num(attr(a, "r"));
      if (r > 0) parts.push(circlePath(num(attr(a, "cx")), num(attr(a, "cy")), r));
    } else if (tag === "ellipse") {
      const rx = num(attr(a, "rx"));
      const ry = num(attr(a, "ry"));
      if (rx > 0 && ry > 0) parts.push(ellipsePath(num(attr(a, "cx")), num(attr(a, "cy")), rx, ry));
    } else if (tag === "rect") {
      const w = num(attr(a, "width"));
      const h = num(attr(a, "height"));
      if (w > 0 && h > 0) parts.push(roundedRectPath(num(attr(a, "x")), num(attr(a, "y")), w, h, num(attr(a, "rx"))));
    } else if (tag === "line") {
      parts.push(`M${num(attr(a, "x1"))} ${num(attr(a, "y1"))}L${num(attr(a, "x2"))} ${num(attr(a, "y2"))}`);
    } else if (tag === "polygon" || tag === "polyline") {
      const pts = attr(a, "points");
      if (pts) {
        const d = polyPath(pts, tag === "polygon");
        if (d) parts.push(d);
      }
    }
  }
  return { d: parts.join(" "), mode, fillRule, strokeWidth: strokeWidth > 0 ? strokeWidth : 2 };
}

/**
 * Поиск имён. Пустой запрос — первые limit имён как есть.
 * «arrow right» совпадает с arrow-right; короткие и точные совпадения раньше.
 */
export function searchIconNames(names: string[], query: string, limit = 80): string[] {
  const q = query.trim().toLowerCase().replace(/\s+/g, "-");
  if (!q) return names.slice(0, limit);
  const words = q.split("-").filter(Boolean);
  const hits: string[] = [];
  for (const name of names) {
    const n = name.toLowerCase();
    if (words.every((w) => n.includes(w))) hits.push(name);
  }
  hits.sort((a, b) => {
    const ap = a.toLowerCase().startsWith(q) ? 0 : 1;
    const bp = b.toLowerCase().startsWith(q) ? 0 : 1;
    if (ap !== bp) return ap - bp;
    if (a.length !== b.length) return a.length - b.length;
    return a < b ? -1 : a > b ? 1 : 0;
  });
  return hits.slice(0, limit);
}
