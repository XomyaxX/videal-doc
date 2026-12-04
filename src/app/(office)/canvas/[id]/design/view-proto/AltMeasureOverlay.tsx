"use client";

/** Красные размеры при зажатом Alt. Клики проходят на холст. */
import type { MeasureLine } from "@/lib/canvas-design/view-proto/alt-measure";
import type { View } from "../geom";
import "./alt-measure.css";

function screen(view: View, x: number, y: number) {
  return { x: x * view.scale + view.x, y: y * view.scale + view.y };
}

export function AltMeasureOverlay({ lines, view }: { lines: MeasureLine[]; view: View }) {
  if (!lines.length || !(view.scale > 0)) return null;
  return (
    <svg className="cv-alt-measures" data-testid="alt-measures" aria-hidden>
      {lines.map((line, i) => {
        const a = screen(view, line.x1, line.y1);
        const b = screen(view, line.x2, line.y2);
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len = Math.hypot(dx, dy) || 1;
        const nx = (-dy / len) * 4;
        const ny = (dx / len) * 4;
        const label = String(Math.round(line.distance));
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        return (
          <g key={`${line.axis}-${i}`} data-distance={line.distance}>
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
            <line x1={a.x - nx} y1={a.y - ny} x2={a.x + nx} y2={a.y + ny} />
            <line x1={b.x - nx} y1={b.y - ny} x2={b.x + nx} y2={b.y + ny} />
            <g transform={`translate(${mx} ${my})`}>
              <rect x={-label.length * 3.4 - 4} y={-8} width={label.length * 6.8 + 8} height={16} rx={2} />
              <text textAnchor="middle" y={4}>{label}</text>
            </g>
          </g>
        );
      })}
    </svg>
  );
}
