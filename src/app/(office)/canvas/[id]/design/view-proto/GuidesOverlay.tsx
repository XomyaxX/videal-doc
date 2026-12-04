"use client";

/** Линии направляющих поверх холста. Полоса попадания шире видимой линии. */
import type { PointerEvent as ReactPointerEvent } from "react";
import type { PageGuide } from "@/lib/canvas-design/view-proto/guides";
import { guideScreen } from "@/lib/canvas-design/view-proto/guides";
import type { View } from "../geom";

export function GuidesOverlay({
  guides,
  view,
  size,
  activeId,
  canEdit,
  onPointerDown,
}: {
  guides: PageGuide[];
  view: View;
  size: { w: number; h: number };
  activeId: string | null;
  canEdit: boolean;
  onPointerDown: (id: string, e: ReactPointerEvent<SVGLineElement>) => void;
}) {
  if (!guides.length || size.w < 1 || size.h < 1) return null;
  return (
    <svg className="cv-guides" width={size.w} height={size.h} data-testid="guides" aria-hidden>
      {guides.map((g) => {
        const screen = g.axis === "x" ? guideScreen(g.pos, view.x, view.scale) : guideScreen(g.pos, view.y, view.scale);
        const x1 = g.axis === "x" ? screen : 0;
        const y1 = g.axis === "x" ? 0 : screen;
        const x2 = g.axis === "x" ? screen : size.w;
        const y2 = g.axis === "x" ? size.h : screen;
        const live = canEdit && g.id !== "draft";
        return (
          <g key={g.id}>
            <line
              className={g.id === activeId ? "cv-guide is-on" : "cv-guide"}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              pointerEvents="none"
            />
            <line
              data-guide={g.id}
              data-testid={`guide-${g.id}`}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke="transparent"
              strokeWidth={8}
              pointerEvents={live ? "stroke" : "none"}
              style={{ cursor: live ? (g.axis === "x" ? "ew-resize" : "ns-resize") : undefined }}
              onPointerDown={live ? (e) => onPointerDown(g.id, e) : undefined}
            >
              <title>{g.axis === "x" ? "Вертикальная направляющая" : "Горизонтальная направляющая"}</title>
            </line>
          </g>
        );
      })}
    </svg>
  );
}
