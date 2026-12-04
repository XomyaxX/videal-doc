/** Перевод вьюпортов: konva-вид DesignHost `{x, y, scale}` (сдвиг сцены в px) ↔ §2.4 `{x, y, zoom, w, h}` (мир). */
import type { PresenceViewport } from "./types";

export interface StageView { x: number; y: number; scale: number }
export interface Size { w: number; h: number }

/** Видимая область сцены konva в мировых координатах. */
export function viewportFromStage(view: StageView, size: Size, pageId?: string): PresenceViewport {
  const v: PresenceViewport = { x: -view.x / view.scale, y: -view.y / view.scale, zoom: view.scale, w: size.w / view.scale, h: size.h / view.scale };
  if (pageId) v.pageId = pageId;
  return v;
}

/** «Следовать»: наш вид с тем же зумом и тем же центром, что у лидера (размеры окон разные). */
export function stageFromViewport(vp: PresenceViewport, size: Size, opts: { fit?: boolean } = {}): StageView {
  const zoom = opts.fit ? Math.min(size.w / vp.w, size.h / vp.h) : vp.zoom;
  const cx = vp.x + vp.w / 2, cy = vp.y + vp.h / 2;
  return { x: size.w / 2 - cx * zoom, y: size.h / 2 - cy * zoom, scale: zoom };
}

/** Excalidraw appState → §2.4: видимая область сцены = (-scroll, size/zoom). */
export function viewportFromExcalidraw(app: { scrollX: number; scrollY: number; zoom: { value: number }; width: number; height: number }): PresenceViewport {
  const z = app.zoom.value || 1;
  return { x: -app.scrollX, y: -app.scrollY, zoom: z, w: app.width / z, h: app.height / z };
}
/** «Следовать» в Excalidraw: scrollX/Y и zoom, чтобы центр совпал с центром лидера. */
export function excalidrawFromViewport(vp: PresenceViewport, size: Size): { scrollX: number; scrollY: number; zoom: { value: number } } {
  const z = vp.zoom;
  const cx = vp.x + vp.w / 2, cy = vp.y + vp.h / 2;
  return { scrollX: -(cx - size.w / (2 * z)), scrollY: -(cy - size.h / (2 * z)), zoom: { value: z } };
}

/**
 * Курсор вне видимой области → точка у края (с отступом) и угол стрелки к реальной позиции (PLAN §9.1 «вне вьюпорта — стрелка у края»).
 * Координаты экранные (px). Возвращает null, если курсор внутри.
 */
export function edgeIndicator(p: { x: number; y: number }, size: Size, margin = 12): { x: number; y: number; angle: number } | null {
  if (p.x >= 0 && p.y >= 0 && p.x <= size.w && p.y <= size.h) return null;
  const cx = size.w / 2, cy = size.h / 2;
  const dx = p.x - cx, dy = p.y - cy;
  const sx = dx === 0 ? Infinity : (size.w / 2 - margin) / Math.abs(dx);
  const sy = dy === 0 ? Infinity : (size.h / 2 - margin) / Math.abs(dy);
  const s = Math.min(sx, sy);
  return { x: cx + dx * s, y: cy + dy * s, angle: (Math.atan2(dy, dx) * 180) / Math.PI };
}
