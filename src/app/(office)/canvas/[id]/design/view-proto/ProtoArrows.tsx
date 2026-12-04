"use client";

/** Стрелки связей прототипа. Клики проходят на холст. */
import type { View } from "../geom";
import "./proto.css";

export type ProtoArrow = { key: string; x1: number; y1: number; x2: number; y2: number; label: string };
export type ProtoMark = { key: string; x: number; y: number; label: string; kind: "start" | "note" };

function screen(view: View, x: number, y: number) {
  return { x: x * view.scale + view.x, y: y * view.scale + view.y };
}

export function ProtoArrows({ arrows, marks, view }: { arrows: ProtoArrow[]; marks: ProtoMark[]; view: View }) {
  if ((!arrows.length && !marks.length) || !(view.scale > 0)) return null;
  return (
    <svg className="cv-proto-arrows" data-testid="proto-arrows" aria-hidden>
      <defs>
        <marker id="cv-proto-head" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto">
          <polygon points="0 0, 8 3, 0 6" />
        </marker>
      </defs>
      {arrows.map((arrow) => {
        const a = screen(view, arrow.x1, arrow.y1);
        const b = screen(view, arrow.x2, arrow.y2);
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len = Math.hypot(dx, dy);
        if (len < 2) return null;
        const mx = (a.x + b.x) / 2 + (-dy / len) * 36;
        const my = (a.y + b.y) / 2 + (dx / len) * 36;
        const lx = (a.x + 2 * mx + b.x) / 4;
        const ly = (a.y + 2 * my + b.y) / 4;
        const w = arrow.label.length * 6.6 + 10;
        return (
          <g key={arrow.key} data-from={arrow.key}>
            <path d={`M ${a.x} ${a.y} Q ${mx} ${my} ${b.x} ${b.y}`} markerEnd="url(#cv-proto-head)" />
            <g transform={`translate(${lx} ${ly})`}>
              <rect x={-w / 2} y={-9} width={w} height={16} rx={3} />
              <text textAnchor="middle" y={3}>{arrow.label}</text>
            </g>
          </g>
        );
      })}
      {marks.map((mark) => {
        const p = screen(view, mark.x, mark.y);
        const w = mark.label.length * 6.6 + 10;
        const y = mark.kind === "start" ? p.y - 20 : p.y - 8;
        return (
          <g key={mark.key} data-testid={mark.kind === "start" ? "proto-start-mark" : "proto-note"} transform={`translate(${p.x} ${y})`}>
            <rect x={mark.kind === "start" ? 0 : -w} y={-8} width={w} height={16} rx={3} />
            <text x={mark.kind === "start" ? w / 2 : -w / 2} textAnchor="middle" y={4}>{mark.label}</text>
          </g>
        );
      })}
    </svg>
  );
}
