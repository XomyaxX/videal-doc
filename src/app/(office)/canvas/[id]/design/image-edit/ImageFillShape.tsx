"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Ellipse, Group, Image as KImage, Rect } from "react-konva";
import type { NodeData } from "@/lib/canvas-ydoc";
import { imageDrawPlan } from "@/lib/canvas-design/image-edit/fit-mode";
import { figmaAdjustIsZero, readFigmaAdjust } from "@/lib/canvas-design/image-edit/figma-adjust";
import { readImageFill, type ImageFill } from "@/lib/canvas-design/image-edit/fill-image";
import { useAdjustLive } from "./adjust-live";
import { paintFigmaAdjust } from "./adjust-paint";
import { paintQuarterTurn } from "./fill-paint";

const imgCache = new Map<string, HTMLImageElement>();

function useAssetImage(src: string | null) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!src) return;
    const hit = imgCache.get(src);
    if (hit?.complete) return;
    const el = hit ?? new window.Image();
    if (!hit) {
      el.src = src;
      imgCache.set(src, el);
    }
    if (el.complete) {
      const id = requestAnimationFrame(() => setTick((n) => n + 1));
      return () => cancelAnimationFrame(id);
    }
    const on = () => setTick((n) => n + 1);
    el.addEventListener("load", on);
    return () => el.removeEventListener("load", on);
  }, [src]);
  if (!src) return null;
  void tick;
  const hit = imgCache.get(src);
  return hit?.complete ? hit : null;
}

function clipShape(ctx: CanvasRenderingContext2D, n: NodeData) {
  const w = Math.max(1, n.w);
  const h = Math.max(1, n.h);
  ctx.beginPath();
  if (n.type === "ellipse") {
    ctx.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
    ctx.closePath();
    return;
  }
  const raw = n.cornerRadius ?? [0, 0, 0, 0];
  const lim = Math.min(w, h) / 2;
  const [tl, tr, br, bl] = raw.map((v) => Math.max(0, Math.min(lim, Number(v) || 0)));
  if (tl + tr + br + bl === 0) {
    ctx.rect(0, 0, w, h);
    ctx.closePath();
    return;
  }
  ctx.moveTo(tl, 0);
  ctx.lineTo(Math.max(tl, w - tr), 0);
  if (tr) ctx.arcTo(w, 0, w, tr, tr);
  else ctx.lineTo(w, 0);
  ctx.lineTo(w, Math.max(tr, h - br));
  if (br) ctx.arcTo(w, h, w - br, h, br);
  else ctx.lineTo(w, h);
  ctx.lineTo(bl, h);
  if (bl) ctx.arcTo(0, h, 0, h - bl, bl);
  else ctx.lineTo(0, h);
  ctx.lineTo(0, tl);
  if (tl) ctx.arcTo(0, 0, tl, 0, tl);
  else ctx.lineTo(0, 0);
  ctx.closePath();
}

function ImageFillShape({ n, fill, fillIndex, canvasId }: { n: NodeData; fill: ImageFill; fillIndex: number; canvasId: string }) {
  const img = useAssetImage(fill.assetId ? `/api/canvas/${canvasId}/assets/${fill.assetId}` : null);
  const live = useAdjustLive(`fill:${n.id}:${fillIndex}`);
  const stored = fill.adjustments;
  const adj = useMemo(() => live ?? readFigmaAdjust(stored), [live, stored]);
  const [painted, setPainted] = useState<HTMLCanvasElement | null>(null);
  const rot = fill.rotation;

  useEffect(() => {
    let dead = false;
    const id = requestAnimationFrame(() => {
      if (dead) return;
      if (!img || (figmaAdjustIsZero(adj) && rot === 0)) {
        setPainted(null);
        return;
      }
      let out: CanvasImageSource = img;
      if (!figmaAdjustIsZero(adj)) out = paintFigmaAdjust(img, adj);
      if (rot !== 0) out = paintQuarterTurn(out, rot);
      setPainted(out instanceof HTMLCanvasElement ? out : null);
    });
    return () => {
      dead = true;
      cancelAnimationFrame(id);
    };
  }, [img, adj, rot]);

  const needsPaint = !figmaAdjustIsZero(adj) || rot !== 0;
  const bitmap = needsPaint ? painted : img;
  if (!bitmap) return null;
  if (bitmap instanceof HTMLImageElement && !bitmap.complete) return null;

  const iw = bitmap instanceof HTMLCanvasElement ? bitmap.width : bitmap.naturalWidth || 1;
  const ih = bitmap instanceof HTMLCanvasElement ? bitmap.height : bitmap.naturalHeight || 1;
  const plan = imageDrawPlan({
    fit: fill.fit,
    imgW: iw,
    imgH: ih,
    nodeW: n.w,
    nodeH: n.h,
    tileScale: fill.tileScale,
    crop: fill.crop,
  });
  const draw = bitmap;
  const radius = n.cornerRadius ?? [0, 0, 0, 0];
  const uniform = radius.every((v) => v === radius[0]) ? radius[0] : radius;

  if (plan.kind === "tile") {
    const pattern = {
      fillPatternImage: draw as HTMLImageElement,
      fillPatternScaleX: plan.scale,
      fillPatternScaleY: plan.scale,
      fillPatternRepeat: "repeat" as const,
      opacity: fill.opacity,
      listening: false as const,
    };
    if (n.type === "ellipse") {
      return (
        <Ellipse
          x={n.w / 2}
          y={n.h / 2}
          radiusX={Math.max(0, n.w / 2)}
          radiusY={Math.max(0, n.h / 2)}
          fillPatternX={-n.w / 2}
          fillPatternY={-n.h / 2}
          {...pattern}
        />
      );
    }
    return <Rect width={n.w} height={n.h} cornerRadius={uniform} {...pattern} />;
  }

  let inner: ReactNode;
  if (plan.kind === "contain") {
    inner = <KImage image={draw} x={plan.x} y={plan.y} width={plan.w} height={plan.h} listening={false} />;
  } else if (plan.kind === "place") {
    const p = plan.place;
    const dw = p.sw * n.w;
    const dh = p.sh * n.h;
    const left = p.ox * n.w;
    const top = p.oy * n.h;
    inner = (
      <KImage
        image={draw}
        x={left + dw / 2}
        y={top + dh / 2}
        offsetX={dw / 2}
        offsetY={dh / 2}
        width={dw}
        height={dh}
        rotation={p.rotation}
        listening={false}
      />
    );
  } else {
    inner = <KImage image={draw} width={n.w} height={n.h} crop={plan.crop} listening={false} />;
  }

  return (
    <Group listening={false} opacity={fill.opacity} clipFunc={(ctx) => clipShape(ctx as unknown as CanvasRenderingContext2D, n)}>
      {inner}
    </Group>
  );
}

/** Узел заливки или null, если это не картинка, она скрыта или без файла. */
export function imageFillElement(n: NodeData, paint: unknown, index: number, canvasId: string): ReactNode {
  if (n.type !== "rect" && n.type !== "ellipse" && n.type !== "frame") return null;
  const fill = readImageFill(paint);
  if (!fill || !fill.visible || !fill.assetId) return null;
  return <ImageFillShape key={`fimg${index}`} n={n} fill={fill} fillIndex={index} canvasId={canvasId} />;
}
