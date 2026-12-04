"use client";

import { useEffect, useState, type PointerEvent as ReactPointerEvent } from "react";
import { absMatrix, apply, invert, matRotation, type NodeData, type NodeIndex } from "@/lib/canvas-ydoc";
import { toScreen, type View } from "../geom";
import { displayAssetId } from "@/lib/canvas-design/image-edit/edit-doc";
import {
  cropAspectRatio,
  moveCropPlace,
  placeWithAspect,
  pointerRotationDelta,
  readCropPlace,
  rotateCropPlace,
  roundCropPlace,
  scaleCropCorner,
  type CropAspect,
  type CropCorner,
  type CropPlace,
} from "@/lib/canvas-design/image-edit/crop-place";

const ASPECTS: { id: CropAspect; label: string }[] = [
  { id: "free", label: "Свободно" },
  { id: "1:1", label: "1:1" },
  { id: "4:3", label: "4:3" },
  { id: "16:9", label: "16:9" },
  { id: "source", label: "Как у фото" },
];

const CORNERS: CropCorner[] = ["nw", "ne", "sw", "se"];

/**
 * Ручки обрезки поверх выделенной картинки в режиме «Обрезать».
 * Жест пишется в документ один раз, на отпускании. Файл не меняется.
 */
export function ImageCropOverlay({
  node,
  ix,
  view,
  canvasId,
  pageId,
  onCommit,
}: {
  node: NodeData;
  ix: NodeIndex;
  view: View;
  canvasId: string;
  pageId: string;
  onCommit: (patch: Partial<NodeData>) => void;
}) {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [aspect, setAspect] = useState<CropAspect>("source");
  const [live, setLive] = useState<CropPlace | null>(null);
  const src = displayAssetId(node);

  useEffect(() => {
    if (!src) return;
    const el = new window.Image();
    let dead = false;
    el.onload = () => {
      if (!dead) setImg(el);
    };
    el.src = `/api/canvas/${canvasId}/assets/${src}`;
    return () => {
      dead = true;
    };
  }, [canvasId, src]);

  if (!onPage(ix, node.id, pageId) || !img) return null;
  const iw = img.naturalWidth;
  const ih = img.naturalHeight;
  if (!iw || !ih) return null;

  const place = live ?? readCropPlace(node.imageCrop, iw, ih, node.w, node.h);
  const m = absMatrix(ix, node.id);
  const nodeScaleX = Math.hypot(m[0], m[1]) * view.scale;
  const nodeScaleY = Math.hypot(m[2], m[3]) * view.scale;
  const screenRot = matRotation(m);
  const nodeCenter = toScreen(view, apply(m, { x: node.w / 2, y: node.h / 2 }));
  const nodeSw = node.w * nodeScaleX;
  const nodeSh = node.h * nodeScaleY;
  const imgCenter = toScreen(view, apply(m, { x: place.ox * node.w + (place.sw * node.w) / 2, y: place.oy * node.h + (place.sh * node.h) / 2 }));
  const imgSw = place.sw * node.w * nodeScaleX;
  const imgSh = place.sh * node.h * nodeScaleY;
  const imgRot = screenRot + place.rotation;

  const commit = (next: CropPlace) => onCommit({ imageCrop: roundCropPlace(next) });

  const begin = (e: ReactPointerEvent, kind: "move" | "rotate" | CropCorner) => {
    e.stopPropagation();
    e.preventDefault();
    const origin = place;
    const sx = e.clientX;
    const sy = e.clientY;
    const ratio = cropAspectRatio(aspect, iw, ih);
    const move = (ev: PointerEvent) => {
      const worldDx = (ev.clientX - sx) / view.scale;
      const worldDy = (ev.clientY - sy) / view.scale;
      const inv = invert(m);
      const dx = inv[0] * worldDx + inv[2] * worldDy;
      const dy = inv[1] * worldDx + inv[3] * worldDy;
      if (kind === "move") setLive(moveCropPlace(origin, dx, dy, node.w, node.h));
      else if (kind === "rotate") {
        const delta = pointerRotationDelta(imgCenter.x, imgCenter.y, sx, sy, ev.clientX, ev.clientY);
        setLive(rotateCropPlace(origin, delta));
      } else setLive(scaleCropCorner(origin, node.w, node.h, kind, dx, dy, ratio));
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      const worldDx = (ev.clientX - sx) / view.scale;
      const worldDy = (ev.clientY - sy) / view.scale;
      const inv = invert(m);
      const dx = inv[0] * worldDx + inv[2] * worldDy;
      const dy = inv[1] * worldDx + inv[3] * worldDy;
      const next =
        kind === "move"
          ? moveCropPlace(origin, dx, dy, node.w, node.h)
          : kind === "rotate"
            ? rotateCropPlace(origin, pointerRotationDelta(imgCenter.x, imgCenter.y, sx, sy, ev.clientX, ev.clientY))
            : scaleCropCorner(origin, node.w, node.h, kind, dx, dy, ratio);
      setLive(null);
      commit(next);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const pickAspect = (id: CropAspect) => {
    setAspect(id);
    const ratio = cropAspectRatio(id, iw, ih);
    if (ratio) commit(placeWithAspect(place, node.w, node.h, ratio));
  };

  return (
    <div className="ic-root" data-testid="image-crop-overlay">
      <div
        className="ic-clip"
        style={{
          left: nodeCenter.x,
          top: nodeCenter.y,
          width: nodeSw,
          height: nodeSh,
          transform: `translate(-50%, -50%) rotate(${screenRot}deg)`,
        }}
      >
        <div
          style={{
            position: "absolute",
            left: place.ox * nodeSw,
            top: place.oy * nodeSh,
            width: place.sw * nodeSw,
            height: place.sh * nodeSh,
            transform: `rotate(${place.rotation}deg)`,
            transformOrigin: "center",
            backgroundImage: `url("${img.src}")`,
            backgroundSize: "100% 100%",
          }}
        />
      </div>
      <div
        className="ic-bar"
        style={{ left: nodeCenter.x, top: nodeCenter.y - nodeSh / 2 - 36 }}
      >
        {ASPECTS.map((a) => (
          <button
            key={a.id}
            type="button"
            className="vd-canvas-btn"
            data-testid={`image-crop-aspect-${a.id}`}
            aria-pressed={aspect === a.id}
            title="Пропорции картинки внутри рамки"
            onClick={() => pickAspect(a.id)}
          >
            {a.label}
          </button>
        ))}
        <button type="button" className="vd-canvas-btn" data-testid="image-crop-rot-ccw" title="Поворот заливки на 90° против часовой" onClick={() => commit(rotateCropPlace(place, -90))}>
          −90°
        </button>
        <button type="button" className="vd-canvas-btn" data-testid="image-crop-rot-cw" title="Поворот заливки на 90° по часовой" onClick={() => commit(rotateCropPlace(place, 90))}>
          +90°
        </button>
      </div>
      <div
        className="ic-image"
        data-testid="image-crop-move"
        style={{
          left: imgCenter.x,
          top: imgCenter.y,
          width: Math.max(8, imgSw),
          height: Math.max(8, imgSh),
          transform: `translate(-50%, -50%) rotate(${imgRot}deg)`,
        }}
        onPointerDown={(e) => begin(e, "move")}
      >
        <div className="ic-fade" style={{ backgroundImage: `url("${img.src}")` }} />
        <button type="button" className="ic-rot" data-testid="image-crop-rotate" title="Крутить заливку" aria-label="Крутить заливку" onPointerDown={(e) => begin(e, "rotate")} />
        {CORNERS.map((c) => (
          <button
            key={c}
            type="button"
            className={`ic-handle ic-${c}`}
            data-testid={`image-crop-${c}`}
            aria-label={`Угол ${c}`}
            onPointerDown={(e) => begin(e, c)}
          />
        ))}
      </div>
    </div>
  );
}

function onPage(ix: NodeIndex, id: string, pageId: string) {
  let cur: string | null = id;
  const seen = new Set<string>();
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    const n: NodeData | undefined = ix.byId[cur];
    if (!n) return false;
    if (n.type === "page") return n.id === pageId;
    cur = n.parentId;
  }
  return false;
}
