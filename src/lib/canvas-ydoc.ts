/**
 * Холст, этап 2 (kind=design, engine=yjs): модель документа на Yjs — канон SCHEMA.md §2 / §2.1 / §2.2.
 * Чистые функции без БД, диска и DOM: используются и в браузере (редактор), и на сервере (создание/пример/тесты).
 *
 *  doc.getMap('meta')  : { format, schemaVersion, createdAt }
 *  doc.getMap('nodes') : nodeId → Y.Map (плоские поля; массивы/объекты — plain JSON, LWW на поле; text — Y.Text)
 *  Порядок детей — parentId + index (fractional-indexing, строка с целой частью), без Y.Array.
 *  x/y — относительно родителя (page — начало холста), w/h — без поворота, rotation — градусы по часовой вокруг центра.
 */
import * as Y from "yjs";
import { generateKeyBetween, generateNKeysBetween } from "fractional-indexing";
import { applyRunsToYText, runsToDelta, type YTextLike } from "@videal-doc/canvas-export-import";

export const YJS_FORMAT = "videal-canvas/yjs@1";
export const YJS_SCHEMA_VERSION = 1;
/** origin локальных правок — их отслеживает Y.UndoManager. */
export const LOCAL_ORIGIN = "local";
/** origin подтянутых с сервера правок — в undo не попадают. */
export const REMOTE_ORIGIN = "remote";

export const NODE_TYPES = [
  "page", "frame", "group", "rect", "ellipse", "line", "arrow", "polygon", "star", "vector", "text", "image",
  "sticky", "connector", "section", "component", "instance", "boolean", "mask",
] as const;
export type NodeType = (typeof NODE_TYPES)[number];
/** Контейнеры: внутри можно держать детей. */
export const CONTAINER_TYPES: NodeType[] = ["page", "frame", "group", "section", "component", "instance", "boolean", "mask"];

export type SolidPaint = { type: "solid"; color: string; opacity?: number; visible?: boolean };
export type GradientStop = { offset: number; color: string; opacity?: number };
export type GradientPaint = {
  type: "linear" | "radial" | "angular" | "diamond";
  stops: GradientStop[];
  angle: number;
  opacity?: number;
  visible?: boolean;
  /** Центр в долях ширины и высоты. Нет поля — середина. */
  center?: { x: number; y: number };
  /** Радиус в долях ширины и высоты. Нет поля — прежний охват radial. */
  radius?: { x: number; y: number };
};
export type ImagePaint = { type: "image"; assetId: string; fit: "fill" | "fit" | "crop" | "tile"; opacity?: number; visible?: boolean };
export type Paint = SolidPaint | GradientPaint | ImagePaint;
export type StrokePaint = {
  color: string;
  opacity?: number;
  width: number;
  align: "inside" | "center" | "outside";
  dash?: number[];
  cap?: "butt" | "round" | "square";
  join?: "miter" | "round" | "bevel";
  visible?: boolean;
  /** [grok-B] толщины сторон, px. Нет поля — обводка по всему контуру. */
  sides?: { top: number; right: number; bottom: number; left: number };
};
export type TextStyle = {
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  italic?: boolean;
  lineHeight: number | "auto";
  /** Нет поля и число — пиксели (старые документы). `percent`: число lineHeight — проценты (120 = 120%). */
  lineHeightUnit?: "px" | "percent";
  letterSpacing: number;
  align: "left" | "center" | "right" | "justify";
  color: string;
  /** Регистр при отрисовке. Строка в документе не меняется. */
  textCase?: "none" | "upper" | "lower" | "title";
  /** Капитель: строчные рисуются уменьшенными прописными. Не в runs. */
  smallCaps?: boolean;
  decoration?: "none" | "underline" | "line-through";
  /** Список, абзац и обрезка — на весь слой, не в runs. */
  listType?: "none" | "bullet" | "numbered";
  listSpacing?: number;
  paragraphSpacing?: number;
  paragraphIndent?: number;
  truncate?: boolean;
  maxLines?: number;
  /** OpenType на фрагменте. Нет ключа — как в шрифте. */
  features?: Partial<Record<string, boolean>>;
  /** Оси переменного шрифта. На весь слой. */
  variation?: Record<string, number>;
  /** Перенос: auto — как раньше, balance и pretty выравнивают строки. На весь слой. */
  wrapMode?: "auto" | "balance" | "pretty";
  /** Висячие кавычки и список, вертикальная обрезка межстрочия. На весь слой. */
  hangingQuotes?: boolean;
  hangingLists?: boolean;
  verticalTrim?: boolean;
  /** Детали подчёркивания. Имеют смысл при decoration underline. */
  underlineStyle?: "solid" | "double" | "dotted" | "dashed" | "wavy";
  underlineThickness?: number;
  underlineOffset?: number;
  underlineSkipInk?: boolean;
  underlineColor?: string;
  /** Ссылка фрагмента: http, https или mailto. */
  link?: string;
  /** §2.3 п.12: только базовый стиль узла, не в runs. */
  verticalAlign?: "top" | "middle" | "bottom";
};
export type TextRun = { start: number; end: number; style: Partial<TextStyle> };
export type Point = { x: number; y: number };

/** Узел в снимке (toJSON): text — строка, runs — из атрибутов Y.Text. Неизвестные поля проходят как есть. */
export type NodeData = {
  id: string;
  type: NodeType;
  parentId: string | null;
  index: string;
  name: string;
  visible: boolean;
  locked: boolean;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
  opacity: number;
  blendMode: string;
  fills: Paint[];
  strokes: StrokePaint[];
  effects: unknown[];
  cornerRadius: [number, number, number, number];
  constraints: { h: string; v: string };
  /** auto layout (§2.3 п.3–4): align — объект {main,cross}; null = mode none. Редактор этапа 2 auto layout не пересчитывает и поле не пишет. */
  layout?: Record<string, unknown> | null;
  /** §2.3 п.5: умолчание true у frame/component/instance, false у остальных. */
  clipContent?: boolean;
  /** §2.3 п.6: text/sticky; умолчание 'width'. */
  textAutoResize?: "width" | "height" | "fixed";
  /** §2.3 п.11: image — канон `fit` (imageFit — только алиас при чтении). */
  fit?: "fill" | "fit" | "crop" | "tile";
  /** P-gif: анимация GIF; умолчание true (поле не пишем, пока пользователь не выключит). */
  gifAnimate?: boolean;
  /** §2.3 п.10: vector — SVG d в координатах узла. */
  path?: string;
  text?: string;
  style?: TextStyle;
  runs?: TextRun[];
  assetId?: string;
  points?: Point[];
  startHead?: string;
  endHead?: string;
  [key: string]: unknown;
};

export type DocSnapshot = {
  meta: { format: string; schemaVersion: number; createdAt?: string; [k: string]: unknown };
  nodes: Record<string, NodeData>;
};

export const DEFAULT_TEXT_STYLE: TextStyle = {
  fontFamily: "DejaVu Sans",
  fontSize: 24,
  fontWeight: 400,
  lineHeight: "auto",
  letterSpacing: 0,
  align: "left",
  color: "#111111",
};

// ---------- id и индексы ----------

export function newId(): string {
  const abc = "abcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = new Uint8Array(16);
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c?.getRandomValues) c.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  let s = "n";
  for (const b of bytes) s += abc[b % abc.length];
  return s;
}

/** Ключ между a и b (null = край). Формат fractional-indexing (как Excalidraw `index`): «a0», «a0V», «a1»… */
export function indexBetween(a: string | null | undefined, b: string | null | undefined): string {
  if (a && b && a >= b) {
    // Повреждённый порядок (одинаковые индексы после слияния): кладём сразу после a.
    return generateKeyBetween(a, null);
  }
  return generateKeyBetween(a ?? null, b ?? null);
}

export function indicesBetween(a: string | null | undefined, b: string | null | undefined, n: number): string[] {
  if (a && b && a >= b) return generateNKeysBetween(a, null, n);
  return generateNKeysBetween(a ?? null, b ?? null, n);
}

export function compareNodes(a: Pick<NodeData, "index" | "id">, b: Pick<NodeData, "index" | "id">) {
  if (a.index < b.index) return -1;
  if (a.index > b.index) return 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

// ---------- значения по умолчанию ----------

export function defaultNode(type: NodeType, partial: Partial<NodeData> = {}): NodeData {
  const base: NodeData = {
    id: partial.id ?? newId(),
    type,
    parentId: null,
    index: "a0",
    name: defaultName(type),
    visible: true,
    locked: false,
    x: 0,
    y: 0,
    w: 100,
    h: 100,
    rotation: 0,
    opacity: 1,
    blendMode: "normal",
    fills: [],
    strokes: [],
    effects: [],
    cornerRadius: [0, 0, 0, 0],
    constraints: { h: "left", v: "top" },
  };
  if (type === "rect") base.fills = [{ type: "solid", color: "#D9D9D9" }];
  if (type === "ellipse") base.fills = [{ type: "solid", color: "#D9D9D9" }];
  if (type === "frame") base.fills = [{ type: "solid", color: "#FFFFFF" }];
  if (type === "line" || type === "arrow") {
    base.strokes = [{ color: "#111111", width: 2, align: "center" }];
    base.points = [{ x: 0, y: 0 }, { x: 100, y: 0 }];
    base.h = 0;
  }
  if (type === "text") {
    base.text = "";
    base.style = { ...DEFAULT_TEXT_STYLE };
    base.w = 200;
    base.h = 30;
    base.textAutoResize = "width";
  }
  if (type === "image") {
    base.fit = "fill";
  }
  if (type === "sticky") {
    // §2.3 п.16
    base.w = 240;
    base.h = 240;
    base.fills = [{ type: "solid", color: "#FFE27A" }];
    base.text = "";
    base.textAutoResize = "fixed";
    base.padding = 16;
    base.style = { ...DEFAULT_TEXT_STYLE, fontFamily: "DejaVu Sans", fontSize: 16, color: "#1E1E1E", verticalAlign: "top" };
  }
  if (type === "page") {
    base.w = 0;
    base.h = 0;
  }
  return { ...base, ...partial, type };
}

export function defaultName(type: NodeType) {
  const names: Partial<Record<NodeType, string>> = {
    page: "Страница",
    frame: "Фрейм",
    group: "Группа",
    rect: "Прямоугольник",
    ellipse: "Эллипс",
    line: "Линия",
    arrow: "Стрелка",
    text: "Текст",
    image: "Фото",
    sticky: "Стикер",
  };
  return names[type] ?? type;
}

// ---------- чтение/запись Y.Map узла ----------

/** Поля, которые в Y.Map лежат как Y.Text (§2.2 Q1). Подпись arrow/connector — тоже `text` (Y.Text), как в пакете 0.1.1. */
export const TEXT_KEYS = new Set(["text"]);
/** Не канон — в Y.Map не пишутся (§2.3 «Обратная запись»). */
const NEVER_WRITE = new Set(["runs", "imageFit"]);

export function nodesMap(doc: Y.Doc) {
  return doc.getMap<Y.Map<unknown>>("nodes");
}

export function metaMap(doc: Y.Doc) {
  return doc.getMap<unknown>("meta");
}

function textToRuns(ytext: Y.Text): TextRun[] {
  const runs: TextRun[] = [];
  let pos = 0;
  for (const op of ytext.toDelta() as { insert: unknown; attributes?: Record<string, unknown> }[]) {
    const len = typeof op.insert === "string" ? op.insert.length : 1;
    if (op.attributes && Object.keys(op.attributes).length) {
      runs.push({ start: pos, end: pos + len, style: { ...(op.attributes as Partial<TextStyle>) } });
    }
    pos += len;
  }
  return runs;
}

/** Y.Map узла → plain (снимок §2.1). */
export function readNode(m: Y.Map<unknown>): NodeData {
  const out: Record<string, unknown> = {};
  m.forEach((value, key) => {
    if (value instanceof Y.Text) {
      out[key] = value.toString();
      if (key === "text") {
        const runs = textToRuns(value);
        if (runs.length) out.runs = runs;
      }
    } else if (value instanceof Y.AbstractType) {
      out[key] = value.toJSON();
    } else {
      out[key] = value;
    }
  });
  // §2.3 п.11: imageFit — алиас при чтении
  if (out.fit === undefined && typeof out.imageFit === "string") out.fit = out.imageFit;
  delete out.imageFit;
  return out as NodeData;
}

export function docToSnapshot(doc: Y.Doc): DocSnapshot {
  const meta = metaMap(doc).toJSON() as DocSnapshot["meta"];
  const nodes: Record<string, NodeData> = {};
  nodesMap(doc).forEach((m, id) => {
    if (m instanceof Y.Map) nodes[id] = readNode(m);
  });
  return { meta, nodes };
}

/**
 * Записать text + runs в Y.Text (атрибуты = ключи Partial<style>, UTF-16, §2.3 п.17) — функциями пакета export-import 0.1.1.
 * Ещё не встроенный в документ Y.Text (prelim) — через applyDelta(runsToDelta) (без чтения length), встроенный — applyRunsToYText.
 */
function writeText(ytext: Y.Text, value: string, runs?: TextRun[]) {
  const r = (runs ?? []) as unknown as Parameters<typeof runsToDelta>[1];
  if (!ytext.doc) {
    ytext.applyDelta(runsToDelta(value, r));
    return;
  }
  if (ytext.length) ytext.delete(0, ytext.length);
  applyRunsToYText(ytext as unknown as YTextLike, value, r, 0);
}

/** Новая Y.Map узла из plain-данных (вставка в документ — снаружи, в транзакции). */
export function nodeToYMap(data: NodeData): Y.Map<unknown> {
  const m = new Y.Map<unknown>();
  for (const [key, value] of Object.entries(data)) {
    if (NEVER_WRITE.has(key) || value === undefined) continue;
    if (TEXT_KEYS.has(key)) {
      const t = new Y.Text();
      m.set(key, t);
      writeText(t, String(value ?? ""), key === "text" ? data.runs : undefined);
    } else {
      m.set(key, clone(value));
    }
  }
  return m;
}

function clone<T>(v: T): T {
  return v === null || typeof v !== "object" ? v : (JSON.parse(JSON.stringify(v)) as T);
}

function sameJson(a: unknown, b: unknown) {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Минимальная правка Y.Text: общий префикс/суффикс сохраняются (меньше update, корректнее слияние). */
export function setYText(ytext: Y.Text, value: string) {
  const cur = ytext.toString();
  if (cur === value) return;
  let start = 0;
  while (start < cur.length && start < value.length && cur[start] === value[start]) start++;
  let endCur = cur.length;
  let endNew = value.length;
  while (endCur > start && endNew > start && cur[endCur - 1] === value[endNew - 1]) {
    endCur--;
    endNew--;
  }
  if (endCur > start) ytext.delete(start, endCur - start);
  if (endNew > start) ytext.insert(start, value.slice(start, endNew));
}

export function insertNodes(doc: Y.Doc, list: NodeData[], origin: unknown = LOCAL_ORIGIN) {
  const nodes = nodesMap(doc);
  doc.transact(() => {
    for (const n of list) nodes.set(n.id, nodeToYMap(n));
  }, origin);
}

/** Патч полей узла; одинаковые значения не пишутся (меньше шума в undo и update). */
export function updateNode(doc: Y.Doc, id: string, patch: Partial<NodeData>, origin: unknown = LOCAL_ORIGIN) {
  const m = nodesMap(doc).get(id);
  if (!(m instanceof Y.Map)) return;
  doc.transact(() => applyPatch(m, patch), origin);
}

export function updateNodes(doc: Y.Doc, patches: Record<string, Partial<NodeData>>, origin: unknown = LOCAL_ORIGIN) {
  const nodes = nodesMap(doc);
  doc.transact(() => {
    for (const [id, patch] of Object.entries(patches)) {
      const m = nodes.get(id);
      if (m instanceof Y.Map) applyPatch(m, patch);
    }
  }, origin);
}

function applyPatch(m: Y.Map<unknown>, patch: Partial<NodeData>) {
  for (const [key, value] of Object.entries(patch)) {
    if (key === "id" || NEVER_WRITE.has(key)) continue;
    if (TEXT_KEYS.has(key)) {
      let t = m.get(key);
      if (!(t instanceof Y.Text)) {
        t = new Y.Text();
        m.set(key, t);
      }
      setYText(t as Y.Text, String(value ?? ""));
      continue;
    }
    if (value === undefined) {
      if (m.has(key)) m.delete(key);
      continue;
    }
    if (!sameJson(m.get(key), value)) m.set(key, clone(value));
  }
}

// ---------- дерево ----------

export type NodeIndex = { byId: Record<string, NodeData>; children: Record<string, NodeData[]>; pages: NodeData[] };

export function buildIndex(nodes: Record<string, NodeData>): NodeIndex {
  const children: Record<string, NodeData[]> = {};
  const pages: NodeData[] = [];
  for (const n of Object.values(nodes)) {
    if (n.type === "page" || !n.parentId) {
      if (n.type === "page") pages.push(n);
      continue;
    }
    (children[n.parentId] ??= []).push(n);
  }
  for (const list of Object.values(children)) list.sort(compareNodes);
  pages.sort(compareNodes);
  return { byId: nodes, children, pages };
}

export function childrenOf(ix: NodeIndex, parentId: string): NodeData[] {
  return ix.children[parentId] ?? [];
}

export function descendants(ix: NodeIndex, id: string): string[] {
  const out: string[] = [];
  const walk = (pid: string) => {
    for (const c of childrenOf(ix, pid)) {
      out.push(c.id);
      walk(c.id);
    }
  };
  walk(id);
  return out;
}

export function ancestors(ix: NodeIndex, id: string): string[] {
  const out: string[] = [];
  let cur = ix.byId[id]?.parentId ?? null;
  const seen = new Set<string>();
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    out.push(cur);
    cur = ix.byId[cur]?.parentId ?? null;
  }
  return out;
}

export function pageOf(ix: NodeIndex, id: string): string | null {
  const n = ix.byId[id];
  if (!n) return null;
  if (n.type === "page") return n.id;
  const a = ancestors(ix, id);
  const top = a[a.length - 1];
  return top && ix.byId[top]?.type === "page" ? top : null;
}

export function isContainer(n: NodeData | undefined) {
  return Boolean(n && CONTAINER_TYPES.includes(n.type));
}

export function lastChildIndex(ix: NodeIndex, parentId: string) {
  const list = childrenOf(ix, parentId);
  return list.length ? list[list.length - 1].index : null;
}

/** Удаление узлов вместе с потомками (одна транзакция → один шаг undo). */
export function deleteNodes(doc: Y.Doc, ids: string[], origin: unknown = LOCAL_ORIGIN) {
  const ix = buildIndex(docToSnapshot(doc).nodes);
  const all = new Set<string>();
  for (const id of ids) {
    if (!ix.byId[id]) continue;
    all.add(id);
    for (const d of descendants(ix, id)) all.add(d);
  }
  const nodes = nodesMap(doc);
  doc.transact(() => {
    for (const id of all) nodes.delete(id);
  }, origin);
  return [...all];
}

// ---------- геометрия: аффинные матрицы [a, b, c, d, e, f] (как canvas setTransform) ----------

export type Mat = [number, number, number, number, number, number];
export const IDENTITY: Mat = [1, 0, 0, 1, 0, 0];

export function mul(m: Mat, n: Mat): Mat {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

export function invert(m: Mat): Mat {
  const det = m[0] * m[3] - m[1] * m[2];
  if (!det) return [...IDENTITY];
  return [
    m[3] / det,
    -m[1] / det,
    -m[2] / det,
    m[0] / det,
    (m[2] * m[5] - m[3] * m[4]) / det,
    (m[1] * m[4] - m[0] * m[5]) / det,
  ];
}

export function apply(m: Mat, p: Point): Point {
  return { x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] };
}

const rad = (deg: number) => (deg * Math.PI) / 180;

/** Локальная матрица узла: перенос в центр, поворот, обратно к левому-верхнему углу. */
export function localMatrix(n: Pick<NodeData, "x" | "y" | "w" | "h" | "rotation">): Mat {
  const r = rad(n.rotation || 0);
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  const cx = n.x + n.w / 2;
  const cy = n.y + n.h / 2;
  // T(c) · R · T(-w/2, -h/2)
  return [cos, sin, -sin, cos, cx - cos * (n.w / 2) + sin * (n.h / 2), cy - sin * (n.w / 2) - cos * (n.h / 2)];
}

/** Абсолютная матрица узла (в координатах страницы). Для page — единичная. */
export function absMatrix(ix: NodeIndex, id: string | null): Mat {
  if (!id) return [...IDENTITY];
  const n = ix.byId[id];
  if (!n || n.type === "page") return [...IDENTITY];
  const chain = [id, ...ancestors(ix, id)].reverse();
  let m: Mat = [...IDENTITY];
  for (const cid of chain) {
    const c = ix.byId[cid];
    if (!c || c.type === "page") continue;
    m = mul(m, localMatrix(c));
  }
  return m;
}

export function matRotation(m: Mat) {
  const deg = (Math.atan2(m[1], m[0]) * 180) / Math.PI;
  return normDeg(deg);
}

export function normDeg(deg: number) {
  let d = deg % 360;
  if (d > 180) d -= 360;
  if (d <= -180) d += 360;
  return Math.abs(d) < 1e-9 ? 0 : Math.round(d * 1e6) / 1e6;
}

const round6 = (v: number) => Math.round(v * 1e6) / 1e6;

/** Абсолютная матрица → локальные x/y/rotation в новом родителе (w/h не меняются). */
export function localFromAbs(ix: NodeIndex, abs: Mat, parentId: string | null, w: number, h: number) {
  const local = mul(invert(absMatrix(ix, parentId)), abs);
  const rotation = matRotation(local);
  const c = apply(local, { x: w / 2, y: h / 2 });
  return { x: round6(c.x - w / 2), y: round6(c.y - h / 2), rotation };
}

/** Осевой прямоугольник узла (с поворотом) в координатах страницы. */
export function absBounds(ix: NodeIndex, id: string) {
  const n = ix.byId[id];
  if (!n) return null;
  const m = absMatrix(ix, id);
  const pts = [
    { x: 0, y: 0 },
    { x: n.w, y: 0 },
    { x: n.w, y: n.h },
    { x: 0, y: n.h },
  ].map((p) => apply(m, p));
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
}

export function unionBounds(list: ({ x: number; y: number; w: number; h: number } | null)[]) {
  const b = list.filter((v): v is { x: number; y: number; w: number; h: number } => Boolean(v));
  if (!b.length) return null;
  const x = Math.min(...b.map((v) => v.x));
  const y = Math.min(...b.map((v) => v.y));
  const r = Math.max(...b.map((v) => v.x + v.w));
  const btm = Math.max(...b.map((v) => v.y + v.h));
  return { x, y, w: r - x, h: btm - y };
}

/**
 * Перенос узла в другой родитель и/или на другое место в порядке (SCHEMA §2.2 Q2):
 * x/y/rotation пересчитываются так, чтобы абсолютная позиция и поворот на экране не изменились.
 * Возвращает false, если перенос невозможен (цикл, не контейнер, нет узла).
 */
export function moveNode(
  doc: Y.Doc,
  id: string,
  newParentId: string,
  index: string,
  origin: unknown = LOCAL_ORIGIN,
  ixIn?: NodeIndex,
): boolean {
  const ix = ixIn ?? buildIndex(docToSnapshot(doc).nodes);
  const n = ix.byId[id];
  const parent = ix.byId[newParentId];
  if (!n || !parent || n.type === "page" || !isContainer(parent)) return false;
  if (newParentId === id || ancestors(ix, newParentId).includes(id)) return false;
  if (n.parentId === newParentId) {
    updateNode(doc, id, { index }, origin);
    return true;
  }
  const pos = localFromAbs(ix, absMatrix(ix, id), newParentId, n.w, n.h);
  updateNode(doc, id, { parentId: newParentId, index, ...pos }, origin);
  return true;
}

// ---------- копирование ----------

/** Копия поддеревьев с новыми id. Корни — в opts.parentId (или в свой родитель), поверх остальных; dx/dy — смещение корней. */
export function cloneSubtrees(ix: NodeIndex, rootIds: string[], opts: { dx?: number; dy?: number; parentId?: string } = {}) {
  const out: NodeData[] = [];
  const roots = rootIds.map((id) => ix.byId[id]).filter((n): n is NodeData => Boolean(n && n.type !== "page")).sort(compareNodes);
  const idMap = new Map<string, string>();
  const lastByParent = new Map<string, string | null>();
  const newRoots: string[] = [];
  for (const root of roots) {
    const parentId = opts.parentId ?? root.parentId;
    if (!parentId) continue;
    const ids = [root.id, ...descendants(ix, root.id)];
    for (const old of ids) idMap.set(old, newId());
    for (const old of ids) {
      const copy = clone(ix.byId[old]) as NodeData;
      copy.id = idMap.get(old)!;
      if (old === root.id) {
        const last = lastByParent.has(parentId) ? lastByParent.get(parentId)! : lastChildIndex(ix, parentId);
        copy.parentId = parentId;
        copy.index = indexBetween(last, null);
        lastByParent.set(parentId, copy.index);
        copy.x = round6(copy.x + (opts.dx ?? 0));
        copy.y = round6(copy.y + (opts.dy ?? 0));
        newRoots.push(copy.id);
      } else {
        copy.parentId = idMap.get(ix.byId[old].parentId!) ?? ix.byId[old].parentId;
      }
      out.push(copy);
    }
  }
  return { nodes: out, rootIds: newRoots };
}

// ---------- группы ----------

/** Ctrl+G: группа по осевому прямоугольнику выделения; дети сохраняют позицию на экране. */
export function groupNodes(doc: Y.Doc, ids: string[], origin: unknown = LOCAL_ORIGIN): string | null {
  const ix = buildIndex(docToSnapshot(doc).nodes);
  const list = ids.map((id) => ix.byId[id]).filter((n): n is NodeData => Boolean(n && n.type !== "page"));
  if (!list.length) return null;
  const parentId = list[0].parentId!;
  const same = list.filter((n) => n.parentId === parentId).sort(compareNodes);
  const pInv = invert(absMatrix(ix, parentId));
  const boxes = same.map((n) => {
    const b = absBounds(ix, n.id)!;
    const p1 = apply(pInv, { x: b.x, y: b.y });
    const p2 = apply(pInv, { x: b.x + b.w, y: b.y + b.h });
    return { x: Math.min(p1.x, p2.x), y: Math.min(p1.y, p2.y), w: Math.abs(p2.x - p1.x), h: Math.abs(p2.y - p1.y) };
  });
  const bb = unionBounds(boxes)!;
  const top = same[same.length - 1];
  const group = defaultNode("group", {
    parentId,
    index: top.index,
    x: round6(bb.x),
    y: round6(bb.y),
    w: round6(bb.w),
    h: round6(bb.h),
  });
  doc.transact(() => {
    // группа встаёт на место самого верхнего; сам он получит новый индекс внутри группы
    nodesMap(doc).set(group.id, nodeToYMap({ ...group, index: indexBetween(top.index, nextSiblingIndex(ix, top)) }));
    const ix2 = buildIndex(docToSnapshot(doc).nodes);
    const keys = indicesBetween(null, null, same.length);
    same.forEach((n, i) => moveNode(doc, n.id, group.id, keys[i], origin, ix2));
  }, origin);
  return group.id;
}

function nextSiblingIndex(ix: NodeIndex, n: NodeData) {
  const sib = childrenOf(ix, n.parentId!);
  const i = sib.findIndex((s) => s.id === n.id);
  return sib[i + 1]?.index ?? null;
}

/** Ctrl+Shift+G: дети уходят в родителя группы на её место, группа удаляется. */
export function ungroupNode(doc: Y.Doc, groupId: string, origin: unknown = LOCAL_ORIGIN): string[] {
  const ix = buildIndex(docToSnapshot(doc).nodes);
  const g = ix.byId[groupId];
  if (!g || g.type !== "group" || !g.parentId) return [];
  const kids = childrenOf(ix, groupId);
  const keys = indicesBetween(g.index, nextSiblingIndex(ix, g), kids.length);
  doc.transact(() => {
    kids.forEach((k, i) => moveNode(doc, k.id, g.parentId!, keys[i], origin, ix));
    nodesMap(doc).delete(groupId);
  }, origin);
  return kids.map((k) => k.id);
}

/**
 * Пересчёт рамки группы по детям (после перемещения/ресайза детей). Только для неповёрнутой группы:
 * группа сдвигается к новому углу, дети — обратно, позиция на экране не меняется.
 */
export function fitGroup(doc: Y.Doc, groupId: string, origin: unknown = LOCAL_ORIGIN) {
  const ix = buildIndex(docToSnapshot(doc).nodes);
  const g = ix.byId[groupId];
  if (!g || g.type !== "group" || g.rotation) return;
  const kids = childrenOf(ix, groupId);
  if (!kids.length) {
    doc.transact(() => nodesMap(doc).delete(groupId), origin);
    return;
  }
  const boxes = kids.map((k) => {
    const m = localMatrix(k);
    const pts = [
      { x: 0, y: 0 },
      { x: k.w, y: 0 },
      { x: k.w, y: k.h },
      { x: 0, y: k.h },
    ].map((p) => apply(m, p));
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  });
  const bb = unionBounds(boxes)!;
  if (Math.abs(bb.x) < 1e-6 && Math.abs(bb.y) < 1e-6 && Math.abs(bb.w - g.w) < 1e-6 && Math.abs(bb.h - g.h) < 1e-6) return;
  const patches: Record<string, Partial<NodeData>> = {
    [groupId]: { x: round6(g.x + bb.x), y: round6(g.y + bb.y), w: round6(bb.w), h: round6(bb.h) },
  };
  for (const k of kids) patches[k.id] = { x: round6(k.x - bb.x), y: round6(k.y - bb.y) };
  updateNodes(doc, patches, origin);
}

// ---------- z-порядок ----------

export function reorder(doc: Y.Doc, ids: string[], how: "front" | "back" | "forward" | "backward", origin: unknown = LOCAL_ORIGIN) {
  const ix = buildIndex(docToSnapshot(doc).nodes);
  const byParent = new Map<string, NodeData[]>();
  for (const id of ids) {
    const n = ix.byId[id];
    if (!n?.parentId) continue;
    const l = byParent.get(n.parentId) ?? [];
    l.push(n);
    byParent.set(n.parentId, l);
  }
  const patches: Record<string, Partial<NodeData>> = {};
  for (const [pid, sel] of byParent) {
    const sib = childrenOf(ix, pid);
    const selIds = new Set(sel.map((s) => s.id));
    const ordered = sel.sort(compareNodes);
    if (how === "front") {
      const keys = indicesBetween(sib[sib.length - 1].index, null, ordered.length);
      ordered.forEach((n, i) => (patches[n.id] = { index: keys[i] }));
    } else if (how === "back") {
      const keys = indicesBetween(null, sib[0].index, ordered.length);
      ordered.forEach((n, i) => (patches[n.id] = { index: keys[i] }));
    } else {
      const rest = sib.filter((s) => !selIds.has(s.id));
      for (const n of how === "forward" ? [...ordered].reverse() : ordered) {
        const cur = sib.findIndex((s) => s.id === n.id);
        if (how === "forward") {
          const above = sib.slice(cur + 1).find((s) => !selIds.has(s.id));
          if (!above) continue;
          const ai = rest.findIndex((s) => s.id === above.id);
          patches[n.id] = { index: indexBetween(above.index, rest[ai + 1]?.index ?? null) };
        } else {
          const below = [...sib.slice(0, cur)].reverse().find((s) => !selIds.has(s.id));
          if (!below) continue;
          const bi = rest.findIndex((s) => s.id === below.id);
          patches[n.id] = { index: indexBetween(rest[bi - 1]?.index ?? null, below.index) };
        }
      }
    }
  }
  updateNodes(doc, patches, origin);
}

// ---------- документ целиком ----------

/** Новый дизайн-документ: meta + первая страница. */
export function initDesignDoc(doc: Y.Doc, opts: { pageName?: string; createdAt?: string } = {}) {
  const pageId = newId();
  doc.transact(() => {
    const meta = metaMap(doc);
    meta.set("format", YJS_FORMAT);
    meta.set("schemaVersion", YJS_SCHEMA_VERSION);
    meta.set("createdAt", opts.createdAt ?? new Date().toISOString());
    nodesMap(doc).set(pageId, nodeToYMap(defaultNode("page", { id: pageId, name: opts.pageName ?? "Страница 1", index: "a0" })));
  }, "init");
  return pageId;
}

/** Снимок §2.1 → новый Y.Doc (пример/импорт/тесты). */
export function snapshotToDoc(snap: DocSnapshot, doc: Y.Doc = new Y.Doc()) {
  doc.transact(() => {
    const meta = metaMap(doc);
    for (const [k, v] of Object.entries(Object.assign({ format: YJS_FORMAT, schemaVersion: YJS_SCHEMA_VERSION }, snap.meta))) meta.set(k, v);
    const nodes = nodesMap(doc);
    for (const n of Object.values(snap.nodes)) nodes.set(n.id, nodeToYMap(n));
  }, "init");
  return doc;
}

export function encodeDoc(doc: Y.Doc) {
  return Y.encodeStateAsUpdate(doc);
}

/** Количество объектов без страниц (CanvasFile.elementCount). */
export function countNodes(doc: Y.Doc) {
  let n = 0;
  nodesMap(doc).forEach((m) => {
    if (m instanceof Y.Map && m.get("type") !== "page") n++;
  });
  return n;
}

export function newUndoManager(doc: Y.Doc) {
  return new Y.UndoManager([nodesMap(doc), metaMap(doc)], {
    trackedOrigins: new Set([LOCAL_ORIGIN]),
    captureTimeout: 400,
  });
}

/**
 * Восстановление «вперёд» (SCHEMA §2.2, как в сайдкаре): текущий документ приводится к снимку новыми операциями —
 * история не переписывается, у других клиентов это обычная правка (слияние без конфликтов).
 */
export function restoreSnapshot(doc: Y.Doc, snap: DocSnapshot, origin: unknown = LOCAL_ORIGIN) {
  const nodes = nodesMap(doc);
  doc.transact(() => {
    for (const id of [...nodes.keys()]) if (!snap.nodes[id]) nodes.delete(id);
    for (const [id, data] of Object.entries(snap.nodes)) {
      const m = nodes.get(id);
      if (!(m instanceof Y.Map)) {
        nodes.set(id, nodeToYMap(data));
        continue;
      }
      const cur = readNode(m);
      for (const key of [...m.keys()]) if (!(key in data) && !(key === "text" && data.text !== undefined)) m.delete(key);
      for (const [key, value] of Object.entries(data)) {
        if (NEVER_WRITE.has(key)) continue;
        if (TEXT_KEYS.has(key)) {
          const same = cur.text === value && sameJson(cur.runs ?? [], data.runs ?? []);
          if (same) continue;
          const t = new Y.Text();
          m.set(key, t);
          writeText(t, String(value ?? ""), data.runs);
          continue;
        }
        if (!sameJson(m.get(key), value)) m.set(key, clone(value));
      }
    }
  }, origin);
}
