"use client";

/** Обзор фреймов и камеры. Клик ставит центр вида, перетаскивание панорамирует. Документ не пишется. */
import { useRef } from "react";
import type { View } from "../geom";
import {
  MINIMAP_H,
  MINIMAP_W,
  cameraRect,
  layoutMinimap,
  panViewByMap,
  viewCenteredOn,
  worldFromMap,
  type MiniItem,
} from "@/lib/canvas-design/view-proto/minimap";
import "./minimap.css";

type Drag = { x: number; y: number; mapX: number; mapY: number; view: View; scale: number; moved: boolean };

export function Minimap({
  frames,
  view,
  viewport,
  open,
  onToggle,
  onView,
}: {
  frames: MiniItem[];
  view: View;
  viewport: { w: number; h: number };
  open: boolean;
  onToggle: () => void;
  onView: (view: View) => void;
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const drag = useRef<Drag | null>(null);
  const camera = cameraRect(view, viewport);
  const layout = layoutMinimap(frames, camera, { w: MINIMAP_W, h: MINIMAP_H });

  if (!open) {
    return (
      <button type="button" className="cv-minimap-toggle" data-testid="minimap-toggle" title="Мини-карта (Shift+M)" onClick={onToggle}>
        Карта
      </button>
    );
  }

  const jump = (mapX: number, mapY: number, base: View) => {
    if (!layout) return;
    const world = worldFromMap(layout, mapX, mapY);
    onView(viewCenteredOn(world, base.scale, viewport));
  };

  return (
    <div className="cv-minimap" data-testid="minimap">
      <div className="cv-minimap-h">
        <span title="Shift+M">Карта</span>
        <button type="button" aria-label="Скрыть карту" title="Скрыть (Shift+M)" onClick={onToggle}>
          ×
        </button>
      </div>
      <svg
        ref={svgRef}
        width={MINIMAP_W}
        height={MINIMAP_H}
        viewBox={`0 0 ${MINIMAP_W} ${MINIMAP_H}`}
        data-testid="minimap-surface"
        onPointerDown={(e) => {
          if (e.button !== 0 || !layout || !svgRef.current) return;
          e.preventDefault();
          e.stopPropagation();
          const rect = svgRef.current.getBoundingClientRect();
          drag.current = { x: e.clientX, y: e.clientY, mapX: e.clientX - rect.left, mapY: e.clientY - rect.top, view, scale: layout.scale, moved: false };
          svgRef.current.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const dx = e.clientX - d.x;
          const dy = e.clientY - d.y;
          if (!d.moved && Math.hypot(dx, dy) < 3) return;
          d.moved = true;
          onView(panViewByMap(d.view, d.scale, dx, dy));
        }}
        onPointerUp={(e) => {
          const d = drag.current;
          drag.current = null;
          if (!d || !layout) return;
          if (!d.moved) jump(d.mapX, d.mapY, d.view);
          if (svgRef.current?.hasPointerCapture(e.pointerId)) svgRef.current.releasePointerCapture(e.pointerId);
        }}
      >
        {layout
          ? layout.frames.map((f) => (
              <rect key={f.id} className={f.selected ? "cv-minimap-frame is-on" : "cv-minimap-frame"} x={f.x} y={f.y} width={f.w} height={f.h} />
            ))
          : null}
        {layout?.camera ? (
          <rect className="cv-minimap-camera" data-testid="minimap-camera" x={layout.camera.x} y={layout.camera.y} width={layout.camera.w} height={layout.camera.h} />
        ) : null}
      </svg>
    </div>
  );
}
