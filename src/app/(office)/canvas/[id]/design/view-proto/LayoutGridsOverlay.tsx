"use client";

/** Сетки фреймов поверх холста. Клики не перехватывает. */
import { absMatrix, apply, type NodeIndex } from "@/lib/canvas-ydoc";
import { framesWithLayoutGrids, gridShapes } from "@/lib/canvas-design/view-proto/layout-grids";
import type { View } from "../geom";
import "./layout-grids.css";

export function LayoutGridsOverlay({
  ix,
  pageId,
  view,
  shown,
}: {
  ix: NodeIndex;
  pageId: string;
  view: View;
  shown: boolean;
}) {
  if (!shown || !(view.scale > 0)) return null;
  const frames = framesWithLayoutGrids(ix, pageId);
  if (!frames.length) return null;
  const screen = (id: string, x: number, y: number) => {
    const w = apply(absMatrix(ix, id), { x, y });
    return { x: w.x * view.scale + view.x, y: w.y * view.scale + view.y };
  };
  return (
    <svg className="cv-layout-grids" width="100%" height="100%" data-testid="layout-grids" aria-hidden>
      {frames.map((frame) =>
        frame.grids.map((grid) =>
          gridShapes(grid, frame.w, frame.h).map((shape, i) => {
            const key = `${frame.id}-${grid.id}-${i}`;
            if (shape.kind === "band") {
              const p = [
                screen(frame.id, shape.x, shape.y),
                screen(frame.id, shape.x + shape.w, shape.y),
                screen(frame.id, shape.x + shape.w, shape.y + shape.h),
                screen(frame.id, shape.x, shape.y + shape.h),
              ];
              return (
                <polygon
                  key={key}
                  points={p.map((q) => `${q.x},${q.y}`).join(" ")}
                  fill={grid.color}
                  fillOpacity={0.16}
                />
              );
            }
            const a = screen(frame.id, shape.x1, shape.y1);
            const b = screen(frame.id, shape.x2, shape.y2);
            return <line key={key} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={grid.color} strokeOpacity={0.55} />;
          }),
        ),
      )}
    </svg>
  );
}
