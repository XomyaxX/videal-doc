import { isImageOp, type ImageEdit, type ImageOp, type MaskRle } from "./types";

type NodeLike = {
  type?: string;
  locked?: boolean;
  assetId?: string;
  edit?: unknown;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
};

/** Файл для правки — файл холста, не превью ≤1600 и не HEIC-исходник. */
export function editSourceStoredId(asset: { storedFileId: string; previewStoredFileId?: string | null; originalFileId?: string | null }): string {
  if (!asset.storedFileId) throw new Error("нет файла");
  return asset.storedFileId;
}

export function parseEdit(raw: unknown): ImageEdit | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.baseAssetId !== "string" || !o.baseAssetId) return null;
  if (!Array.isArray(o.ops)) return null;
  const ops = o.ops.filter(isImageOp);
  const edit: ImageEdit = { baseAssetId: o.baseAssetId, ops };
  if (typeof o.resultAssetId === "string" && o.resultAssetId) edit.resultAssetId = o.resultAssetId;
  const mask = o.mask;
  if (mask && typeof mask === "object") {
    const m = mask as MaskRle;
    if (typeof m.width === "number" && typeof m.height === "number" && Array.isArray(m.runs)) edit.mask = { width: m.width, height: m.height, runs: m.runs.filter((n) => typeof n === "number") };
  }
  return edit;
}

/** Что рисовать на холсте: результат правки, иначе сам assetId. */
export function displayAssetId(node: { assetId?: string; edit?: unknown }): string | undefined {
  const e = parseEdit(node.edit);
  if (e?.resultAssetId) return e.resultAssetId;
  return node.assetId;
}

/** С какого ассета снова открывать стек. */
export function imageEditSource(node: { assetId?: string; edit?: unknown }): string | null {
  const e = parseEdit(node.edit);
  if (e?.baseAssetId) return e.baseAssetId;
  return node.assetId ?? null;
}

export function canOpenImageEdit(node: NodeLike, canEdit: boolean): boolean {
  if (!canEdit || node.locked) return false;
  if (node.type !== "image") return false;
  return Boolean(imageEditSource(node));
}

/**
 * «Сбросить правки»: исходный файл и без стека. QA P2-17: если известны размеры исходника, рамка
 * возвращается к его пропорциям (ширина та же), а не остаётся 1:1 после обрезки.
 */
export function resetPatch(
  node: { assetId?: string; edit?: unknown; x?: number; y?: number; w?: number; h?: number },
  base?: { width: number; height: number } | null,
): { assetId?: string; edit: undefined; h?: number } {
  const e = parseEdit(node.edit);
  const out: { assetId?: string; edit: undefined; h?: number } = { assetId: e?.baseAssetId || node.assetId, edit: undefined };
  if (base && base.width > 0 && base.height > 0 && (node.w ?? 0) > 0 && (node.h ?? 0) > 0) {
    const f = frameAfterEdit({ x: node.x ?? 0, y: node.y ?? 0, w: node.w!, h: node.h! }, base.width, base.height, node.w!, node.h!);
    if (f.h !== node.h) out.h = f.h;
  }
  return out;
}

/**
 * Замена файла: x/y/w/h как были. Операции остаются (доли кадра), старый resultAssetId снимается,
 * пока вызывающий не подставит новый результат.
 */
export function replaceKeepingFrame(
  node: { x: number; y: number; w: number; h: number; edit?: unknown },
  newAssetId: string,
  resultAssetId?: string,
): { assetId: string; x: number; y: number; w: number; h: number; edit?: ImageEdit } {
  const edit = parseEdit(node.edit);
  const ops = edit?.ops ?? [];
  const patch: { assetId: string; x: number; y: number; w: number; h: number; edit?: ImageEdit } = {
    assetId: newAssetId,
    x: node.x,
    y: node.y,
    w: node.w,
    h: node.h,
  };
  if (ops.length) {
    patch.edit = { baseAssetId: newAssetId, ops };
    if (resultAssetId) patch.edit.resultAssetId = resultAssetId;
  }
  return patch;
}

/** Пропорции результата другие — ширину узла оставляем, высоту подгоняем, левый верх на месте. */
export function frameAfterEdit(
  node: { x: number; y: number; w: number; h: number },
  resultW: number,
  resultH: number,
  baseW: number,
  baseH: number,
): { x: number; y: number; w: number; h: number } {
  const same = { x: node.x, y: node.y, w: node.w, h: node.h };
  if (resultW <= 0 || resultH <= 0 || baseW <= 0 || baseH <= 0) return same;
  if (Math.abs(resultW / resultH - baseW / baseH) < 0.001) return same;
  return { x: node.x, y: node.y, w: node.w, h: Math.max(1, Math.round((node.w * resultH) / resultW)) };
}

export type AssetBytes = Record<string, Uint8Array>;

/**
 * Кладёт результат новым ключом. Байты и ссылка исходного ассета не меняются.
 * resultAssetId === baseAssetId запрещён.
 */
export function commitEdit(input: {
  assets: AssetBytes;
  baseAssetId: string;
  resultAssetId: string;
  resultBytes: Uint8Array;
  ops: ImageOp[];
  mask?: MaskRle | null;
}): { assets: AssetBytes; edit: ImageEdit } {
  const base = input.assets[input.baseAssetId];
  if (!base) throw new Error("нет исходного ассета");
  if (input.resultAssetId === input.baseAssetId) throw new Error("результат не может заменить исходный ассет");
  const assets: AssetBytes = { ...input.assets, [input.baseAssetId]: base };
  assets[input.resultAssetId] = new Uint8Array(input.resultBytes);
  const edit: ImageEdit = { baseAssetId: input.baseAssetId, ops: input.ops, resultAssetId: input.resultAssetId };
  if (input.mask && input.mask.runs.length > 0 && input.mask.runs.length < 80_000) edit.mask = input.mask;
  return { assets, edit };
}

/** Одна правка документа: поле edit (и при необходимости assetId / рамка). */
export function documentPatch(edit: ImageEdit, extra?: { assetId?: string; x?: number; y?: number; w?: number; h?: number }): { edit: ImageEdit; assetId?: string; x?: number; y?: number; w?: number; h?: number } {
  return { edit, ...extra };
}
