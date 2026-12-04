/**
 * Настройки экспорта узла (как в Figma): масштаб или ширина, формат, суффикс, имя файла.
 * Поле `exportSettings` на узле необязательное — старый документ без него открывается как раньше.
 */

export const EXPORT_SCALES = [0.5, 1, 2, 3, 4] as const;
export type ExportScale = (typeof EXPORT_SCALES)[number];
export type ExportFormat = "png" | "jpg" | "svg" | "pdf";
export type ExportConstraint = "scale" | "width";

export type ExportSetting = {
  id: string;
  constraint: ExportConstraint;
  /** Одно из 0.5 / 1 / 2 / 3 / 4, когда constraint = scale. */
  scale: number;
  /** Ширина результата в пикселях, когда constraint = width. */
  width: number;
  format: ExportFormat;
  /** Хвост имени без расширения. Пусто — для масштаба ≠ 1 подставится @2x, для ширины @w512. */
  suffix: string;
};

export type ExportNodeInfo = {
  id: string;
  name: string;
  type: string;
  parentId: string | null;
  index: string;
  w: number;
  h: number;
  visible?: boolean;
  exportSettings?: unknown;
  /** Прямоугольник области экспорта (срез). */
  slice?: boolean;
};

export type PlannedFile = {
  nodeId: string;
  setting: ExportSetting;
  fileName: string;
  width: number;
  height: number;
  scale: number;
};

export type ExportPlan = {
  files: PlannedFile[];
  zipName: string;
};

export const EXPORT_EVENT = "vd-c-export";
export type ExportCommand = "settings" | "copy-png" | "copy-svg";

const FORMATS = new Set<ExportFormat>(["png", "jpg", "svg", "pdf"]);

export function newExportId(): string {
  const abc = "abcdefghijklmnopqrstuvwxyz0123456789";
  let s = "e";
  for (let i = 0; i < 8; i++) s += abc[Math.floor(Math.random() * abc.length)];
  return s;
}

export function defaultExportSetting(id = "default"): ExportSetting {
  return { id, constraint: "scale", scale: 1, width: 512, format: "png", suffix: "" };
}

function nearestScale(n: number): ExportScale {
  if (!Number.isFinite(n)) return 1;
  let best: ExportScale = 1;
  for (const s of EXPORT_SCALES) {
    if (Math.abs(s - n) < Math.abs(best - n)) best = s;
  }
  return best;
}

/** Читает список с узла. Мусор и неизвестный формат отбрасываются. */
export function readExportSettings(raw: unknown): ExportSetting[] {
  if (!Array.isArray(raw)) return [];
  const out: ExportSetting[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    const format = typeof o.format === "string" && FORMATS.has(o.format as ExportFormat) ? (o.format as ExportFormat) : null;
    if (!format) continue;
    const constraint: ExportConstraint = o.constraint === "width" ? "width" : "scale";
    const scale = nearestScale(Number(o.scale));
    const width = Math.max(1, Math.round(Number(o.width) || 512));
    const id = typeof o.id === "string" && o.id.trim() ? o.id.trim().slice(0, 40) : `e${out.length + 1}`;
    const suffix = (typeof o.suffix === "string" ? o.suffix : "").replace(/[\\/:*?"<>|\u0000-\u001f]/g, "").slice(0, 40);
    out.push({ id, constraint, scale, width, format, suffix });
  }
  return out;
}

/** Пиксели результата и множитель для растеризации. Нулевая сторона узла считается как 1. */
export function outputSize(w: number, h: number, s: Pick<ExportSetting, "constraint" | "scale" | "width">): { width: number; height: number; scale: number } {
  const bw = Math.max(1, Number.isFinite(w) ? w : 1);
  const bh = Math.max(1, Number.isFinite(h) ? h : 1);
  if (s.constraint === "width") {
    const width = Math.max(1, Math.round(s.width || 1));
    const scale = width / bw;
    return { width, height: Math.max(1, Math.round(bh * scale)), scale };
  }
  const scale = s.scale > 0 && Number.isFinite(s.scale) ? s.scale : 1;
  return { width: Math.max(1, Math.round(bw * scale)), height: Math.max(1, Math.round(bh * scale)), scale };
}

export function safeStem(name: string): string {
  const s = name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "_").replace(/\s+/g, " ").trim();
  return (s || "узел").slice(0, 80);
}

function autoSuffix(s: ExportSetting): string {
  if (s.suffix) return s.suffix;
  if (s.constraint === "width") return `@w${Math.max(1, Math.round(s.width || 1))}`;
  if (s.scale !== 1) return `@${s.scale}x`;
  return "";
}

function extOf(format: ExportFormat): string {
  return format === "jpg" ? "jpg" : format;
}

function uniqueName(fileName: string, used: Set<string>): string {
  if (!used.has(fileName)) {
    used.add(fileName);
    return fileName;
  }
  const dot = fileName.lastIndexOf(".");
  const stem = dot > 0 ? fileName.slice(0, dot) : fileName;
  const ext = dot > 0 ? fileName.slice(dot) : "";
  let i = 2;
  while (used.has(`${stem}-${i}${ext}`)) i++;
  const next = `${stem}-${i}${ext}`;
  used.add(next);
  return next;
}

export function exportFileName(nodeName: string, setting: ExportSetting, used: Set<string>): string {
  return uniqueName(`${safeStem(nodeName)}${autoSuffix(setting)}.${extOf(setting.format)}`, used);
}

/** Подсказка в пустом поле суффикса: @2x или @w512. Для 1× пусто. */
export function suggestedSuffix(setting: ExportSetting): string {
  return autoSuffix({ ...setting, suffix: "" });
}

/** Имя и пиксели одной строки списка, как их увидит выгрузка. */
export function exportPreview(name: string, w: number, h: number, setting: ExportSetting): { fileName: string; width: number; height: number } {
  const size = outputSize(w, h, setting);
  return { fileName: exportFileName(name, setting, new Set()), width: size.width, height: size.height };
}

export function zipNameFor(title: string): string {
  return `${safeStem(title || "design")}-export.zip`;
}

/** id, чей предок тоже в выделении, не экспортируем отдельно — его заберёт предок. */
export function topLevelIds(ids: string[], parentOf: (id: string) => string | null, exists: (id: string) => boolean): string[] {
  const set = new Set(ids);
  const under = (id: string) => {
    let p = parentOf(id);
    const seen = new Set<string>();
    while (p && !seen.has(p)) {
      if (set.has(p)) return true;
      seen.add(p);
      p = parentOf(p);
    }
    return false;
  };
  return ids.filter((id) => exists(id) && !under(id));
}

function byIndex(a: ExportNodeInfo, b: ExportNodeInfo) {
  if (a.index < b.index) return -1;
  if (a.index > b.index) return 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function belongsToPage(id: string, byId: Map<string, ExportNodeInfo>, pageId: string): boolean {
  const seen = new Set<string>();
  let cur: string | null = id;
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    const node = byId.get(cur);
    if (!node) return false;
    if (node.type === "page") return node.id === pageId;
    cur = node.parentId;
  }
  return false;
}

/**
 * Что класть в экспорт.
 * Есть выделение — каждый верхний выделенный узел: его настройки, либо один PNG 1×.
 * Нет выделения — фреймы страницы. Если у кого-то заданы настройки, берём только их, иначе все фреймы PNG 1×.
 * Срезы этой страницы добавляются всегда: это области экспорта, даже внутри фрейма.
 * Несколько файлов вызывающий код складывает в ZIP.
 */
export function planExport(opts: { nodes: ExportNodeInfo[]; selectedIds: string[]; pageId: string; title: string }): ExportPlan {
  const byId = new Map(opts.nodes.map((n) => [n.id, n]));
  const zipName = zipNameFor(opts.title);
  const pushAll = (list: ExportNodeInfo[], used: Set<string>, files: PlannedFile[]) => {
    for (const n of list) {
      const settings = readExportSettings(n.exportSettings);
      const rows = settings.length ? settings : [defaultExportSetting()];
      for (const setting of rows) {
        const size = outputSize(n.w, n.h, setting);
        files.push({ nodeId: n.id, setting, fileName: exportFileName(n.name, setting, used), ...size });
      }
    }
  };
  const files: PlannedFile[] = [];
  const used = new Set<string>();
  const selected = topLevelIds(opts.selectedIds, (id) => byId.get(id)?.parentId ?? null, (id) => {
    const n = byId.get(id);
    return Boolean(n && n.type !== "page");
  })
    .map((id) => byId.get(id)!)
    .filter(Boolean);
  if (selected.length) {
    pushAll(selected, used, files);
    return { files, zipName };
  }
  const frames = opts.nodes.filter((n) => n.type === "frame" && n.parentId === opts.pageId && n.visible !== false).sort(byIndex);
  const slices = opts.nodes
    .filter((n) => n.slice === true && n.visible !== false && n.type !== "page" && belongsToPage(n.id, byId, opts.pageId))
    .sort(byIndex);
  const custom = frames.filter((n) => readExportSettings(n.exportSettings).length > 0);
  pushAll(custom.length ? custom : frames, used, files);
  pushAll(slices, used, files);
  return { files, zipName };
}

/** Куда копировать PNG/SVG: один фрейм целиком, иначе набор выделения, иначе страница. */
export function copyTarget(nodes: ExportNodeInfo[], selectedIds: string[], pageId: string): { rootId?: string; nodeIds?: string[] } {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const tops = topLevelIds(selectedIds, (id) => byId.get(id)?.parentId ?? null, (id) => Boolean(byId.get(id) && byId.get(id)!.type !== "page"));
  if (tops.length === 1 && byId.get(tops[0])?.type === "frame") return { rootId: tops[0] };
  if (tops.length) return { nodeIds: tops };
  return { rootId: pageId };
}

/** Меняет width/height у корня SVG, viewBox не трогает — картинка масштабируется. */
export function svgSized(svg: string, width: number, height: number): string {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  return svg.replace(/<svg\b([^>]*)>/, (_m, attrs: string) => {
    const a = attrs.replace(/\s(?:width|height)="[^"]*"/g, "");
    return `<svg${a} width="${w}" height="${h}">`;
  });
}

/** Грубая проверка, что строка — целый SVG без скрипта. */
export function isValidSvg(svg: string): boolean {
  const s = svg.trim();
  if (!/^<\?xml[\s\S]*<svg\b|^<svg\b/.test(s)) return false;
  if (!s.endsWith("</svg>")) return false;
  if (!/\bwidth="[1-9][\d.]*"/.test(s) || !/\bheight="[1-9][\d.]*"/.test(s)) return false;
  if (/<script[\s>]/i.test(s)) return false;
  const open = s.match(/<svg\b/g)?.length ?? 0;
  const close = s.match(/<\/svg>/g)?.length ?? 0;
  return open === close && open >= 1;
}
