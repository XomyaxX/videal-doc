"use client";

/** HTML-панель плеера над выделенным видео. Клики не всплывают на сцену (выделение/перетаскивание). */
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { Maximize2, Pause, Play, Volume2, VolumeX } from "lucide-react";
import { absBounds, pageOf, type NodeData, type NodeIndex } from "@/lib/canvas-ydoc";
import { toScreen, type View } from "./geom";
import { isVideoAssetMeta, useCanvasAssets } from "@/lib/canvas-video-assets";
import {
  activateCanvasVideo,
  formatVideoTime,
  getCanvasVideoState,
  pauseCanvasVideo,
  playCanvasVideo,
  requestCanvasVideoFullscreen,
  seekCanvasVideo,
  setCanvasVideoMuted,
  setCanvasVideoVolume,
  subscribeCanvasVideo,
  toggleCanvasVideo,
} from "@/lib/canvas-video-player";

function stopScene(e: React.SyntheticEvent) {
  e.stopPropagation();
  const ev = e.nativeEvent;
  if ("stopImmediatePropagation" in ev && typeof ev.stopImmediatePropagation === "function") ev.stopImmediatePropagation();
}

export function VideoControls(props: {
  canvasId: string;
  selected: string[];
  ix: NodeIndex;
  view: View;
  pageId: string | null;
}) {
  const { selected, ix, view, pageId } = props;
  const assets = useCanvasAssets();
  const st = useSyncExternalStore(subscribeCanvasVideo, getCanvasVideoState, getCanvasVideoState);

  const node = useMemo(() => {
    if (selected.length !== 1) return null;
    const n = ix.byId[selected[0]] as NodeData | undefined;
    if (!n || n.type !== "image" || !n.assetId) return null;
    if (pageOf(ix, n.id) !== pageId) return null;
    const extra = (n as NodeData & { assetKind?: string }).assetKind;
    if (extra === "video" || isVideoAssetMeta(assets.get(n.assetId))) return n;
    return null;
  }, [selected, ix, pageId, assets]);

  useEffect(() => {
    if (node) activateCanvasVideo(node.id);
  }, [node]);

  if (!node) return null;
  const bb = absBounds(ix, node.id);
  if (!bb) return null;
  const at = toScreen(view, { x: (bb.x + bb.x + bb.w) / 2, y: bb.y + bb.h });
  const playing = st.playingId === node.id;
  const t = st.activeId === node.id ? st.t : 0;
  const dur = st.activeId === node.id ? st.duration : 0;

  return (
    <div
      className="vd-video-controls pointer-events-auto absolute z-20 flex -translate-x-1/2 items-center gap-1.5 rounded-md px-2 py-1 shadow"
      style={{
        left: at.x,
        top: at.y + 28,
        background: "rgba(17,17,17,0.92)",
        color: "#fff",
        minWidth: 260,
      }}
      data-testid="video-controls"
      onMouseDown={stopScene}
      onPointerDown={stopScene}
      onClick={stopScene}
      onDoubleClick={stopScene}
      onWheel={stopScene}
      onContextMenu={(e) => {
        stopScene(e);
        e.preventDefault();
      }}
    >
      <button
        type="button"
        className="flex h-7 w-7 items-center justify-center rounded hover:bg-white/10"
        aria-label={playing ? "Пауза" : "Воспроизведение"}
        data-testid="video-play"
        onClick={() => (playing ? pauseCanvasVideo(node.id) : void playCanvasVideo(node.id))}
      >
        {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
      </button>
      <span className="w-10 shrink-0 text-center text-[11px] tabular-nums" data-testid="video-time">
        {formatVideoTime(t)}
      </span>
      <input
        type="range"
        min={0}
        max={Math.max(dur, 0.001)}
        step={0.05}
        value={Math.min(t, dur || t)}
        aria-label="Перемотка"
        data-testid="video-seek"
        className="h-1 flex-1 cursor-pointer accent-white"
        onChange={(e) => seekCanvasVideo(node.id, Number(e.target.value))}
      />
      <span className="w-10 shrink-0 text-center text-[11px] tabular-nums">{formatVideoTime(dur)}</span>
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
        className="h-1 w-16 cursor-pointer accent-white"
        onChange={(e) => setCanvasVideoVolume(Number(e.target.value))}
      />
      <button
        type="button"
        className="flex h-7 w-7 items-center justify-center rounded hover:bg-white/10"
        aria-label="Полный экран"
        data-testid="video-fullscreen"
        onClick={() => void requestCanvasVideoFullscreen(node.id)}
      >
        <Maximize2 className="h-4 w-4" />
      </button>
    </div>
  );
}

// re-export for tests / «Для всех» later
export { toggleCanvasVideo };
