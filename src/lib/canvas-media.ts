// Типы фото «Холста» — единый источник для UI и сервера (без серверных зависимостей: импортируется и в клиент).
// GIF принимается: на холст идёт первый кадр PNG (превью), оригинал хранится и открывается по клику (PLAN §9.5).

export type CanvasImageType = { mime: string; ext: string[]; label: string };

export const CANVAS_IMAGE_TYPES: readonly CanvasImageType[] = [
  { mime: "image/jpeg", ext: [".jpg", ".jpeg"], label: "JPEG" },
  { mime: "image/png", ext: [".png"], label: "PNG" },
  { mime: "image/webp", ext: [".webp"], label: "WebP" },
  { mime: "image/gif", ext: [".gif"], label: "GIF" },
];

export const CANVAS_IMAGE_MIMES: readonly string[] = CANVAS_IMAGE_TYPES.map((t) => t.mime);
/** Для <input accept>: MIME + расширения (Windows-проводник фильтрует по расширению). */
export const CANVAS_IMAGE_ACCEPT = CANVAS_IMAGE_TYPES.flatMap((t) => [t.mime, ...t.ext]).join(",");
/** «JPEG, PNG, WebP или GIF» */
export const CANVAS_IMAGE_LABEL = (() => {
  const l = CANVAS_IMAGE_TYPES.map((t) => t.label);
  return l.length > 1 ? `${l.slice(0, -1).join(", ")} или ${l[l.length - 1]}` : l[0];
})();
/** Типы, у которых на холст идёт кадр-превью PNG, а не сам файл. */
export const CANVAS_STILL_FRAME_MIMES: readonly string[] = ["image/gif"];

export const DEFAULT_CANVAS_MAX_IMAGE_MB = 25;

export function isCanvasImageMime(mime: string | null | undefined): boolean {
  return !!mime && CANVAS_IMAGE_MIMES.includes(mime.split(";")[0].trim().toLowerCase());
}

/** Файл из браузера: по MIME, а если браузер его не дал — по расширению. */
export function isCanvasImageFile(f: { type?: string; name?: string }): boolean {
  if (f.type) return isCanvasImageMime(f.type);
  const n = (f.name || "").toLowerCase();
  return CANVAS_IMAGE_TYPES.some((t) => t.ext.some((e) => n.endsWith(e)));
}

/** Лимит из env (МБ, единица 2^20); пусто/мусор → умолчание 25. */
export function parseMaxImageMb(raw: string | undefined | null): number {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_CANVAS_MAX_IMAGE_MB;
}

export function formatMb(bytes: number): string {
  const mb = bytes / 1024 / 1024;
  if (mb >= 1024) {
    const gb = mb / 1024;
    return `${Number.isInteger(gb) ? gb : Math.round(gb * 10) / 10} ГБ`;
  }
  return `${Number.isInteger(mb) ? mb : Math.round(mb * 10) / 10} МБ`;
}

/** Кусок загрузки больших файлов Холста (клиент и сервер): ниже client_max_body_size любого прокси (51: 1024m, www: 5g). */
export const CANVAS_CHUNK_BYTES = 16 * 1024 * 1024;

/** Лимиты, которые сервер отдаёт клиенту (props страницы и GET /api/canvas/limits). */
export type CanvasLimits = {
  maxImageBytes: number;
  imageMimes: string[];
  accept: string;
  label: string;
  /** 2.1b (assets-pipeline): включены ли типы и их лимиты — сервер решает по env, UI только показывает. */
  heic?: { enabled: boolean; maxBytes: number; browserConvert: boolean };
  video?: { enabled: boolean; maxBytes: number };
  svg?: { enabled: boolean; maxBytes: number };
};

/** Видео, которое Холст умеет принимать (при CANVAS_ACCEPT_VIDEO): MP4, WebM, MOV. */
const CANVAS_VIDEO_MIMES = ["video/mp4", "video/webm", "video/quicktime"];
const CANVAS_VIDEO_EXT = [".mp4", ".webm", ".mov", ".m4v"];

export function isCanvasVideoFile(f: { type?: string; name?: string }): boolean {
  const t = (f.type || "").split(";")[0].trim().toLowerCase();
  if (t && (CANVAS_VIDEO_MIMES.includes(t) || t === "video/x-m4v")) return true;
  const n = (f.name || "").toLowerCase();
  return CANVAS_VIDEO_EXT.some((e) => n.endsWith(e));
}

