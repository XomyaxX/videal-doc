"use client";

/** Оверлей анимированного GIF над изображением мудборда (как видео, но автовоспроизведение кадров). */
import { useEffect, useRef, useSyncExternalStore } from "react";
import {
  detachCanvasGif,
  getCanvasGifFrame,
  getCanvasGifSnapshot,
  isCanvasGifDebug,
  registerCanvasGif,
  setCanvasGifAnimate,
  setCanvasGifVisible,
  subscribeCanvasGif,
} from "@/lib/canvas-gif-player";
import { videoOriginalSrc, videoPosterSrc } from "@/lib/canvas-video-player";

export type MoodboardGifBox = { x: number; y: number; w: number; h: number; angle?: number };

function stopScene(e: React.SyntheticEvent) {
  e.stopPropagation();
  const ev = e.nativeEvent;
  if ("stopImmediatePropagation" in ev && typeof ev.stopImmediatePropagation === "function") ev.stopImmediatePropagation();
}

export function MoodboardGifOverlay(props: {
  canvasId: string;
  elementId: string;
  assetKey: string;
  box: MoodboardGifBox;
  animate: boolean;
  selected?: boolean;
  canEdit?: boolean;
  onToggleAnimate?: (next: boolean) => void;
}) {
  const { canvasId, elementId, assetKey, box, animate, selected, canEdit, onToggleAnimate } = props;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const snap = useSyncExternalStore(
    subscribeCanvasGif,
    () => getCanvasGifSnapshot(elementId),
    () => null,
  );
  const frame = useSyncExternalStore(
    subscribeCanvasGif,
    () => getCanvasGifSnapshot(elementId)?.frameIndex ?? 0,
    () => 0,
  );

  useEffect(() => {
    registerCanvasGif(elementId, {
      src: videoOriginalSrc(canvasId, assetKey),
      animate,
      visible: true,
    });
    return () => detachCanvasGif(elementId);
  }, [canvasId, assetKey, elementId]);

  useEffect(() => {
    setCanvasGifAnimate(elementId, animate);
  }, [animate, elementId]);

  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof IntersectionObserver !== "function") return;
    const io = new IntersectionObserver((entries) => {
      const hit = entries[0];
      setCanvasGifVisible(elementId, !!hit?.isIntersecting);
    }, { threshold: 0.01 });
    io.observe(el);
    return () => io.disconnect();
  }, [elementId]);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const src = getCanvasGifFrame(elementId);
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);
    if (!src) return;
    try {
      ctx.drawImage(src as CanvasImageSource, 0, 0, c.width, c.height);
    } catch {
      /* кадр ещё не готов */
    }
  }, [elementId, frame, box.w, box.h]);

  const rot = box.angle ? `rotate(${box.angle}rad)` : undefined;
  const heavy = snap?.status === "heavy";
  const debug = isCanvasGifDebug();

  return (
    <div
      ref={rootRef}
      className="pointer-events-none absolute z-20"
      data-testid="moodboard-gif-overlay"
      style={{
        left: box.x,
        top: box.y,
        width: box.w,
        height: box.h,
        transform: rot,
        transformOrigin: "center center",
      }}
    >
      <canvas ref={canvasRef} width={Math.max(1, Math.round(box.w))} height={Math.max(1, Math.round(box.h))} className="h-full w-full" />
      {heavy ? (
        <span
          className="pointer-events-none absolute left-1 top-1 rounded bg-black/70 px-1.5 py-0.5 text-[11px] text-white"
          data-testid="gif-heavy-badge"
        >
          Тяжёлый GIF
        </span>
      ) : null}
      {debug ? (
        <span className="pointer-events-none absolute bottom-1 left-1 rounded bg-black/60 px-1 text-[10px] text-yellow-300" data-testid="gif-debug-badge">
          gif f{snap?.frameIndex ?? 0}/{snap?.frameCount ?? 0}
        </span>
      ) : null}
      {selected ? (
        <div className="pointer-events-auto absolute right-1 top-1" onMouseDown={stopScene} onClick={stopScene}>
          <label
            className="flex items-center gap-1 rounded bg-black/70 px-1.5 py-0.5 text-[11px] text-white"
            data-testid="insp-gif-animate"
          >
            <input
              type="checkbox"
              checked={animate}
              disabled={!canEdit}
              onChange={(e) => onToggleAnimate?.(e.target.checked)}
            />
            Анимация
          </label>
        </div>
      ) : null}
    </div>
  );
}
