"use client";

/** Оверлей <video> над выбранным изображением мудборда (Excalidraw). */
import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { Maximize2, Pause, Play, Volume2, VolumeX } from "lucide-react";
import {
  attachCanvasVideo,
  formatVideoTime,
  getCanvasVideoState,
  pauseCanvasVideo,
  playCanvasVideo,
  requestCanvasVideoFullscreen,
  seekCanvasVideo,
  setCanvasVideoMuted,
  setCanvasVideoVolume,
  subscribeCanvasVideo,
  videoOriginalSrc,
  videoPosterSrc,
} from "@/lib/canvas-video-player";

function stopScene(e: React.SyntheticEvent) {
  e.stopPropagation();
  const ev = e.nativeEvent;
  if ("stopImmediatePropagation" in ev && typeof ev.stopImmediatePropagation === "function") ev.stopImmediatePropagation();
}

export type MoodboardVideoBox = { x: number; y: number; w: number; h: number; angle?: number };

export function MoodboardVideoOverlay(props: {
  canvasId: string;
  elementId: string;
  assetKey: string;
  box: MoodboardVideoBox;
}) {
  const { canvasId, elementId, assetKey, box } = props;
  const videoRef = useRef<HTMLVideoElement>(null);
  const st = useSyncExternalStore(subscribeCanvasVideo, getCanvasVideoState, getCanvasVideoState);
  const playing = st.playingId === elementId;
  const t = st.activeId === elementId ? st.t : 0;
  const dur = st.activeId === elementId ? st.duration : 0;

  useLayoutEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.src = videoOriginalSrc(canvasId, assetKey);
    el.poster = videoPosterSrc(canvasId, assetKey);
    const detach = attachCanvasVideo(elementId, el);
    return () => {
      detach();
      el.removeAttribute("src");
      el.load();
    };
  }, [assetKey, canvasId, elementId]);

  return (
    <div
      className="pointer-events-auto absolute z-20"
      style={{
        left: box.x,
        top: box.y,
        width: box.w,
        height: box.h,
        transform: box.angle ? `rotate(${box.angle}rad)` : undefined,
        transformOrigin: "center center",
      }}
      data-testid="moodboard-video-overlay"
      onMouseDown={stopScene}
      onPointerDown={stopScene}
      onClick={stopScene}
      onDoubleClick={stopScene}
      onWheel={stopScene}
    >
      <video
        ref={videoRef}
        className="h-full w-full bg-black object-contain"
        playsInline
        preload="metadata"
        data-testid="moodboard-video"
      />
      <div
        className="absolute inset-x-0 bottom-0 flex items-center gap-1.5 px-2 py-1"
        style={{ background: "linear-gradient(transparent, rgba(0,0,0,0.8))", color: "#fff" }}
        data-testid="video-controls"
      >
        <button
          type="button"
          className="flex h-7 w-7 items-center justify-center rounded hover:bg-white/10"
          aria-label={playing ? "Пауза" : "Воспроизведение"}
          data-testid="video-play"
          onClick={() => (playing ? pauseCanvasVideo(elementId) : void playCanvasVideo(elementId))}
        >
          {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
        </button>
        <span className="w-10 text-center text-[11px] tabular-nums">{formatVideoTime(t)}</span>
        <input
          type="range"
          min={0}
          max={Math.max(dur, 0.001)}
          step={0.05}
          value={Math.min(t, dur || t)}
          aria-label="Перемотка"
          data-testid="video-seek"
          className="h-1 flex-1 cursor-pointer accent-white"
          onChange={(e) => seekCanvasVideo(elementId, Number(e.target.value))}
        />
        <span className="w-10 text-center text-[11px] tabular-nums">{formatVideoTime(dur)}</span>
        <button
          type="button"
          className="flex h-7 w-7 items-center justify-center rounded hover:bg-white/10"
          aria-label={st.muted ? "Включить звук" : "Выключить звук"}
          data-testid="video-mute"
          onClick={() => setCanvasVideoMuted(!st.muted)}
        >
          {st.muted || st.volume === 0 ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
        </button>
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={st.muted ? 0 : st.volume}
          aria-label="Громкость"
          data-testid="video-volume"
          className="h-1 w-14 cursor-pointer accent-white"
          onChange={(e) => setCanvasVideoVolume(Number(e.target.value))}
        />
        <button
          type="button"
          className="flex h-7 w-7 items-center justify-center rounded hover:bg-white/10"
          aria-label="Полный экран"
          data-testid="video-fullscreen"
          onClick={() => void requestCanvasVideoFullscreen(elementId)}
        >
          <Maximize2 className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
