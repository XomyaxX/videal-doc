"use client";

import type { NodeData } from "@/lib/canvas-ydoc";
import { TILE_SCALE_MAX, TILE_SCALE_MIN, imageFitMode } from "@/lib/canvas-design/image-edit/fit-mode";
import { nextFillRotation, patchImageFill, readImageFill, type ImageFillPatch } from "@/lib/canvas-design/image-edit/fill-image";
import type { FigmaAdjust } from "@/lib/canvas-design/image-edit/figma-adjust";
import { ImageAdjustControls } from "./ImageAdjustControls";

const SHAPES = new Set(["rect", "ellipse", "frame"]);

/** Свойства заливки-картинки. Видна, когда fills[i].type === "image". */
export function ImageFillPanel({
  node,
  index,
  readOnly,
  canvasId,
  onPatch,
}: {
  node: NodeData;
  index: number;
  readOnly: boolean;
  canvasId: string;
  onPatch: (patch: Partial<NodeData>) => void;
}) {
  if (!SHAPES.has(node.type)) return null;
  const raw = node.fills?.[index];
  const fill = readImageFill(raw);
  if (!fill) return null;
  const stored = raw && typeof raw === "object" ? (raw as { adjustments?: unknown }).adjustments : undefined;

  const apply = (patch: ImageFillPatch) => {
    if (readOnly) return;
    const next = patchImageFill(node.fills, index, patch);
    if (next) onPatch(next);
  };

  return (
    <div className="mt-1 flex basis-full flex-col gap-1" data-testid="image-fill-panel">
      <div className="flex flex-wrap items-center gap-1">
        <select
          className="rounded border border-line px-1 py-0.5 text-[length:var(--cv-fs-12)]"
          value={fill.fit}
          disabled={readOnly}
          aria-label="Режим заливки картинки"
          data-testid="image-fill-fit"
          title="Заполнить, вписать, обрезать или плитка"
          onChange={(e) => apply({ fit: imageFitMode(e.target.value) })}
        >
          <option value="fill">Заполнить</option>
          <option value="fit">Вписать</option>
          <option value="crop">Обрезать</option>
          <option value="tile">Плитка</option>
        </select>
        <button
          type="button"
          className="vd-canvas-btn px-1.5 py-0 text-[length:var(--cv-fs-11)]"
          disabled={readOnly}
          data-testid="image-fill-rot-ccw"
          title="Поворот заливки на 90° против часовой"
          onClick={() => apply({ fillRotation: nextFillRotation(fill.rotation, -90) })}
        >
          −90°
        </button>
        <button
          type="button"
          className="vd-canvas-btn px-1.5 py-0 text-[length:var(--cv-fs-11)]"
          disabled={readOnly}
          data-testid="image-fill-rot-cw"
          title="Поворот заливки на 90° по часовой"
          onClick={() => apply({ fillRotation: nextFillRotation(fill.rotation, 90) })}
        >
          +90°
        </button>
        <span className="text-[length:var(--cv-fs-11)] text-muted" data-testid="image-fill-rotation">
          {fill.rotation}°
        </span>
        {fill.assetId ? (
          <a
            className="text-[length:var(--cv-fs-12)] text-navy underline"
            data-testid="image-fill-file"
            href={`/api/canvas/${canvasId}/assets/${fill.assetId}?original=1`}
            target="_blank"
            rel="noreferrer"
          >
            Файл
          </a>
        ) : (
          <span className="text-[length:var(--cv-fs-11)] text-muted" data-testid="image-fill-empty">
            Файл картинки ещё не выбран.
          </span>
        )}
      </div>
      {fill.fit === "tile" ? (
        <label className="flex items-center gap-2 text-[length:var(--cv-fs-12)]">
          Масштаб плитки
          <input
            type="range"
            min={TILE_SCALE_MIN}
            max={TILE_SCALE_MAX}
            step={1}
            value={fill.tileScale}
            disabled={readOnly}
            data-testid="image-fill-tile"
            aria-label="Масштаб плитки заливки"
            title="Масштаб плитки, проценты от размера файла"
            onChange={(e) => apply({ tileScale: Number(e.target.value) })}
          />
          <span>{Math.round(fill.tileScale)}%</span>
        </label>
      ) : null}
      {fill.fit === "crop" ? (
        <p className="text-[length:var(--cv-fs-11)] text-muted" data-testid="image-fill-crop-hint">
          Фото заполняет фигуру. Поворот заливки — кнопки ±90°. Файл не меняется.
        </p>
      ) : null}
      <ImageAdjustControls
        key={`${node.id}:${index}`}
        node={node}
        readOnly={readOnly}
        liveId={`fill:${node.id}:${index}`}
        source={stored}
        onPatch={(patch) => {
          const value = patch.adjustments;
          apply({ adjustments: value && typeof value === "object" ? (value as FigmaAdjust) : null });
        }}
      />
    </div>
  );
}
