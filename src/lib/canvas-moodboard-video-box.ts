/** Координаты HTML-оверлея видео над элементом Excalidraw. */

export type MoodboardVideoSceneEl = {
  x: number;
  y: number;
  width: number;
  height: number;
  /** Угол в радианах, как в Excalidraw. */
  angle?: number;
};

export type MoodboardVideoView = {
  scrollX: number;
  scrollY: number;
  /** Кратность зума (1 = 100%). */
  zoom: number;
};

export type ClientOrigin = { left: number; top: number };

export type MoodboardVideoBox = {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Радианы, для CSS `rotate(θ rad)`. */
  angle: number;
};

/**
 * CSS-бокс оверлея относительно offsetParent.
 * Формула Excalidraw: экран = (мир + scroll) · zoom, плюс смещение контейнера
 * сцены (getBoundingClientRect или app.offsetLeft/offsetTop) относительно offsetParent оверлея.
 */
export function moodboardVideoOverlayBox(
  el: MoodboardVideoSceneEl,
  view: MoodboardVideoView,
  container: ClientOrigin,
  offsetParent: ClientOrigin,
): MoodboardVideoBox {
  const z = Number.isFinite(view.zoom) && view.zoom > 0 ? view.zoom : 1;
  const originX = container.left - offsetParent.left;
  const originY = container.top - offsetParent.top;
  return {
    x: (el.x + view.scrollX) * z + originX,
    y: (el.y + view.scrollY) * z + originY,
    w: el.width * z,
    h: el.height * z,
    angle: el.angle ?? 0,
  };
}

const PLACEHOLDER_BG = "#1a1a1a";
const PLACEHOLDER_FG = "#e8e8e8";

/** Нейтральная плашка, когда у видео нет постера (загрузка через API без кадра). */
export function videoPlaceholderDataURL(width = 640, height = 360, label = "Видео"): string {
  const w = Math.max(1, Math.round(Number.isFinite(width) && width > 0 ? width : 640));
  const h = Math.max(1, Math.round(Number.isFinite(height) && height > 0 ? height : 360));
  const fs = Math.max(14, Math.round(Math.min(w, h) / 10));
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
    `<rect width="100%" height="100%" fill="${PLACEHOLDER_BG}"/>` +
    `<text x="50%" y="50%" text-anchor="middle" dominant-baseline="middle" fill="${PLACEHOLDER_FG}" ` +
    `font-size="${fs}" font-family="system-ui,sans-serif">${escapeXml(label)}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function isRenderableExcalidrawImageMime(mime: string | undefined | null): boolean {
  return (mime || "").toLowerCase().startsWith("image/");
}

function escapeXml(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
