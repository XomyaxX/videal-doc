"use client";

import type { NodeData } from "@/lib/canvas-ydoc";
import { TILE_SCALE_MAX, TILE_SCALE_MIN, tileScaleOf } from "@/lib/canvas-design/image-edit/fit-mode";

/** Подсказка режима «Обрезать»: ручки на холсте, файл не переписывается. */
export function ImageCropHint({ node }: { node: NodeData }) {
  if (node.type !== "image" || node.fit !== "crop") return null;
  return (
    <p className="mt-1 text-[length:var(--cv-fs-11)] text-muted" data-testid="image-crop-hint">
      Тяните фото и углы на холсте. Пропорции и поворот заливки — на рамке. Двойной щелчок открывает редактор пикселей.
    </p>
  );
}

/** Масштаб плитки. У зрителя ползунок есть, но выключен. */
export function ImageFitControls({
  node,
  readOnly,
  onPatch,
}: {
  node: NodeData;
  readOnly: boolean;
  onPatch: (patch: Partial<NodeData>) => void;
}) {
  if (node.type !== "image" || node.fit !== "tile") return null;
  const scale = tileScaleOf(node.tileScale);
  return (
    <label className="mt-1.5 flex items-center gap-2 text-[length:var(--cv-fs-12)]">
      Масштаб плитки
      <input
        type="range"
        min={TILE_SCALE_MIN}
        max={TILE_SCALE_MAX}
        step={1}
        value={scale}
        disabled={readOnly}
        data-testid="image-tile-scale"
        aria-label="Масштаб плитки"
        title="Масштаб плитки, проценты от размера файла. 100% — пиксель в пиксель"
        onChange={(e) => onPatch({ tileScale: Number(e.target.value) })}
      />
      <span>{Math.round(scale)}%</span>
    </label>
  );
}
