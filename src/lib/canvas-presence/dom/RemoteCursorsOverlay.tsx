/**
 * Чужой курсор поверх мудборда (Excalidraw): та же стрелка и плашка, что на дизайне (Konva).
 * Нативный курсор Excalidraw отключаем через pointer.renderCursor=false — у него только белая обводка.
 */
import { CURSOR_PATH, CURSOR_TAG } from "../konva";
import { labelTextColor } from "../core/color";

export const CURSOR_OUTLINE_DARK = "#111318";
export const CURSOR_OUTLINE_LIGHT = "#FFFFFF";
export const CURSOR_SHADOW = "drop-shadow(0 1px 2px rgba(0,0,0,0.55))";

export type OverlayCursor = {
  id: string;
  name: string;
  color: string;
  /** Координаты в CSS-пикселях контейнера (уже с учётом зума и scroll). */
  x: number;
  y: number;
};

export function CursorArrowSvg({ color, size = 20 }: { color: string; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="-3 -3 22 22"
      overflow="visible"
      aria-hidden
      style={{ display: "block", filter: CURSOR_SHADOW, flex: "none" }}
    >
      <path d={CURSOR_PATH} fill={color} stroke={CURSOR_OUTLINE_DARK} strokeWidth={2.6} strokeLinejoin="round" />
      <path d={CURSOR_PATH} fill="none" stroke={CURSOR_OUTLINE_LIGHT} strokeWidth={1.15} strokeLinejoin="round" />
    </svg>
  );
}

export function CursorNameTag({ name, color }: { name: string; color: string }) {
  const T = CURSOR_TAG;
  const text = labelTextColor(color);
  return (
    <span
      className="vd-remote-cursor-tag"
      style={{
        position: "absolute",
        left: T.dx,
        top: T.dy,
        maxWidth: T.maxWidth,
        padding: `${T.padY}px ${T.padX}px`,
        borderRadius: `${T.radius[0]}px ${T.radius[1]}px ${T.radius[2]}px ${T.radius[3]}px`,
        background: color,
        color: text,
        font: `${T.fontWeight} ${T.fontSize}px Inter, DejaVu Sans, Arial, sans-serif`,
        lineHeight: T.lineHeight,
        whiteSpace: "nowrap",
        overflow: "hidden",
        textOverflow: "ellipsis",
        boxShadow: `0 0 0 1.15px ${CURSOR_OUTLINE_LIGHT}, 0 0 0 2.35px ${CURSOR_OUTLINE_DARK}, 0 1px 3px rgba(0,0,0,0.45)`,
      }}
    >
      {name}
    </span>
  );
}

export function RemoteCursorsOverlay({ cursors }: { cursors: OverlayCursor[] }) {
  if (!cursors.length) return null;
  return (
    <div className="vd-remote-cursors" aria-hidden data-testid="remote-cursors-overlay" style={{ position: "absolute", inset: 0, pointerEvents: "none", overflow: "hidden", zIndex: 24 }}>
      {cursors.map((c) => (
        <div
          key={c.id}
          data-testid="remote-cursor"
          data-user={c.id}
          style={{ position: "absolute", left: c.x, top: c.y, width: 0, height: 0 }}
        >
          <CursorArrowSvg color={c.color} />
          <CursorNameTag name={c.name || "Участник"} color={c.color} />
        </div>
      ))}
    </div>
  );
}

/** Сцена Excalidraw → CSS-пиксели контейнера (как у интерактивного канваса). */
export function sceneToViewport(
  scene: { x: number; y: number },
  appState: { zoom?: { value: number }; scrollX?: number; scrollY?: number; offsetLeft?: number; offsetTop?: number },
): { x: number; y: number } {
  const zoom = appState.zoom?.value ?? 1;
  return {
    x: (scene.x + (appState.scrollX ?? 0)) * zoom + (appState.offsetLeft ?? 0),
    y: (scene.y + (appState.scrollY ?? 0)) * zoom + (appState.offsetTop ?? 0),
  };
}
