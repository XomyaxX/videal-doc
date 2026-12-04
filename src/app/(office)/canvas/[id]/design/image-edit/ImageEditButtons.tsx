"use client";

import type { NodeData } from "@/lib/canvas-ydoc";
import { parseEdit, resetPatch } from "@/lib/canvas-design/image-edit/edit-doc";

/** Кнопки секции «Фото». Зритель их не видит. */
/** Размеры исходного файла (для рамки после сброса). Нет ответа — null, рамка остаётся. */
async function baseSize(canvasId: string, assetId: string): Promise<{ width: number; height: number } | null> {
  try {
    const res = await fetch(`/api/canvas/${canvasId}/assets/${encodeURIComponent(assetId)}`);
    if (!res.ok) return null;
    const bmp = await createImageBitmap(await res.blob());
    const out = { width: bmp.width, height: bmp.height };
    bmp.close();
    return out;
  } catch {
    return null;
  }
}

export function ImageEditButtons({
  node,
  readOnly,
  onEdit,
  onReset,
  canvasId,
}: {
  node: NodeData;
  readOnly: boolean;
  canvasId?: string;
  onEdit: () => void;
  onReset: (patch: ReturnType<typeof resetPatch>) => void;
}) {
  if (readOnly || node.type !== "image" || !node.assetId) return null;
  const edit = parseEdit(node.edit);
  const dirty = Boolean(edit && (edit.ops.length > 0 || edit.resultAssetId));
  return (
    <div className="mt-1.5 flex flex-wrap gap-1">
      <button type="button" className="vd-canvas-btn" data-testid="image-edit-open" title="Редактировать фото. Двойной щелчок по картинке делает то же" onClick={onEdit}>
        Редактировать
      </button>
      {dirty ? (
        <button type="button" className="vd-canvas-btn" data-testid="image-edit-reset" title="Вернуть исходный файл и снять стек правок" onClick={async () => {
          const id = edit?.baseAssetId;
          onReset(resetPatch(node, canvasId && id ? await baseSize(canvasId, id) : null));
        }}>
          Сбросить правки
        </button>
      ) : null}
    </div>
  );
}
