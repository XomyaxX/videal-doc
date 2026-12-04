/**
 * Каркас «Фото»: только чтение библиотеки CRM (`GET /api/library?kind=image`).
 * Внешний фотосток не вызывается. Файл копируется в ассет холста и вставляется одним undo.
 * На холст попадают JPEG, PNG, WebP и GIF — те же типы, что принимает слот картинки.
 */
import { isCanvasImageFile } from "@/lib/canvas-media";
import { defaultNode, type NodeData, type NodeIndex } from "@/lib/canvas-ydoc";
import type * as Y from "yjs";
import { appendIndexes, commitInsert } from "./api";

export const PHOTO_SOURCE = "library";
export const PHOTO_LIMIT = 24;
const MAX_EDGE = 800;

export type LibraryPhoto = {
  itemId: string;
  fileId: string;
  title: string;
  name: string;
  fileName: string;
  fileUrl: string;
  thumbUrl: string;
  mime: string;
};

const EXT_BY_MIME: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/gif": ".gif",
};

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** Только свой путь библиотеки. Чужой адрес, в том числе фотосток, отбрасывается. */
export function safeLibraryPath(url: unknown): string | null {
  if (typeof url !== "string" || !url.startsWith("/api/library/")) return null;
  const lower = url.toLowerCase();
  if (lower.includes("://") || lower.includes("unsplash") || lower.includes("\\")) return null;
  return url;
}

export function librarySearchUrl(q: string): string {
  const sp = new URLSearchParams();
  sp.set("kind", "image");
  sp.set("q", q.trim());
  return `/api/library?${sp.toString()}`;
}

export function photoLabel(title: string, fileName: string): string {
  const fromFile = fileName.replace(/\.[^.]+$/, "").trim();
  const base = fromFile || title.trim() || "Фото";
  return base.slice(0, 80);
}

export function photoUploadName(photo: Pick<LibraryPhoto, "fileName" | "name" | "mime">): string {
  if (/\.(jpe?g|png|webp|gif)$/i.test(photo.fileName)) return photo.fileName.slice(0, 120);
  const mime = photo.mime.split(";")[0].trim().toLowerCase();
  return `${photo.name}${EXT_BY_MIME[mime] || ".jpg"}`.slice(0, 120);
}

function pushPhoto(out: LibraryPhoto[], itemId: string, title: string, file: Record<string, unknown>) {
  if (out.length >= PHOTO_LIMIT) return;
  const fileName = str(file.originalName) || str(file.name);
  const mime = str(file.mimeType) || str(file.mime);
  const fileUrl = safeLibraryPath(file.fileUrl);
  if (!fileUrl || !isCanvasImageFile({ type: mime, name: fileName })) return;
  const thumb = safeLibraryPath(file.thumbUrl) || "";
  const name = photoLabel(title, fileName);
  out.push({
    itemId,
    fileId: str(file.id) || fileUrl,
    title,
    name,
    fileName: fileName || photoUploadName({ fileName: "", name, mime }),
    fileUrl,
    thumbUrl: thumb,
    mime,
  });
}

/** Ответ `GET /api/library`: картинки, которые холст умеет принять. Не больше PHOTO_LIMIT. */
export function parseLibraryPhotos(payload: unknown): LibraryPhoto[] {
  const root = asRecord(payload);
  const rows = Array.isArray(root?.rows) ? root.rows : Array.isArray(payload) ? payload : [];
  const out: LibraryPhoto[] = [];
  for (const row of rows) {
    const item = asRecord(row);
    if (!item || item.kind === "folder" || item.isFolder === true) continue;
    const itemId = str(item.id);
    if (!itemId) continue;
    const title = str(item.title) || str(item.originalName);
    const files = Array.isArray(item.files) ? item.files : [];
    if (files.length) {
      for (const file of files) {
        const rec = asRecord(file);
        if (rec) pushPhoto(out, itemId, title, rec);
      }
    } else {
      pushPhoto(out, itemId, title, item);
    }
    if (out.length >= PHOTO_LIMIT) break;
  }
  return out;
}

/** Как вставка с диска: длинная сторона не больше 800, мелкое фото не увеличивается. */
export function fitImageBox(width: number, height: number): { w: number; h: number } {
  const iw = Number.isFinite(width) && width > 0 ? width : 400;
  const ih = Number.isFinite(height) && height > 0 ? height : 300;
  const k = Math.min(1, MAX_EDGE / Math.max(iw, ih));
  return { w: Math.max(1, Math.round(iw * k)), h: Math.max(1, Math.round(ih * k)) };
}

export function insertPhoto(
  doc: Y.Doc,
  pageId: string,
  origin: { x: number; y: number },
  asset: { assetId: string; w: number; h: number; name: string },
  stopUndo?: () => void,
): string {
  const [index] = appendIndexes(doc, pageId, 1);
  const node = defaultNode("image", {
    parentId: pageId,
    index,
    x: origin.x,
    y: origin.y,
    w: asset.w,
    h: asset.h,
    assetId: asset.assetId,
    fit: "fill",
    name: asset.name.slice(0, 80) || "Фото",
  });
  commitInsert(doc, [node], stopUndo);
  return node.id;
}

/** Одно выделенное фото с ассетом — для ярлыка «Убрать фон». */
export function selectedCanvasImage(ix: NodeIndex, selected: string[]): NodeData | null {
  if (selected.length !== 1) return null;
  const n = ix.byId[selected[0]];
  if (!n || n.type !== "image" || typeof n.assetId !== "string" || !n.assetId) return null;
  return n;
}
