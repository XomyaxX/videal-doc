"use client";

/** Анимированный GIF в дизайне: постер до декода, кадры с общего таймера, batchDraw слоя. */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Image as KImage, Rect, Text as KText } from "react-konva";
import type Konva from "konva";
import type { NodeData } from "@/lib/canvas-ydoc";
import { videoOriginalSrc, videoPosterSrc } from "@/lib/canvas-video-player";
import {
  detachCanvasGif,
  getCanvasGifFrame,
  getCanvasGifSnapshot,
  isCanvasGifDebug,
  registerCanvasGif,
  setCanvasGifAnimate,
  setCanvasGifLayer,
  setCanvasGifPoster,
  setCanvasGifVisible,
  subscribeCanvasGif,
} from "@/lib/canvas-gif-player";

const posterCache = new Map<string, HTMLImageElement>();

function usePoster(src: string | null) {
  const [img, setImg] = useState<HTMLImageElement | null>(() => (src ? (posterCache.get(src) ?? null) : null));
  useEffect(() => {
    if (!src) return;
    const hit = posterCache.get(src);
    if (hit?.complete) {
      setImg(hit);
      return;
    }
    const el = hit ?? new window.Image();
    if (!hit) {
      el.src = src;
      posterCache.set(src, el);
    }
    const on = () => setImg(el);
    el.addEventListener("load", on);
    return () => el.removeEventListener("load", on);
  }, [src]);
  return img;
}

function nodeInStage(node: Konva.Node | null): boolean {
  if (!node) return true;
  const stage = node.getStage();
  if (!stage) return true;
  const r = node.getClientRect();
  return r.x + r.width > 0 && r.y + r.height > 0 && r.x < stage.width() && r.y < stage.height();
}

export function GifShape({ n, canvasId }: { n: NodeData; canvasId: string }) {
  const assetId = n.assetId;
  const poster = usePoster(assetId ? videoPosterSrc(canvasId, assetId) : null);
  const imageRef = useRef<Konva.Image>(null);
  const animate = (n as NodeData & { gifAnimate?: boolean }).gifAnimate !== false;
  const snap = useSyncExternalStore(
    subscribeCanvasGif,
    () => getCanvasGifSnapshot(n.id),
    () => null,
  );
  const frameTick = useSyncExternalStore(
    subscribeCanvasGif,
    () => getCanvasGifSnapshot(n.id)?.frameIndex ?? 0,
    () => 0,
  );

  useEffect(() => {
    if (!assetId) return;
    registerCanvasGif(n.id, {
      src: videoOriginalSrc(canvasId, assetId),
      poster: poster ?? null,
      animate,
      visible: nodeInStage(imageRef.current),
      layer: imageRef.current?.getLayer() ?? null,
    });
    return () => detachCanvasGif(n.id);
  }, [assetId, canvasId, n.id]);

  useEffect(() => {
    if (poster) setCanvasGifPoster(n.id, poster);
  }, [poster, n.id]);

  useEffect(() => {
    setCanvasGifAnimate(n.id, animate);
  }, [animate, n.id]);

  useEffect(() => {
    const node = imageRef.current;
    if (!node) return;
    setCanvasGifLayer(n.id, node.getLayer());
    const stage = node.getStage();
    const check = () => setCanvasGifVisible(n.id, nodeInStage(node));
    check();
    stage?.on("dragmove.vdgif wheel.vdgif xChange.vdgif yChange.vdgif scaleXChange.vdgif", check);
    return () => {
      stage?.off(".vdgif");
    };
  }, [n.id, frameTick]);

  const decoded = getCanvasGifFrame(n.id);
  const img: CanvasImageSource | undefined = decoded ?? poster ?? undefined;
  const heavy = snap?.status === "heavy";
  const debug = isCanvasGifDebug();

  if (!img) return <Rect width={n.w} height={n.h} fill="#f3f4f6" name="vd-gif" />;

  const fit = (n.fit as string | undefined) ?? "fill";
  const iw = (img as { naturalWidth?: number; width?: number; videoWidth?: number }).naturalWidth
    || (img as { width?: number }).width
    || 1;
  const ih = (img as { naturalHeight?: number; height?: number; videoHeight?: number }).naturalHeight
    || (img as { height?: number }).height
    || 1;

  const imageNode = (() => {
    if (fit === "fit") {
      const k = Math.min(n.w / iw, n.h / ih);
      return (
        <KImage
          ref={imageRef}
          image={img}
          x={(n.w - iw * k) / 2}
          y={(n.h - ih * k) / 2}
          width={iw * k}
          height={ih * k}
          name="vd-gif"
        />
      );
    }
    const k = Math.max(n.w / iw, n.h / ih);
    return (
      <KImage
        ref={imageRef}
        image={img}
        width={n.w}
        height={n.h}
        crop={{ x: (iw - n.w / k) / 2, y: (ih - n.h / k) / 2, width: n.w / k, height: n.h / k }}
        name="vd-gif"
      />
    );
  })();

  return (
    <>
      {imageNode}
      {heavy ? (
        <KText
          text="Тяжёлый GIF"
          x={4}
          y={4}
          fontSize={11}
          fill="#ffffff"
          padding={3}
          listening={false}
          name="vd-gif-heavy-badge"
        />
      ) : null}
      {debug ? (
        <KText
          text={`gif f${snap?.frameIndex ?? 0}/${snap?.frameCount ?? 0}`}
          x={4}
          y={n.h - 18}
          fontSize={10}
          fill="#facc15"
          listening={false}
          name="vd-gif-debug-badge"
        />
      ) : null}
    </>
  );
}
