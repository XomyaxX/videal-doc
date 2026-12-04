"use client";

/** Видео-узел дизайна: скрытый HTMLVideoElement → Konva.Image, постер до первого кадра. */
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { Image as KImage, Rect } from "react-konva";
import type Konva from "konva";
import type { NodeData } from "@/lib/canvas-ydoc";
import {
  attachCanvasVideo,
  getCanvasVideoState,
  subscribeCanvasVideo,
  videoOriginalSrc,
  videoPosterSrc,
} from "@/lib/canvas-video-player";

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

export function VideoShape({ n, canvasId }: { n: NodeData; canvasId: string }) {
  const assetId = n.assetId;
  const poster = usePoster(assetId ? videoPosterSrc(canvasId, assetId) : null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const imageRef = useRef<Konva.Image>(null);
  const [ready, setReady] = useState(false);
  const playing = useSyncExternalStore(
    subscribeCanvasVideo,
    () => getCanvasVideoState().playingId === n.id,
    () => false,
  );

  useLayoutEffect(() => {
    if (!assetId) return;
    let el = videoRef.current;
    if (!el) {
      el = document.createElement("video");
      el.playsInline = true;
      el.preload = "metadata";
      el.controls = false;
      el.setAttribute("data-canvas-video", n.id);
      el.className = "vd-canvas-video-el";
      el.style.position = "fixed";
      el.style.left = "-9999px";
      el.style.width = "1px";
      el.style.height = "1px";
      el.style.opacity = "0";
      el.style.pointerEvents = "none";
      document.body.appendChild(el);
      videoRef.current = el;
    }
    el.src = videoOriginalSrc(canvasId, assetId);
    const onReady = () => setReady(el!.readyState >= 2 && (el!.videoWidth > 0 || el!.currentTime > 0));
    el.addEventListener("loadeddata", onReady);
    el.addEventListener("seeked", onReady);
    const detach = attachCanvasVideo(n.id, el);
    return () => {
      el!.removeEventListener("loadeddata", onReady);
      el!.removeEventListener("seeked", onReady);
      detach();
      el!.removeAttribute("src");
      el!.load();
      el!.remove();
      if (videoRef.current === el) videoRef.current = null;
    };
  }, [assetId, canvasId, n.id]);

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = () => {
      imageRef.current?.getLayer()?.batchDraw();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  const video = videoRef.current;
  const useVideo = ready && video && (playing || video.currentTime > 0.05);
  const img: CanvasImageSource | undefined = useVideo ? video : poster ?? undefined;
  if (!img) return <Rect width={n.w} height={n.h} fill="#111111" name="vd-video" />;

  const fit = (n.fit as string | undefined) ?? "fill";
  const iw = useVideo ? video!.videoWidth || 1 : (poster?.naturalWidth || 1);
  const ih = useVideo ? video!.videoHeight || 1 : (poster?.naturalHeight || 1);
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
        name="vd-video"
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
      name="vd-video"
    />
  );
}
